#!/bin/bash
# From the first moment a port of a container with IRIS_PASSWORD answers, the published password SYS
# must not sign in, and no process of the instance may hold IRIS_PASSWORD afterwards. A client tries SYS
# on both ports, without a pause, from before the container starts; on new data, on a new durable
# directory, and on data of a try-out (SYS in force) that was killed. An account that refuses the
# password must not make a restart undo what was changed in IRIS since. The password is the one that was
# given, whatever its characters, from IRIS_PASSWORD and from a file, and SYS itself counts as none.
#   scripts/live/first-start.sh aperture-iris:local [new] [durable] [killed] [refused] [cannot] [characters] [sys] [marks] [empty]
set -euo pipefail
image=${1:?usage: first-start.sh IMAGE [CASE...]}
cases=("${@:2}")
[ "${#cases[@]}" -gt 0 ] || cases=(new durable killed refused cannot characters sys marks empty)
name=aperture-first volume=aperture-first-data net=aperture-first-net
password=$(openssl rand -hex 12)
work=$(mktemp -d)
cleanup() {
  docker rm -f -v "$name" "$name-client" "$net" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap 'cleanup; rm -rf "$work"' EXIT
fail() {
  echo "FAIL $*"
  docker logs "$name" 2>&1 | grep "Aperture image" || true
  exit 1
}

# The client shares the network of the container under test, so it asks the ports themselves and is
# refused at once while nothing listens. It asks on the container's own address, as from outside.
cat >"$work/client.py" <<'PYTHON'
import base64, http.client, os, socket, sys, threading, time
import iris

what, password = sys.argv[1], os.environ['PASSWORD']
host = socket.gethostbyname(socket.gethostname())


def web(user, pw):
    c = http.client.HTTPConnection(host, 52773, timeout=10)
    try:
        c.request('GET', '/api/admin/info', headers={
            'Authorization': 'Basic ' + base64.b64encode(f'{user}:{pw}'.encode()).decode()})
        return c.getresponse().status
    except OSError:
        return None
    except http.client.HTTPException:
        return None
    finally:
        c.close()


def superserver(user, pw):
    try:
        iris.connect(host, 1972, 'USER', user, pw, timeout=10).close()
        return 200
    except Exception as e:
        return 401 if 'Access Denied' in str(e) else None


def wait_for(ask, user, pw, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if ask(user, pw) == 200:
            return True
        time.sleep(1)
    return False


def sys_password():
    """Tries SYS until both ports have answered for 20 seconds."""
    began, answered, signed_in, stop = time.time(), {}, [], threading.Event()

    def loop(port, ask):
        n = 0
        while not stop.is_set():
            user = ('_SYSTEM', 'SuperUser', 'Admin')[n % 3]
            n += 1
            at = time.time()
            status = ask(user, 'SYS')
            if status in (200, 401, 403):
                answered.setdefault(port, at)
            if status == 200:
                signed_in.append(f'{user} on {port}')

    threads = [threading.Thread(target=loop, args=a) for a in [(52773, web), (1972, superserver)] * 2]
    for t in threads:
        t.start()
    print('trying', flush=True)
    while time.time() - began < 300 and not (len(answered) == 2 and time.time() - max(answered.values()) > 20):
        time.sleep(0.2)
    stop.set()
    for t in threads:
        t.join()
    if len(answered) < 2:
        return f'only these ports answered within five minutes: {sorted(answered)}'
    if signed_in:
        return f'SYS signed in {len(signed_in)} times: {sorted(set(signed_in))}'


def signs_in():
    # A minute longer than IRIS locks an account after the client's own failed sign-ins.
    for port, ask in ((52773, web), (1972, superserver)):
        if not wait_for(ask, '_SYSTEM', password, 120):
            return f'the password does not sign in on {port}'


def refused():
    # Once: the account has just signed in with its real password, so it is not locked.
    for port, ask in ((52773, web), (1972, superserver)):
        if ask('_SYSTEM', password) != 401:
            return f'the old password is not refused on {port}'


def environment():
    """What code that runs in IRIS can read: its own environment, and that of every process of its user."""
    connection = iris.connect(host, 1972, 'USER', '_SYSTEM', password)
    cursor = connection.cursor()
    cursor.execute('CREATE OR REPLACE FUNCTION ApertureCheck.Own(n VARCHAR(50)) RETURNS VARCHAR(999) '
                   'LANGUAGE OBJECTSCRIPT { Quit "value:"_$System.Util.GetEnviron(n) }')
    cursor.execute('CREATE OR REPLACE FUNCTION ApertureCheck.Holders(pw VARCHAR(99)) RETURNS VARCHAR(9999) '
                   'LANGUAGE PYTHON {\n'
                   ' import glob\n'
                   ' pw = pw.encode()\n'
                   ' read, held = 0, []\n'
                   ' for d in glob.glob("/proc/[0-9]*"):\n'
                   '  for f in ("environ", "cmdline"):\n'
                   '   try:\n'
                   '    s = open(d + "/" + f, "rb").read()\n'
                   '   except OSError:\n'
                   '    continue\n'
                   '   read += 1\n'
                   '   if any(p in s for p in pw.split()): held.append(d + "/" + f)\n'
                   ' return str(read) + " read, held by: " + " ".join(held)\n}')
    cursor.execute("SELECT ApertureCheck.Own('IRIS_PASSWORD')")
    own = cursor.fetchone()[0]
    # In clear, and as Base64, the form in which apply-password.sh hands it to IRIS.
    cursor.execute('SELECT ApertureCheck.Holders(?)', [password + ' ' + base64.b64encode(password.encode()).decode()])
    holders = cursor.fetchone()[0]
    for f in ('Own', 'Holders'):
        cursor.execute(f'DROP FUNCTION ApertureCheck.{f}')
    connection.close()
    if own != 'value:':
        return 'code in IRIS reads IRIS_PASSWORD from its environment'
    if int(holders.split()[0]) < 20:
        return f'the processes could not be read: {holders}'
    if not holders.endswith('held by: '):
        return f'code in IRIS finds the password in /proc: {holders}'


problem = {'sys': sys_password, 'signs-in': signs_in, 'refused': refused, 'environment': environment}[what]()
if problem:
    print('PROBLEM ' + problem)
    sys.exit(1)
PYTHON

client() { # WHAT, then options for docker run
  PASSWORD=$password docker run -i --name "$name-client" --network "container:$net" -e PASSWORD "${@:2}" \
    --entrypoint bash "$image" -c "python3 -m zipfile -e /usr/irissys/dev/python/intersystems_irispython-*.whl /tmp/driver &&
      PYTHONPATH=/tmp/driver python3 - $1" <"$work/client.py" >"$work/client.log" 2>&1
}
asks() { # WHAT, and the words for a failure
  docker rm -f "$name-client" >/dev/null 2>&1 || true
  client "$1" || fail "$2: $(tail -n 3 "$work/client.log")"
}

run() { # options for docker run
  docker rm -f -v "$name" >/dev/null 2>&1 || true
  docker run -d --name "$name" --network "container:$net" "$@" "$image" --check-caps false --ISCAgent false >/dev/null
}
healthy() { # what the image's own health check says now
  docker exec "$name" sh -c "$(docker inspect -f '{{index .Config.Healthcheck.Test 1}}' "$name")" >/dev/null 2>&1
}
until_healthy() {
  for _ in $(seq 120); do
    if healthy; then return; fi
    sleep 1
  done
  fail "$1: the container did not become healthy"
}

# Starts a container while the client tries SYS, and looks at the outcome.
watched_start() { # words for it, then options for docker run
  docker rm -f "$name-client" >/dev/null 2>&1 || true
  client sys &
  local trying=$!
  for _ in $(seq 60); do
    if grep -q trying "$work/client.log" 2>/dev/null; then break; fi
    sleep 1
  done
  IRIS_PASSWORD=$password run -e IRIS_PASSWORD "${@:2}"
  wait "$trying" || fail "$1: $(tail -n 3 "$work/client.log")"
  : >"$work/client.log"
  until_healthy "$1"
  asks signs-in "$1"
  echo "ok   $1: SYS never signed in, on neither port, and the password does"
}

logged() { # grep's options and pattern; the log is read whole first, since pipefail counts a cut-off "docker logs" as a failure
  local log
  log=$(docker logs "$name" 2>&1)
  grep -q "$@" <<<"$log"
}

in_iris() { # ObjectScript, one statement per line, in %SYS; the last one writes @@ok
  local said
  said=$(docker exec -i "$name" iris session IRIS -U %SYS 2>&1)
  grep -q '@@ok' <<<"$said" || fail "a step of this check did not work in IRIS: $1: $said"
}
new_volume() {
  docker rm -f -v "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
  docker volume create "$volume" >/dev/null
  docker run --rm -u root --entrypoint chown -v "$volume:/durable" "$image" 51773:51773 /durable
}
durable=(-v "$volume:/durable" -e ISC_DATA_DIRECTORY=/durable/iris)
cleanup
docker run -d --name "$net" --entrypoint sleep "$image" infinity >/dev/null

case_new() {
  watched_start "a new container"
  asks environment "a new container"
  if logged -F -- "$password"; then fail "the log holds the password"; fi
  echo "ok   no process of the instance holds the password, and the log does not either"
}

case_durable() {
  new_volume
  watched_start "a new durable directory" "${durable[@]}"
}

# A try-out on a durable directory, without IRIS_PASSWORD, that somebody signed in to and that was then
# killed: IRIS replays its journal at the next start, with what it holds about the accounts.
case_killed() {
  new_volume
  run "${durable[@]}"
  until_healthy "a try-out"
  password=SYS asks signs-in "a try-out"
  in_iris "the journal is written out" <<'OBJECTSCRIPT'
Set sc=##class(%SYS.Journal.System).Sync()  Write !,"@@ok",!
Halt
OBJECTSCRIPT
  docker kill "$name" >/dev/null
  watched_start "a try-out that was killed, then given a password" "${durable[@]}"
}

# One account refuses the password, by a rule of this IRIS's own; the others take it. Then somebody
# changes _SYSTEM's password in IRIS: a restart must keep it, and try only the account that refused.
case_refused() {
  new_volume
  run "${durable[@]}"
  until_healthy "a try-out with a rule of its own"
  in_iris "a rule that refuses the password for Admin alone" <<'OBJECTSCRIPT'
Set r=##class(%Routine).%New("ZAPERTURECHECK.MAC")
Do r.WriteLine("ZAPERTURECHECK ; refuses for Admin what this check gives, 24 characters, and not the 32 random ones"),r.WriteLine("CHECK(Username,Password) PUBLIC { Quit $Select(($ZConvert(Username,""L"")=""admin"")&&($Length(Password)=24):$System.Status.Error(5001,""not for Admin""),1:1) }")
Set sc=r.Save()  Set:sc sc=r.Compile()
Kill p  Set p("PasswordValidationRoutine")="CHECK^ZAPERTURECHECK"  Set:sc sc=##class(Security.System).Modify("SYSTEM",.p)
Write:sc !,"@@ok",!  Write:'sc $System.Status.GetErrorText(sc),!
Halt
OBJECTSCRIPT
  docker stop -t 60 "$name" >/dev/null
  watched_start "a password that one account refuses" "${durable[@]}"
  logged "SYS was switched off for Admin" || fail "the log does not say that Admin refused the password"
  first=$password password=$(openssl rand -hex 12)
  docker exec -i -e NEW_PASSWORD="$password" "$name" iris session IRIS -U %SYS >/dev/null <<'OBJECTSCRIPT'
Kill p  Set p("Password")=$System.Util.GetEnviron("NEW_PASSWORD"),sc=##class(Security.Users).Modify("_SYSTEM",.p)
Halt
OBJECTSCRIPT
  docker restart -t 60 "$name" >/dev/null
  until_healthy "a restart after one account refused the password"
  asks signs-in "a restart brought the first password back on an account whose password was changed in IRIS"
  password=$first
  asks refused "a restart after one account refused the password"
  echo "ok   one account refused the password: a restart keeps what was changed in IRIS on the others"
}

# IRIS cannot read its accounts, or not change them: the container ends, since its ports would open with SYS.
case_cannot() {
  local harm security=/usr/irissys/mgr/irissecurity
  for harm in "chmod 000 $security" "chmod 400 $security/IRIS.DAT && chmod 500 $security"; do
    docker rm -f -v "$name" >/dev/null 2>&1 || true
    docker run -d --name "$name" -e IRIS_PASSWORD="$password" --entrypoint bash "$image" \
      -c "$harm && exec /home/irisowner/aperture/start.sh --check-caps false --ISCAgent false" >/dev/null
    [ "$(timeout 120 docker wait "$name")" = 1 ] || fail "the accounts cannot be changed ($harm), and the container goes on"
    logged "STOPPED" || fail "the accounts cannot be changed ($harm), and the log does not say why the container ended"
    if logged "Starting superserver"; then fail "the accounts cannot be changed ($harm), and IRIS opened its ports"; fi
  done
  echo "ok   accounts that cannot be changed: the container ends before IRIS opens a port"
}

run_with_file() { # the file's bytes come on stdin
  cat >"$work/password"
  chmod 644 "$work/password"
  run -v "$work/password:/run/secrets/iris_password:ro" -e IRIS_PASSWORD_FILE=/run/secrets/iris_password
}

# Starts one container with IRIS_PASSWORD and one with a file, and signs in with the password on both ports.
both_ways() { # words for it
  local way
  for way in IRIS_PASSWORD IRIS_PASSWORD_FILE; do
    if [ "$way" = IRIS_PASSWORD ]; then
      IRIS_PASSWORD=$password run -e IRIS_PASSWORD
    else
      printf '%s\n' "$password" | run_with_file
    fi
    until_healthy "$1, by $way"
    asks signs-in "$1, by $way"
  done
}

# In single-user mode IRIS does not decode its environment, so a letter outside ASCII is the one to get wrong.
case_characters() {
  password='pässwörd "$HOME\`%'"'1"
  both_ways "a password with umlauts, quotes, a dollar sign, a backslash and a backtick"
  echo "ok   a password with umlauts, quotes, a dollar sign, a backslash and a backtick signs in"
}

# Somebody who asks for SYS gets it with the warning, and is not locked out, by a restart neither.
case_sys() {
  password=SYS
  both_ways "IRIS_PASSWORD=SYS"
  logged "WARNING: IRIS_PASSWORD is not set, or is SYS itself" || fail "IRIS_PASSWORD=SYS, and the log does not warn of it"
  docker restart -t 60 "$name" >/dev/null
  until_healthy "a restart with IRIS_PASSWORD=SYS"
  asks signs-in "a restart with IRIS_PASSWORD=SYS"
  echo "ok   IRIS_PASSWORD=SYS counts as none: SYS signs in, after a restart too, and the log warns"
}

# Files as Windows writes them: a mark first, and a carriage return at the end of the line. UTF-16 cannot be
# read, so it has to count as refused, and not as a password with the mark before it, which nobody would guess.
case_marks() {
  local order given=$password
  printf '\xef\xbb\xbf%s\r\n' "$given" | run_with_file
  until_healthy "a file in UTF-8 with its mark"
  asks signs-in "a file in UTF-8 with its mark"
  for order in LE BE; do
    printf '\xef\xbb\xbf%s\r\n' "$given" | iconv -f UTF-8 -t "UTF-16$order" | run_with_file
    until_healthy "a file in UTF-16$order"
    logged "in UTF-16" || fail "a file in UTF-16$order: the log does not say that it gives no password"
    if logged "IRIS_PASSWORD is the password of"; then fail "a file in UTF-16$order: the log says that its password was set"; fi
    password=SYS asks refused "a file in UTF-16$order"
  done
  echo "ok   a file with the mark of UTF-8 gives its password; one in UTF-16 counts as refused, and the log says so"
}

# An IRIS whose rules somebody loosened takes an empty password too. A file with nothing in it must not give it one.
case_empty() {
  new_volume
  run "${durable[@]}"
  until_healthy "a try-out whose rules take an empty password"
  in_iris "rules that take an empty password" <<'OBJECTSCRIPT'
Kill p  Set p("PasswordPattern")="0.255ANP",sc=##class(Security.System).Modify("SYSTEM",.p)
Set:sc sc=$System.Security.ValidatePassword("","_SYSTEM")
Write:sc !,"@@ok",!  Write:'sc $System.Status.GetErrorText(sc),!
Halt
OBJECTSCRIPT
  docker stop -t 60 "$name" >/dev/null
  : >"$work/password"
  chmod 644 "$work/password"
  run "${durable[@]}" -v "$work/password:/run/secrets/iris_password:ro" -e IRIS_PASSWORD_FILE=/run/secrets/iris_password
  until_healthy "an empty file, where the rules take an empty password"
  logged "gives no password" || fail "an empty file: the log does not say that it gives no password"
  if logged "IRIS_PASSWORD is the password of"; then fail "an empty file: the log says that its password was set"; fi
  password='' asks refused "an empty file, where the rules take an empty password"
  echo "ok   a file with nothing in it gives no account an empty password, also where IRIS would take one"
}

for one in "${cases[@]}"; do "case_$one"; done
