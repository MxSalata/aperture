#!/bin/bash
# A container whose IRIS_PASSWORD IRIS refuses must not keep the published password SYS, and the
# same data started with a valid password must sign in with it. SYS must not work for the Web
# Gateway's own account either, and the gateway, which every answer here comes through, must go on
# working; when it cannot, the container must not count as healthy. Uses a durable directory, so the
# second container finds the first one's accounts.
#   scripts/live/refused-password.sh aperture-iris:local
set -euo pipefail
image=${1:?usage: refused-password.sh IMAGE}
name=aperture-refused volume=aperture-refused-data port=${PORT:-52775}
base=http://localhost:$port/api/admin/info
own_ini=$(mktemp)
cleanup() {
  docker rm -f -v "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
fail() { echo "FAIL $*"; docker logs "$name" 2>&1 | grep "Aperture image" || true; exit 1; }
# Whether the container's log holds a line. The log is read whole first: "docker logs | grep -q" ends
# at the first match, and with pipefail the cut-off "docker logs" then counts as no match.
logged() { # grep's options and pattern
  local log
  log=$(docker logs "$name" 2>&1)
  grep -q "$@" <<<"$log"
}
# Asks again while IRIS is not up yet, or the gateway has no connection to it (500).
status() { # PASSWORD [ACCOUNT]
  local code
  for _ in $(seq 60); do
    code=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -u "${2:-_SYSTEM}:$1" "$base" || true)
    case $code in 000 | 5??) sleep 1 ;; *) break ;; esac
  done
  echo "$code"
}
gateway_account() { # CSPSystem holds no role: IRIS answers 403 when SYS is its password, 401 when not
  local code
  code=$(status SYS CSPSystem)
  [ "$code" = 401 ] || fail "$1: CSPSystem:SYS answers $code instead of 401"
}
healthy() { # what the image's own health check says now
  docker exec "$name" sh -c "$(docker inspect -f '{{index .Config.Healthcheck.Test 1}}' "$name")" >/dev/null
}
until_healthy() {
  for _ in $(seq 120); do
    if healthy; then return; fi
    sleep 1
  done
  fail "$1"
}
trap 'cleanup; rm -f "$own_ini"' EXIT
cleanup

start() { # PASSWORD, the line of the log to wait for, then more options for docker run
  # The container before is killed, as by a power cut: every start here has to cope with what that leaves behind.
  docker rm -f "$name" >/dev/null 2>&1 || true
  IRIS_PASSWORD="$1" docker run -d --name "$name" -p "127.0.0.1:$port:52773" -v "$volume:/durable" \
    -e ISC_DATA_DIRECTORY=/durable/iris -e IRIS_PASSWORD "${@:3}" "$image" --check-caps false --ISCAgent false >/dev/null
  for _ in $(seq 120); do
    if logged -e "$2"; then return; fi
    sleep 5
  done
  fail "the log never said: $2"
}

prepare() { # an empty durable directory that belongs to the container's user
  docker volume create "$volume" >/dev/null
  docker run --rm -u root --entrypoint chown -v "$volume:/durable" "$image" 51773:51773 /durable
}
prepare

valid=$(openssl rand -hex 12)
refused=$(openssl rand -hex 1) # 2 characters: too short for the default rules of every version
gateway_step="CSPSystem, the account" # what a start says when it gave that account another password
start "$refused" "$gateway_step"
for password in SYS "$refused"; do
  code=$(status "$password")
  [ "$code" = 401 ] || fail "after a refused password, _SYSTEM answers $code instead of 401"
done
logged "SYS was switched off for" || fail "the log does not say that SYS was switched off"
logged "Starting InterSystems IRIS instance" || fail "the log does not say when IRIS started"
before=$(docker logs "$name" 2>&1 | sed '/Starting InterSystems IRIS instance/,$d')
if ! grep -q "SYS was switched off for" <<<"$before" || ! grep -q "$gateway_step" <<<"$before"; then
  fail "the accounts kept SYS until IRIS had its ports open"
fi
gateway_account "after a refused password"
until_healthy "a refused password: SYS is off and the gateway answers, but the container is unhealthy"
echo "ok   a refused password: _SYSTEM:SYS and CSPSystem:SYS answer 401"

start "$valid" "is the password of"
[ "$(status "$valid")" = 200 ] || fail "the valid password does not sign in"
[ "$(status SYS)" = 401 ] || fail "SYS signs in beside the valid password"
gateway_account "the same data with a valid password"
echo "ok   the same data with a valid password: it signs in, SYS does not"

# Data from before the gateway's account got a password of its own: the first start is over, and
# CSPSystem still takes SYS.
older_data() {
  docker exec -i "$name" iris session IRIS -U %SYS >/dev/null <<'OBJECTSCRIPT' || fail "CSPSystem did not get SYS back for the next check"
Kill p  Set p("Password")="SYS",sc=##class(Security.Users).Modify("CSPSystem",.p)  If 'sc Do $system.Process.Terminate($job,1)
Halt
OBJECTSCRIPT
}
older_data
docker stop -t 60 "$name" >/dev/null
start "$valid" "$gateway_step"
logged "applied at the first start" || fail "older data: the first start was not over"
gateway_account "older data"
[ "$(status "$valid")" = 200 ] || fail "older data: the valid password does not sign in"
until_healthy "older data: the container is unhealthy"
echo "ok   older data, whose CSPSystem had SYS: it does not work any more, and the gateway does"

# A gateway that never got the password of its account: the next start puts that right. It asks the
# gateway for a minute first, and a container that is told to stop must not wait for that: Docker
# kills it, and IRIS with it, after ten seconds.
ini=/durable/iris/csp/bin/CSP.ini
docker exec "$name" sed -i 's/^Password=.*/Password=another/' "$ini"
docker stop -t 60 "$name" >/dev/null
start "$valid" "Executing command .*apply-password"
sleep 5
asked=$SECONDS
docker stop -t 60 "$name" >/dev/null
[ $((SECONDS - asked)) -lt 30 ] || fail "a stop waited $((SECONDS - asked)) s for the start-up script"
start "$valid" "$gateway_step"
[ "$(status "$valid")" = 200 ] || fail "a gateway without the password: it was not put right"
until_healthy "a gateway without the password: put right, but the container is unhealthy"
echo "ok   a gateway without the password of its account: the next start gives it one"

# IRIS cannot tell the gateway a new password, because CSP.ini is mounted read-only: the gateway goes
# on with SYS, and the health check says so.
older_data
docker cp "$name:$ini" "$own_ini" >/dev/null
chmod 644 "$own_ini"
docker stop -t 60 "$name" >/dev/null
start "$valid" "SYS MAY STILL WORK for CSPSystem" -v "$own_ini:$ini:ro"
[ "$(status "$valid")" = 200 ] || fail "a read-only CSP.ini: the gateway does not answer"
if healthy; then fail "a read-only CSP.ini: the container counts as healthy with SYS in force"; fi
echo "ok   a read-only CSP.ini: the gateway goes on, and the container is unhealthy"

# A hardened IRIS, whose terminal asks for a password: once it is up the start can ask it nothing there, so
# the gateway has to show whether SYS still works for CSPSystem. First it does not. Then somebody gives it
# back: with a read-only CSP.ini it stays, and the health check says so; otherwise the next start takes it
# away before IRIS is up, in single-user mode, where the terminal asks for no password.
start "$valid" "$gateway_step"
until_healthy "a CSP.ini that can be written again: the container is unhealthy"
docker exec -i "$name" iris session IRIS -U %SYS >/dev/null <<'OBJECTSCRIPT' || fail "the terminal was not hardened"
Kill p  Set p("AutheEnabled")=32,sc=##class(Security.Services).Modify("%Service_Terminal",.p)  If 'sc Do $system.Process.Terminate($job,1)
Halt
OBJECTSCRIPT
said=$(docker exec -i "$name" iris session IRIS -U %SYS <<<'Write "@@"_"in"' 2>&1 || true)
if grep -q '@@in' <<<"$said"; then fail "the terminal does not ask for a password"; fi
docker stop -t 60 "$name" >/dev/null
start "$valid" "applied at the first start"
until_healthy "a hardened IRIS: SYS is off and the gateway answers, but the container is unhealthy"
gateway_account "a hardened IRIS"
docker exec -i "$name" iris session IRIS -U %SYS >/dev/null <<OBJECTSCRIPT || true
_SYSTEM
$valid
Kill p  Set p("Password")="SYS",sc=##class(Security.Users).Modify("CSPSystem",.p)
Halt
OBJECTSCRIPT
docker exec "$name" grep -qE '^Password=(SYS|]]]U1lT)' "$ini" || fail "a hardened IRIS: CSPSystem did not get SYS back for this check"
docker stop -t 60 "$name" >/dev/null
start "$valid" "SYS MAY STILL WORK for CSPSystem" -v "$own_ini:$ini:ro"
[ "$(status SYS CSPSystem)" = 403 ] || fail "a hardened IRIS: SYS does not work for CSPSystem, as this check needs"
if healthy; then fail "a hardened IRIS: the container counts as healthy with SYS in force"; fi
start "$valid" "$gateway_step"
gateway_account "a hardened IRIS whose CSPSystem had SYS again"
until_healthy "a hardened IRIS whose CSPSystem had SYS again: the container is unhealthy"
echo "ok   a hardened IRIS: healthy while SYS does not work for CSPSystem, unhealthy when it does, and a start takes it away"

# 44 characters, what openssl rand -base64 32 gives: more than the rules of some versions allow.
# Taken or refused, SYS must not sign in. Without the volume's marker, so on fresh data.
docker rm -f "$name" >/dev/null
docker volume rm "$volume" >/dev/null
prepare
long=$(openssl rand -base64 32)
start "$long" "Aperture image: \(TO DO\|IRIS_PASSWORD is the password of\)"
[ "$(status SYS)" = 401 ] || fail "SYS signs in after a password of 44 characters"
if logged -F -e "$long"; then fail "the log holds the password"; fi
echo "ok   a password of 44 characters: SYS answers 401, the password itself $(status "$long")"
