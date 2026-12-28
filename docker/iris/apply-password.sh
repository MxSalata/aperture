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
# When SYS may still be in force after all that, the log says so and $in_force makes the container's
# health check fail. Always exits 0: a refused password must not stop IRIS.
#
# CSPSystem, which the container's own Web Gateway signs in to IRIS with, holds no role and no person
# signs in with it. So it never gets IRIS_PASSWORD but a random password, at any start at which it
# takes SYS: with a durable directory from before this step too.
home=/home/irisowner/aperture
marker="${ISC_DATA_DIRECTORY:-$home}/.aperture-password-applied"
in_force="$home/.sys-password-in-force"
say() { echo "Aperture image: $*"; }
warn_in_force() { # accounts
  touch "$in_force"
  say "WARNING: THE PUBLISHED PASSWORD SYS MAY STILL WORK for $1. Close the ports, or change the password in IRIS now"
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

# IRIS writes a new password of CSPSystem into its Web Gateway's CSP.ini itself. The gateway, a module
# of the container's Apache, reads that file when Apache starts, or restarts gracefully (USR1), which
# cuts off no request. Apache takes the signal once its children run: one that came earlier would end it.
reload_gateway() {
  local tries=30
  while [ "$(pgrep -c -x httpd)" = 1 ] && [ $((tries -= 1)) -gt 0 ]; do sleep 1; done
  pkill -USR1 -o -x httpd
}
if [ "$(takes_sys CSPSystem)" = 1 ]; then
  if randomise CSPSystem; then
    reload_gateway
    say "CSPSystem, the account of the container's Web Gateway, has a random password now instead of SYS"
  else
    warn_in_force CSPSystem
  fi
fi

if [ -e "$marker" ]; then
  say "IRIS_PASSWORD was applied at the first start; the accounts keep their passwords"
  exit 0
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

took=0 closed='' own='' open=''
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
  exit 0
fi
sed -n 's/^@@why /Aperture image: IRIS_PASSWORD not set for /p' <<<"$answers"
[ -n "$closed" ] && say "the demonstration password SYS was switched off for ${closed#, }: each has a random password now, which nobody knows"
[ -n "$own" ] && say "SYS does not work for ${own#, }: the password set earlier stays"
if [ -n "$open" ] || [ "$took$closed$own" = 0 ]; then
  open=${open#, }
  warn_in_force "${open:-the accounts of this image}"
fi
say "TO DO: choose an IRIS_PASSWORD that IRIS takes (by default 3 to 255 letters, digits and punctuation) and start a container with it (with Compose: change .env, then docker compose up -d)"
exit 0
