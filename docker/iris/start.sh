#!/bin/bash
# The image's entry point: IRIS through the base image's own iris-main (under tini, as the base
# image starts it), with the options the container was given (docker run ... <options>, or
# command: in docker compose). With IRIS_PASSWORD set, apply-password.sh makes it the password of
# the image's accounts once IRIS is up, at the container's first start (restarts keep the
# passwords changed since); without it they keep the demonstration password SYS the image was
# built with, and the log warns of it. .sys-password-in-force is that script's sign for the health
# check that it could not switch SYS off; it speaks of one start only.
set -e
rm -f /home/irisowner/aperture/.sys-password-in-force
if [ -n "${IRIS_PASSWORD:-}" ]; then
  exec /iris-main "$@" --after /home/irisowner/aperture/apply-password.sh
fi
echo "Aperture image: WARNING: IRIS_PASSWORD is not set, so the accounts have the published password SYS unless it was changed in IRIS. Set one for anything but a try-out"
exec /iris-main "$@"
