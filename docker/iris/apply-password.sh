#!/bin/bash
# The passwords of the image's accounts, in two steps. start.sh takes the first, before_the_ports,
# with the password in its variable $password; iris-main runs this file once IRIS is up.
#
# Before the ports: IRIS starts in single-user mode, in which nothing listens, the accounts get their
# passwords, and IRIS stops again. The password becomes that of the accounts the image build gave SYS,
# the list init.script wrote to image-accounts. Those that took it go into a record, and no later start
# touches an account in it. So a restart keeps every password changed in IRIS since, and an account an
# administrator created is never touched. The record lives with IRIS's data: in the durable directory
# when ISC_DATA_DIRECTORY is set, otherwise in the container, which a new container (docker compose up
# after a change to .env) starts without. With nothing left to do, a start leaves this step out.
#
# IRIS's rules may refuse the password (by default 3 to 255 letters, digits and punctuation). The
# published password SYS must not stay in force then: an account that refused and still takes SYS
# gets a random password, which is written nowhere. One that does not take SYS has a password of its
# own (a durable directory from before the record existed) and keeps it. The next start tries both
# again. When the step cannot be done at all, the container ends: its ports would open with SYS.
#
# CSPSystem, which the container's own Web Gateway signs in to IRIS with, holds no role and no person
# signs in with it. So it never gets the password but a random one, at any start at which it takes SYS.
#
# Once IRIS is up: makes sure that no account of the first step takes SYS after all, and asks whether
# the gateway gets through to IRIS, which has to have the password of CSPSystem as well. When SYS may
# still be in force, or the gateway does not answer, the log says so and the sign that start.sh put up
# stays, which makes the container's health check fail. Exits 0 all the same.
#
# The password is in no file, on no command line and not in the log. The one process that has it in its
# environment is the session that sets it, in single-user mode.
home=/home/irisowner/aperture
data="${ISC_DATA_DIRECTORY:-$home}"
instance="${ISC_DATA_DIRECTORY:-/usr/irissys}"
ini="$instance/csp/bin/CSP.ini"
recovery=aperture-recovery
# One account per line; an empty file, as version 1.7.6 and older wrote it, means all of them.
record="$data/.aperture-password-applied"
# Whose the password of CSPSystem is: "own", somebody's, or given here (empty in version 1.7.6 and older).
gateway_record="$data/.aperture-gateway-password"
gateway_account="CSPSystem, the account of the container's Web Gateway"
sign="$home/.sys-password-in-force"
bypass='' # -B in single-user mode, which lets no other session in
problem=''
say() { echo "Aperture image: $*"; }
warn() {
  problem=1
  say "WARNING: $*"
}
warn_in_force() { # accounts
  warn "THE PUBLISHED PASSWORD SYS MAY STILL WORK for $1. Close the ports, or change the password in IRIS now"
}

# Each session reads one statement per line. Its answers are lines that begin with "@@". What it is given
# comes as Base64 in APERTURE_ACCOUNT and APERTURE_PASSWORD and is in given() afterwards: in single-user
# mode IRIS takes each byte of its environment for a letter, and otherwise it decodes UTF-8. Bytes that are
# no UTF-8 stay a letter each, as Latin-1 has them.
in_iris() {
  {
    echo 'For n="ACCOUNT","PASSWORD" Set raw=$System.Encryption.Base64Decode($System.Util.GetEnviron("APERTURE_"_n)),given(n)=$ZConvert(raw,"I","UTF8")  Set:$ZConvert(given(n),"O","UTF8")'"'"'=raw given(n)=raw'
    cat
  } | iris session IRIS -U %SYS $bypass 2>&1
}
encoded() { printf '%s' "$1" | base64 -w 0; }

# Whether the account's password is SYS: "@@takes-sys 1" or 0. By its stored hash, which is right for
# an account that is locked or disabled for now too and counts as no failed sign-in; by a sign-in
# when there is no hash to compare. No answer when IRIS cannot read its accounts; 0 for one that is not
# there (error 838). In a session of its own, because a Login makes it that user's.
takes_sys() {
  APERTURE_ACCOUNT="$(encoded "$1")" in_iris <<'OBJECTSCRIPT' | sed -n 's/.*@@takes-sys \([01]\).*/\1/p'
Set u=given("ACCOUNT"),is="",o=""
Try { Set o=##class(Security.Users).%OpenId($ZConvert(u,"L")),is=($System.Encryption.PBKDF2("SYS",o.PasswordHashWorkFactor,o.Salt,$Length(o.Password),$Extract(o.PasswordHashAlgorithm,4,*))=o.Password) } Catch e { Set is="" }
If $IsObject(o) { Set:is="" is=''$System.Security.Login(u,"SYS") } ElseIf '##class(Security.Users).Exists(u,,.sc),$System.Status.GetErrorCodes(sc)=838 { Set is=0 }
Write:is'="" !,"@@takes-sys ",is,!
Halt
OBJECTSCRIPT
}

# 32 characters: 28 random ones, and one of each kind that password rules ask for.
randomise() {
  APERTURE_ACCOUNT="$(encoded "$1")" in_iris <<'OBJECTSCRIPT' | grep -q '@@randomised'
Kill p  Set p("Password")=$Translate($System.Encryption.Base64Encode($System.Encryption.GenCryptRand(21)),"+/=","xyz")_"aZ7.",p("ChangePassword")=0,sc=##class(Security.Users).Modify(given("ACCOUNT"),.p)  Kill p  If sc Write !,"@@randomised",!
Halt
OBJECTSCRIPT
}

# --- Before the ports ---------------------------------------------------------------------------

accounts_to_do() {
  sed 's/^[[:space:]]*//; s/[[:space:]]*$//; /^$/d' "$home/image-accounts" |
    if [ -s "$record" ]; then grep -vxiF -f "$record"; elif [ ! -e "$record" ]; then cat; fi
}
gateway_has_sys() { grep -qE '^Password=(SYS|]]]U1lT)[[:space:]]*$' "$ini" 2>/dev/null; }

# In one piece, so that a kill or a full disk leaves the file before or the new one, never an empty one.
write_record() { # FILE, lines
  printf '%s\n' "$2" >"$1.new" && [ -s "$1.new" ] && sync "$1.new" && mv "$1.new" "$1" && sync "$data"
}

# The CPF merge file, if there is one, is for the start that follows.
start_iris() { # the state it has to come to, then options
  said=$(env -u ISC_CPF_MERGE_FILE iris start IRIS "${@:2}" </dev/null 2>&1)
  [[ $(iris qlist IRIS) == *"^$1,"* ]]
}
start_single_user() { start_iris 'sign-on inhibited' nostu && bypass=-B; }
stop_iris() { # bypass in single-user mode
  bypass=''
  said=$(iris stop IRIS quietly "$@" </dev/null 2>&1)
  is_down
}
is_down() { [[ $(iris qlist IRIS) == *^down,* ]]; }

# After a kill IRIS replays its journal at the next full start, with the accounts as they were then. That would
# undo a password set in single-user mode, and SYS could be back.
was_killed() {
  in_iris <<'OBJECTSCRIPT' | grep '@@killed' >/dev/null
Set last=$Piece($Get(^%SYS("JOURNAL","LAST")),"^")  If last'="",last'["SHUTDOWN" Write !,"@@killed",!
Halt
OBJECTSCRIPT
}
# So IRIS has that start first, with a configuration of its own: no web server, and the superserver on the
# loopback address only. iris.cpf stays as it is.
recover() {
  sed -e 's/^DefaultPortBindAddress=.*/DefaultPortBindAddress=127.0.0.1/' -e 's/^WebServer=.*/WebServer=0/' \
    "$instance/iris.cpf" >"$instance/$recovery.cpf"
  [ "$(grep -cxE 'DefaultPortBindAddress=127.0.0.1|WebServer=0' "$instance/$recovery.cpf")" = 2 ] &&
    start_iris running quietly "$recovery" && stop_iris
}
remove_recovery() { rm -f "$instance/$recovery.cpf" "$instance/$recovery.cpf"_*; }

reach_single_user() {
  start_single_user || return
  was_killed || return 0
  halted
  stop_iris bypass && recover && start_single_user
}

# Gives the accounts the password, and prints what came of it for each, by its place in the list. The rules
# are asked first: for some accounts, irisowner for one, Modify takes a password that they refuse, an empty
# one too.
set_passwords() { # accounts, one per line
  APERTURE_ACCOUNT="$(encoded "$1")" APERTURE_PASSWORD="$(encoded "$password")" in_iris <<'OBJECTSCRIPT'
Set pw=given("PASSWORD"),list=given("ACCOUNT")
For i=1:1:$Length(list,$Char(10)) { Set u=$Piece(list,$Char(10),i)  If '##class(Security.Users).Exists(u,,.sc),$System.Status.GetErrorCodes(sc)=838 { Write !,"@@absent ",i,!  Continue }  Kill p  Set p("Password")=pw,p("ChangePassword")=0,sc=$System.Security.ValidatePassword(pw,u)  Try { Set:sc sc=##class(Security.Users).Modify(u,.p) } Catch e { Set sc=e.AsStatus() }  If sc { Write !,"@@set ",i,! } Else { Write !,"@@why ",i,": ",$System.Status.GetOneErrorText(sc,1),! } }
Kill given,raw,pw,p
Halt
OBJECTSCRIPT
}

# Returns only when the ports may open; otherwise the container ends with the status.
before_the_ports() {
  local todo answers='' account n=0 refusal refusals='' took=0 finished='' closed='' own='' open='' gateway='' why='' stop=''
  remove_recovery
  todo=$(accounts_to_do)
  if [ -z "$todo" ]; then
    say "IRIS_PASSWORD was applied at the first start; the accounts keep their passwords"
    if [ -e "$gateway_record" ] && ! gateway_has_sys; then return; fi
  fi
  trap 'stop=1' TERM INT # docker stop: looked at between the steps, so IRIS is never cut off in one
  halted() { [ -z "$stop" ] || { [ -z "$bypass" ] || stop_iris bypass; exit 143; }; }

  reach_single_user || why="IRIS does not start in single-user mode"
  remove_recovery
  halted
  if [ -n "$why" ]; then
    cannot "$todo" "$why"
    return
  fi
  [ ! -s "$record" ] || [ -z "$todo" ] || say "IRIS_PASSWORD was applied at an earlier start to: $(paste -sd ' ' "$record"). They keep their passwords"

  [ -n "$password" ] || [ -z "$todo" ] || say "the file that IRIS_PASSWORD_FILE names gives no password: it is missing, empty or in UTF-16 (save it as UTF-8), or the container's user (uid $UID) may not read it"

  # An account without an answer, because the session failed, counts as one that did not take the password. No
  # password is not offered: rules that somebody loosened could take it.
  [ -z "$todo" ] || [ -z "$password" ] || answers=$(set_passwords "$todo")
  while IFS= read -r account; do
    if [ -z "$account" ]; then continue; fi
    n=$((n + 1))
    if grep -qxE "@@(set|absent) $n" <<<"$answers"; then
      finished+="$account"$'\n'
      continue
    fi
    refusal=$(sed -n "s/^@@why $n: //p" <<<"$answers")
    [ -z "$refusal" ] || refusals+="Aperture image: IRIS_PASSWORD not set for $account: $refusal"$'\n'
    case "$(takes_sys "$account")" in
      0) own="$own, $account" ;;
      1) if randomise "$account"; then closed="$closed, $account"; else open="$open, $account"; fi ;;
      *) open="$open, $account" ;;
    esac
  done <<<"$todo"
  took=$(grep -c '^@@set ' <<<"$answers")
  halted

  # IRIS writes the new password into CSP.ini, which the gateway reads when Apache starts. Not into one it may not write.
  case "$(takes_sys CSPSystem)" in
    0) [ -e "$gateway_record" ] || gateway=own ;;
    1) if [ -w "$ini" ] && rm -f "$gateway_record" && randomise CSPSystem; then gateway=given; fi ;;
  esac

  # What was changed in single-user mode is safe once IRIS has stopped, so the records come after that.
  if ! stop_iris bypass || [ -n "$open" ]; then
    cannot "$todo" "the accounts could not be changed${open:+: ${open#, }}"
    return
  fi
  [ -z "$finished" ] || write_record "$record" "$(cat "$record" 2>/dev/null; printf '%s' "$finished")" ||
    say "$record cannot be written, so the next start sets these passwords again"
  [ -z "$gateway" ] || write_record "$gateway_record" "$gateway"
  halted
  trap - TERM INT
  export APERTURE_CHECK="$todo"

  [ "$took" = 0 ] || say "IRIS_PASSWORD is the password of $took of the image's accounts"
  [ "$gateway" != given ] || say "$gateway_account, has a new random password instead of SYS"
  [ -n "$closed$own" ] || return 0
  printf '%s' "$refusals"
  [ -z "$closed" ] || say "the demonstration password SYS was switched off for ${closed#, }: each has a random password now, which nobody knows"
  [ -z "$own" ] || say "SYS does not work for ${own#, }: the password set earlier stays"
  say "TO DO: choose an IRIS_PASSWORD that IRIS takes (by default 3 to 255 letters, digits and punctuation) and start a container with it (with Compose: change .env, then docker compose up -d)"
}
cannot() { # accounts still to do, why
  [ -z "$said" ] || printf '%s\n' "$said"
  if [ -z "$1" ] && is_down; then return 0; fi # CSPSystem alone: the step below sees to it
  say "STOPPED: $2, and with its ports open the published password SYS could work"
  return 1
}

# --- Once IRIS is up ----------------------------------------------------------------------------

# The accounts of the step above once more. Where IRIS's terminal asks for a password no session answers,
# and what that step saw has to do.
accounts() {
  local account closed='' open='' rest
  while IFS= read -r account; do
    if [ -z "$account" ] || [ "$(takes_sys "$account")" != 1 ]; then continue; fi
    if randomise "$account"; then closed="$closed, $account"; else open="$open, $account"; fi
    rest=$(grep -vxiF -- "$account" "$record" 2>/dev/null)
    if [ -n "$rest" ]; then write_record "$record" "$rest"; else rm -f "$record"; fi
  done <<<"${APERTURE_CHECK:-}"
  [ -z "$closed" ] || say "SYS worked again for ${closed#, }: each has a random password now, which nobody knows. TO DO: restart the container, which gives them IRIS_PASSWORD"
  [ -z "$open" ] || warn_in_force "${open#, }"
}

no_web_server() { grep -qx 'WebServer=0' "$instance/iris.cpf"; } # so no gateway here either

# IRIS writes a new password of CSPSystem into its Web Gateway's CSP.ini itself. The gateway, a module
# of the container's Apache, reads that file when Apache starts, or restarts gracefully (USR1), which
# cuts off no request. The signal would end an Apache that has no children yet, so it waits for them,
# and then until the ones that know the old password are gone.
reload_gateway() {
  local apache old='' n
  no_web_server && return
  for ((n = 0; n < 120; n++)); do
    apache=$(pgrep -o -x httpd) && old=$(pgrep -P "$apache") && break
    sleep 1
  done
  [ -n "$old" ] || return
  kill -USR1 "$apache"
  for ((n = 0; n < 60; n++)); do
    pgrep -P "$apache" | grep -qxF -- "$old" || return
    sleep 1
  done
}

# The status with which a request through the gateway comes back.
status() { # a header, or nothing
  timeout 10 bash -c 'exec 3<>"/dev/tcp/127.0.0.1/$0" && printf "GET /api/admin/info HTTP/1.0\r\n$1\r\n" >&3 && head -n 1 <&3' \
    "$(iris qlist IRIS | cut -d^ -f7)" "${1:+$1\r\n}" 2>/dev/null | cut -d' ' -f2
}

# Whether the gateway gets through to IRIS, asked up to so many times, a second apart: a request without
# a user name is for IRIS to refuse (401). A gateway that IRIS does not let in answers 500 instead.
gateway_answers() { # times
  local n
  no_web_server && return 0
  for ((n = 0; n < $1; n++)); do
    [ "$n" = 0 ] || sleep 1
    case $(status) in [1-4]??) return 0 ;; esac
  done
  return 1
}

# Whether the gateway shows that SYS is not CSPSystem's password any more: it gets through to IRIS with
# the one in its CSP.ini, which is another (in clear, or "]]]" and Base64), and IRIS refuses a sign-in
# with SYS (401; it would be 403, for want of a role).
gateway_rules_out_sys() {
  gateway_answers 60 && [ -r "$ini" ] && ! gateway_has_sys &&
    [ "$(status "Authorization: Basic $(printf CSPSystem:SYS | base64)")" = 401 ]
}

gateway() {
  local sys why='instead of SYS'
  sys=$(takes_sys CSPSystem)
  # A hardened IRIS asks for a password at its terminal too, so no session answers and none can change
  # anything. The gateway answers there instead.
  if [ -z "$sys" ] && gateway_rules_out_sys; then sys=0; fi
  if [ "$sys" = 0 ]; then
    # Somebody's own password, and theirs to look after, unless it was given here.
    if [ ! -e "$gateway_record" ] || grep -qx own "$gateway_record" || gateway_answers 60; then return; fi
    why='because the gateway did not get through to IRIS with the one before'
  fi
  # At its start IRIS puts a file of its own in the place of one it may not write, but not of a mounted one.
  if [ -e "$ini" ] && [ ! -w "$ini" ]; then
    say "$gateway_account, keeps its password, because IRIS cannot write a new one into $ini. Make that file writable and restart the container"
  elif [ -n "$sys" ]; then
    # A second time when the first new password did not reach the gateway.
    write_record "$gateway_record" given
    for _ in 1 2; do
      randomise CSPSystem || break
      reload_gateway
      if gateway_answers 20; then
        say "$gateway_account, has a new random password $why"
        return
      fi
    done
    sys=$(takes_sys CSPSystem)
  fi
  [ "$sys" = 0 ] || warn_in_force "$gateway_account"
  gateway_answers 20 || warn "THE WEB GATEWAY OF THIS CONTAINER DOES NOT GET THROUGH TO IRIS, so the portal does not open. Restart the container: a start gives the gateway another password. If that does not help, look at $ini and at CSP.log beside it"
}

# Read by start.sh, this file only defines the steps.
[ "${BASH_SOURCE[0]}" = "$0" ] || return 0

# A gateway that does not answer can take minutes, and a container told to stop waits for the command
# iris-main runs, longer than Docker waits before it kills IRIS. So all of this goes on by itself, and
# writes to the container's log directly.
once_iris_is_up() {
  accounts
  gateway
  [ -n "$problem" ] || rm -f "$sign"
}
if { : >>"${APERTURE_LOG:-}"; } 2>/dev/null; then
  once_iris_is_up </dev/null >>"$APERTURE_LOG" 2>&1 &
else
  once_iris_is_up
fi
exit 0
