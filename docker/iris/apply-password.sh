#!/bin/bash
# Run by iris-main once IRIS is up (see start.sh). On the first start only, IRIS_PASSWORD becomes
# the password of the accounts the image build gave SYS, the list init.script wrote to
# image-accounts; then a marker records that it was applied. So a restart keeps every password
# changed in IRIS since, and an account an administrator created is never touched. The marker
# lives with IRIS's data: in the durable directory when ISC_DATA_DIRECTORY is set, otherwise in the
# container, which a new container (docker compose up after a change to .env) starts without.
# IRIS reads the password from its own environment, so it is never written to a file, a command
# line or the log.
#
# IRIS's rules may refuse the password (by default 3 to 255 letters, digits and punctuation). The
# published password SYS must not stay in force then: an account that refused and still takes SYS
# gets a random password, which is written nowhere. One that does not take SYS has a password of its
# own (a durable directory from before the marker existed) and keeps it. The marker stays absent, so
# the next start tries again, on the accounts with a random password too.
#
# CSPSystem, which the container's own Web Gateway signs in to IRIS with, holds no role and no person
# signs in with it. So it never gets IRIS_PASSWORD but a random password, at any start at which it
# takes SYS: with a durable directory from before this step too. The gateway has to have it as well,
# so it is asked afterwards, and at every later start, whether it still gets through to IRIS.
#
# When SYS may still be in force after all that, or the gateway does not answer, the log says so and
# the sign that start.sh put up stays, which makes the container's health check fail. Always exits 0:
# a refused password must not stop IRIS.
home=/home/irisowner/aperture
data="${ISC_DATA_DIRECTORY:-$home}"
instance="${ISC_DATA_DIRECTORY:-/usr/irissys}"
problem=''
say() { echo "Aperture image: $*"; }
warn() {
  problem=1
  say "WARNING: $*"
}
warn_in_force() { # accounts
  warn "THE PUBLISHED PASSWORD SYS MAY STILL WORK for $1. Close the ports, or change the password in IRIS now"
}

# Whether the account's password is SYS: "@@takes-sys 1" or 0. By its stored hash, which is right for
# an account that is locked or disabled for now too and counts as no failed sign-in; by a sign-in
# when there is no hash to compare. In a session of its own, because a Login makes it that user's.
takes_sys() {
  APERTURE_ACCOUNT="$1" iris session IRIS -U %SYS 2>&1 <<'OBJECTSCRIPT' | sed -n 's/.*@@takes-sys \([01]\).*/\1/p'
Set u=$System.Util.GetEnviron("APERTURE_ACCOUNT"),is=""
Try { Set o=##class(Security.Users).%OpenId($ZConvert(u,"L")),is=($System.Encryption.PBKDF2("SYS",o.PasswordHashWorkFactor,o.Salt,$Length(o.Password),$Extract(o.PasswordHashAlgorithm,4,*))=o.Password) } Catch e { Set is="" }
Set:is="" is=''$System.Security.Login(u,"SYS")  Write !,"@@takes-sys ",is,!
Halt
OBJECTSCRIPT
}

# 32 characters: 28 random ones, and one of each kind that password rules ask for.
randomise() {
  APERTURE_ACCOUNT="$1" iris session IRIS -U %SYS 2>&1 <<'OBJECTSCRIPT' | grep -q '@@randomised'
Kill p  Set p("Password")=$Translate($System.Encryption.Base64Encode($System.Encryption.GenCryptRand(21)),"+/=","xyz")_"aZ7.",p("ChangePassword")=0,sc=##class(Security.Users).Modify($System.Util.GetEnviron("APERTURE_ACCOUNT"),.p)  Kill p  If sc Write !,"@@randomised",!
Halt
OBJECTSCRIPT
}

accounts() {
  local marker="$data/.aperture-password-applied" answers account took=0 closed='' own='' open=''
  if [ -e "$marker" ]; then
    say "IRIS_PASSWORD was applied at the first start; the accounts keep their passwords"
    return
  fi

  # Each session reads one statement per line. Its answers are lines that begin with "@@"; an account
  # without an answer, because the session failed, counts as one that did not take the password.
  answers=$(iris session IRIS -U %SYS 2>&1 <<'OBJECTSCRIPT'
Set pw=$System.Util.GetEnviron("IRIS_PASSWORD"),list=##class(%Stream.FileCharacter).%New(),sc=list.LinkToFile("/home/irisowner/aperture/image-accounts")
While 'list.AtEnd { Set u=$ZStrip(list.ReadLine(),"<>W")  Continue:u=""  If '##class(Security.Users).Exists(u) { Write !,"@@absent ",u,!  Continue }  Kill p  Set p("Password")=pw,p("ChangePassword")=0,sc=##class(Security.Users).Modify(u,.p)  If sc { Write !,"@@set ",u,! } Else { Write !,"@@why ",u,": ",$Translate($system.Status.GetErrorText(sc),$Char(13,10),"  "),! } }
Kill pw,p,list
Halt
OBJECTSCRIPT
  )
  answered() { grep -qxF -- "@@$1 $2" <<<"$answers"; }

  while IFS= read -r account; do
    account=$(sed 's/^[[:space:]]*//; s/[[:space:]]*$//' <<<"$account")
    if [ -z "$account" ] || answered absent "$account"; then continue; fi
    if answered set "$account"; then
      took=$((took + 1))
      continue
    fi
    case "$(takes_sys "$account")" in
      0) own="$own, $account" ;;
      1) if randomise "$account"; then closed="$closed, $account"; else open="$open, $account"; fi ;;
      *) open="$open, $account" ;;
    esac
  done <"$home/image-accounts"

  [ "$took" -gt 0 ] && say "IRIS_PASSWORD is the password of $took of the image's accounts"
  if [ "$took" -gt 0 ] && [ -z "$closed$own$open" ]; then
    touch "$marker"
    return
  fi
  sed -n 's/^@@why /Aperture image: IRIS_PASSWORD not set for /p' <<<"$answers"
  [ -n "$closed" ] && say "the demonstration password SYS was switched off for ${closed#, }: each has a random password now, which nobody knows"
  [ -n "$own" ] && say "SYS does not work for ${own#, }: the password set earlier stays"
  if [ -n "$open" ] || [ "$took$closed$own" = 0 ]; then
    open=${open#, }
    warn_in_force "${open:-the accounts of this image}"
  fi
  say "TO DO: choose an IRIS_PASSWORD that IRIS takes (by default 3 to 255 letters, digits and punctuation) and start a container with it (with Compose: change .env, then docker compose up -d)"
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
gateway_rules_out_sys() { # CSP.ini
  gateway_answers 60 && [ -r "$1" ] && ! grep -qE '^Password=(SYS|]]]U1lT)[[:space:]]*$' "$1" &&
    [ "$(status "Authorization: Basic $(printf CSPSystem:SYS | base64)")" = 401 ]
}

gateway() {
  local given="$data/.aperture-gateway-password" ini="$instance/csp/bin/CSP.ini" sys
  local who="CSPSystem, the account of the container's Web Gateway" why='instead of SYS'
  sys=$(takes_sys CSPSystem)
  # A hardened IRIS asks for a password at its terminal too, so no session answers and none can change
  # anything. The gateway answers there instead.
  if [ -z "$sys" ] && gateway_rules_out_sys "$ini"; then sys=0; fi
  if [ "$sys" = 0 ]; then
    # Somebody's own password, and theirs to look after, unless it was given here.
    if [ ! -e "$given" ] || gateway_answers 60; then return; fi
    why='because the gateway did not get through to IRIS with the one before'
  fi
  # At its start IRIS puts a file of its own in the place of one it may not write, but not of a mounted one.
  if [ -e "$ini" ] && [ ! -w "$ini" ]; then
    say "$who, keeps its password, because IRIS cannot write a new one into $ini. Make that file writable and restart the container"
  elif [ -n "$sys" ]; then
    # A second time when the first new password did not reach the gateway.
    touch "$given"
    for _ in 1 2; do
      randomise CSPSystem || break
      reload_gateway
      if gateway_answers 20; then
        say "$who, has a new random password $why"
        return
      fi
    done
    sys=$(takes_sys CSPSystem)
  fi
  [ "$sys" = 0 ] || warn_in_force "$who"
  gateway_answers 20 || warn "THE WEB GATEWAY OF THIS CONTAINER DOES NOT GET THROUGH TO IRIS, so the portal does not open. Restart the container: a start gives the gateway another password. If that does not help, look at $ini and at CSP.log beside it"
}

the_rest() {
  gateway
  [ -n "$problem" ] || rm -f "$home/.sys-password-in-force"
}

# The people's accounts first: they are the ones that hold roles. A gateway that does not answer can
# take minutes, and a container told to stop waits for the command iris-main runs, longer than Docker
# waits before it kills IRIS. So the rest goes on by itself, and writes to the container's log directly.
accounts
if { : >>"${APERTURE_LOG:-}"; } 2>/dev/null; then
  the_rest </dev/null >>"$APERTURE_LOG" 2>&1 &
else
  the_rest
fi
exit 0
