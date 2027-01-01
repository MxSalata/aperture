#!/bin/bash
# What IRIS answers behind the nginx of docker/nginx/default.conf.template must not run as a page of
# the portal's origin: every location that proxies, the commented examples for a second instance
# included, sends a policy under which an answer is no page with scripts. The portal's own page keeps
# its policy. Needs Docker only: in place of IRIS answers a server that sends a page with a script.
#   scripts/live/proxied-answers.sh [TEMPLATE]
set -euo pipefail
cd "$(dirname "$0")/../.."
template=${1:-docker/nginx/default.conf.template}
image=$(sed -n 's/^FROM \(nginx:[^ ]*\).*/\1/p' docker/Dockerfile)
name=aperture-proxied port=${PORT:-52776}
strict="default-src 'none'; sandbox; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
work=$(mktemp -d)
cleanup() {
  docker rm -f -v "$name" "$name-upstream" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap 'cleanup; rm -rf "$work"' EXIT
cleanup
fail() { echo "FAIL $*"; exit 1; }

# The examples as somebody would use them: without the comment signs.
sed -n '/^#   location /,/^#$/p' "$template" | sed 's/^# \{0,1\}//' >"$work/examples"
[ "$(grep -c '^ *location /iris-b/' "$work/examples")" -ge 7 ] || fail "the examples of the template were not found"
awk -v examples="$work/examples" '/The SysAdmin API, same origin as the app/ { while ((getline line <examples) > 0) print line } { print }' \
  "$template" >"$work/default.conf.template"
cat >"$work/upstream.conf" <<'CONF'
server {
  listen 52773;
  default_type text/html;
  location / { return 200 '<script>document.title = "ran"</script>'; }
  location ~ /refused$ { return 401 '<script>document.title = "ran"</script>'; }
}
CONF
echo '<title>the portal</title>' >"$work/index.html"
chmod -R a+rX "$work"

docker network create "$name" >/dev/null
docker run -d --name "$name-upstream" --network "$name" --network-alias iris --network-alias iris-b \
  -v "$work/upstream.conf:/etc/nginx/conf.d/default.conf:ro" "$image" >/dev/null
docker run -d --name "$name" --network "$name" -p "127.0.0.1:$port:80" \
  -e IRIS_UPSTREAM=http://iris:52773 -e IRIS_API_PREFIX=/api/admin -e IRIS_ALLOWED_ORIGINS= \
  -v "$work/default.conf.template:/etc/nginx/templates/default.conf.template:ro" \
  -v "$work/index.html:/usr/share/nginx/html/index.html:ro" "$image" >/dev/null
for _ in $(seq 30); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 1; done

headers() { curl -s -D - -o /dev/null "http://127.0.0.1:$port$1" | tr -d '\r'; }
header() { sed -n "s/^$1: //Ip" <<<"$2"; } # NAME HEADERS

# One address in each location that proxies, taken from the file itself, so a new one is checked too.
mapfile -t paths < <(awk '
  /^ *#/ { next }
  /^ *location / { path = ($2 == "~") ? "/csp/healthshare/demo/fhir/r4/metadata" : $2 "x" }
  /proxy_pass/ { print path }' "$work/default.conf.template" | sort -u)
[ "${#paths[@]}" -ge 15 ] || fail "only ${#paths[@]} proxied locations were found"
for path in "${paths[@]}" /api/admin/refused /iris-b/api/admin/refused; do
  got=$(headers "$path")
  head -n 1 <<<"$got" | grep -qE ' (200|401) ' || fail "$path: $(head -n 1 <<<"$got")"
  [ "$(header Content-Security-Policy "$got")" = "$strict" ] ||
    fail "$path: an answer may run as a page of the portal: '$(header Content-Security-Policy "$got")'"
  [ "$(header X-Content-Type-Options "$got")" = nosniff ] || fail "$path: no nosniff"
  [ "$(header Referrer-Policy "$got")" = no-referrer ] || fail "$path: no Referrer-Policy"
done
echo "ok   ${#paths[@]} proxied locations: what IRIS answers runs no script of the portal's origin"

for path in / /index.html /databases; do
  policy=$(header Content-Security-Policy "$(headers "$path")")
  grep -q "script-src 'self'" <<<"$policy" || fail "$path: the portal's page lost its policy: '$policy'"
  if grep -q sandbox <<<"$policy"; then fail "$path: the portal's page is in a sandbox"; fi
done
echo "ok   the portal's own page keeps its policy"
