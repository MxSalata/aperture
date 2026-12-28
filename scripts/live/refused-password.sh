#!/bin/bash
# A container whose IRIS_PASSWORD IRIS refuses must not keep the published password SYS, and the
# same data started with a valid password must sign in with it. SYS must not work for the Web
# Gateway's own account either, and the gateway, which every answer here comes through, must go on
# working. Uses a durable directory, so the second container finds the first one's accounts.
#   scripts/live/refused-password.sh aperture-iris:local
set -euo pipefail
image=${1:?usage: refused-password.sh IMAGE}
name=aperture-refused volume=aperture-refused-data port=${PORT:-52775}
base=http://localhost:$port/api/admin/info
cleanup() { docker rm -f -v "$name" >/dev/null 2>&1 || true; docker volume rm "$volume" >/dev/null 2>&1 || true; }
fail() { echo "FAIL $*"; docker logs "$name" 2>&1 | grep "Aperture image" || true; exit 1; }
# Whether the container's log holds a line. The log is read whole first: "docker logs | grep -q" ends
# at the first match, and with pipefail the cut-off "docker logs" then counts as no match.
logged() { # grep's options and pattern
  local log
  log=$(docker logs "$name" 2>&1)
  grep -q "$@" <<<"$log"
}
# Asks again while the gateway has no connection to IRIS (500): it restarts once its account has
# another password, which takes a second or two.
status() { # PASSWORD [ACCOUNT]
  local code
  for _ in $(seq 15); do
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
trap cleanup EXIT
cleanup

start() { # PASSWORD, then the line of the log to wait for
  docker rm -f "$name" >/dev/null 2>&1 || true
  IRIS_PASSWORD="$1" docker run -d --name "$name" -p "127.0.0.1:$port:52773" -v "$volume:/durable" \
    -e ISC_DATA_DIRECTORY=/durable/iris -e IRIS_PASSWORD "$image" --check-caps false --ISCAgent false >/dev/null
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
start "$refused" "Aperture image: TO DO"
for password in SYS "$refused"; do
  code=$(status "$password")
  [ "$code" = 401 ] || fail "after a refused password, _SYSTEM answers $code instead of 401"
done
logged "SYS was switched off for" || fail "the log does not say that SYS was switched off"
gateway_account "after a refused password"
echo "ok   a refused password: _SYSTEM:SYS and CSPSystem:SYS answer 401"

start "$valid" "is the password of"
[ "$(status "$valid")" = 200 ] || fail "the valid password does not sign in"
[ "$(status SYS)" = 401 ] || fail "SYS signs in beside the valid password"
gateway_account "the same data with a valid password"
echo "ok   the same data with a valid password: it signs in, SYS does not"

# Data from before the gateway's account got a password of its own: the first start is over, and
# CSPSystem still takes SYS. The log of the next start says whether it found it so.
docker exec -i "$name" iris session IRIS -U %SYS >/dev/null <<'OBJECTSCRIPT' || fail "CSPSystem did not get SYS back for the next check"
Kill p  Set p("Password")="SYS",sc=##class(Security.Users).Modify("CSPSystem",.p)  If 'sc Do $system.Process.Terminate($job,1)
Halt
OBJECTSCRIPT
docker stop -t 60 "$name" >/dev/null
start "$valid" "applied at the first start"
logged "CSPSystem, the account" || fail "older data: the log does not say that CSPSystem has another password"
gateway_account "older data"
[ "$(status "$valid")" = 200 ] || fail "older data: the valid password does not sign in"
echo "ok   older data, whose CSPSystem had SYS: it does not work any more, and the gateway does"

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
