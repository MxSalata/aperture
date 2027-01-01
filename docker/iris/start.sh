#!/bin/bash
# The image's entry point: IRIS through the base image's own iris-main (under tini, as the base
# image starts it), with the options the container was given (docker run ... <options>, or
# command: in docker compose). With a password, from IRIS_PASSWORD or the first line of the file
# that IRIS_PASSWORD_FILE names, the image's accounts get it before any port answers, at the
# container's first start (apply-password.sh; restarts keep the passwords changed since). Without
# one they keep the demonstration password SYS the image was built with, and the log warns of it.
# SYS itself counts as none: whoever asks for it gets it, and the warning.
#
# What runs in IRIS runs as the same user as this script and can read the environment of its
# processes, the container's first one included. So this script runs twice in the same process: the
# first stage takes the password out of the environment and starts the second, which reads it from a
# pipe, closes that, and keeps it in a variable that is never exported.
home=/home/irisowner/aperture
if [ -z "${APERTURE_STAGE:-}" ]; then
  APERTURE_STAGE=without-password password=${IRIS_PASSWORD:-}
  [ -z "$password" ] || APERTURE_STAGE=with-password
  if [ -n "${IRIS_PASSWORD_FILE:-}" ]; then
    # A file that is missing or empty gives a password IRIS refuses, which is never SYS. IRIS takes 255 characters.
    APERTURE_STAGE=with-password password=''
    { IFS= read -r -n 1024 password <"$IRIS_PASSWORD_FILE"; } 2>/dev/null
    password=${password%$'\r'}
    # The mark that Windows puts first: of UTF-8 it goes; of UTF-16, which this does not read, no password is left.
    case $password in
      $'\xef\xbb\xbf'*) password=${password#$'\xef\xbb\xbf'} ;;
      $'\xff\xfe'* | $'\xfe\xff'*) password='' ;;
    esac
  fi
  [ "$password" != SYS ] || APERTURE_STAGE=without-password
  unset IRIS_PASSWORD IRIS_PASSWORD_FILE
  exec 3< <(printf '%s\0' "$password")
  export APERTURE_STAGE
  exec "$0" "$@"
fi
IFS= read -r -d '' password <&3
exec 3<&-
stage=$APERTURE_STAGE
unset APERTURE_STAGE

# iris-main under tini, which has to be the container's first process (with docker run --init there is one already).
main=(/iris-main "$@")
[ $$ != 1 ] || main=(/tini -- "${main[@]}")
. "$home/apply-password.sh"
# A container that was killed (a power cut, docker kill) leaves the number of its web server's process behind. IRIS
# ends the process with that number before it starts the web server, and in the new container that can be one of its
# own: its superserver, without which the portal does not open until the next restart. No web server runs yet, so the
# number means nothing here.
rm -f "$instance/httpd/logs/httpd.pid"

if [ "$stage" = without-password ]; then
  rm -f "$sign"
  echo "Aperture image: WARNING: IRIS_PASSWORD is not set, or is SYS itself, so the accounts have the published password SYS unless it was changed in IRIS. Set one for anything but a try-out"
  exec "${main[@]}"
fi
# The sign that makes the health check fail. It stands from here until apply-password.sh has done all of its
# work, so it stays when SYS may still be in force and, though its name does not say so, when the Web Gateway
# does not answer.
touch "$sign"
before_the_ports || exit
unset password
export APERTURE_LOG="/proc/$$/fd/1" # the container's log: this process becomes tini
exec "${main[@]}" --after "$home/apply-password.sh"
