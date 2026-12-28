#!/bin/bash
# The image's entry point: IRIS through the base image's own iris-main (under tini, as the base
# image starts it), with the options the container was given (docker run ... <options>, or
# command: in docker compose). With IRIS_PASSWORD set, apply-password.sh makes it the password of
# the image's accounts once IRIS is up, at the container's first start (restarts keep the
# passwords changed since); without it they keep the demonstration password SYS the image was
# built with, and the log warns of it. .sys-password-in-force is the sign that makes the health check
# fail: it stands from here until that script has done all of its work, so it stays when SYS may still
# be in force and, though its name does not say so, when the Web Gateway does not answer.
set -e
sign=/home/irisowner/aperture/.sys-password-in-force
# A container that was killed (a power cut, docker kill) leaves the number of its web server's process behind. IRIS
# ends the process with that number before it starts the web server, and in the new container that can be one of its
# own: its superserver, without which the portal does not open until the next restart. No web server runs yet, so the
# number means nothing here.
rm -f "${ISC_DATA_DIRECTORY:-/usr/irissys}/httpd/logs/httpd.pid" || true
if [ -n "${IRIS_PASSWORD:-}" ]; then
  touch "$sign" || true
  export APERTURE_LOG="/proc/$$/fd/1" # the container's log: this process becomes iris-main
  exec /iris-main "$@" --after /home/irisowner/aperture/apply-password.sh
fi
rm -f "$sign"
echo "Aperture image: WARNING: IRIS_PASSWORD is not set, so the accounts have the published password SYS unless it was changed in IRIS. Set one for anything but a try-out"
exec /iris-main "$@"
