#!/usr/bin/env bash
# Checks Workers Cache on a deployed API. Local dev and Vitest cannot exercise it.
# Usage: scripts/check-edge-cache.sh [base-url]
set -u
B=${1:-https://api.commute.shiorilabs.id}
N=$(date +%s)$RANDOM
fail=0
H=$(mktemp) O=$(mktemp)
trap 'rm -f "$H" "$O"' EXIT

get() { # path [curl args]; sets code, size, and the headers in $H
  local p=$1; shift
  read -r code size < <(curl -s --max-time 10 -D "$H" -o "$O" -w '%{http_code} %{size_download}\n' "$@" "$B$p")
}
hdr() { grep -i "^$1:" "$H" | tail -1 | cut -d' ' -f2- | tr -d '\r'; }
check() { # label, ok?
  if [ "$2" = 1 ]; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi
}
is() { [ "$1" = "$2" ] && echo 1 || echo 0; }

# Unique query strings, so every check starts from an empty cache entry.
for p in "/operators?probe=$N" "/stations/KCI/MRI/timetable/grouped?compact=1&day=WD&probe=$N"; do
  get "$p"; sleep 1; get "$p"
  check "second read is a HIT: ${p%%\?*} ($(hdr cf-cache-status))" "$(is "$(hdr cf-cache-status)" HIT)"
done

for p in "/_internal/trips/KCI-BOO/MRTJ-LBB?probe=$N" "/_internal/otw/KCI-BOO/MRTJ-LBB?probe=$N" "/fares/KCI-BOO/MRTJ-LBB?probe=$N" \
  "/stations/KCI/MRI/headway?day=WD&probe=$N" "/stations/KCI/ZZZZ?probe=$N"; do
  get "$p"; sleep 1; get "$p"; s=$(hdr cf-cache-status) cc=$(hdr cache-control)
  case "$s/$cc" in
    HIT/* | */*public* | */) ok=0 ;;
    *) ok=1 ;;
  esac
  check "never shared: ${p%%\?*} (${s:-no status}, ${cc:-no cache-control})" $ok
done

# A 304 the worker sends on a cache miss must not be stored for everyone else.
get "/operators?probe=a$N"; etag=$(hdr etag)
get "/operators?probe=b$N" -H "If-None-Match: $etag"; first=$code
sleep 1
get "/operators?probe=b$N"
check "plain read after a conditional miss ($first) has a body ($code, $size bytes)" "$([ "$code" = 200 ] && [ "$size" -gt 1000 ] && echo 1 || echo 0)"

get "/operators?probe=a$N" -H "If-None-Match: $etag"
echo "info  conditional read of a cached entry: $code, $size bytes, $(hdr cf-cache-status)"

for o in https://commute.shiorilabs.id https://example.com; do
  get "/operators?probe=a$N" -H "Origin: $o"
  check "CORS stays open for $o" "$(is "$(hdr access-control-allow-origin)" '*')"
done
exit $fail
