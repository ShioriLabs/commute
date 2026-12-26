#!/usr/bin/env bash
# Cut Jabodetabek out of a Protomaps planet build, into data/jabodetabek-<build>.pmtiles.
#
#   pnpm --filter @commute/shirase extract              # latest build, dry run
#   pnpm --filter @commute/shirase extract -- --write   # latest build, write it
#   BUILD=20261114 pnpm --filter @commute/shirase extract -- --write
#
# A refresh gets a new name, never overwrites; see src/app.ts. Old builds are deleted upstream.

source "$(dirname "${BASH_SOURCE[0]}")/tools.sh"

# Jabodetabek, and Banten to Merak. Same as the web app's bus-map.json test.
BBOX="105.9,-6.8,107.3,-5.85"
# Has every road and building. z16 would double the file.
MAXZOOM=15

write=0
# pnpm passes the `--` through.
for arg in "$@"; do
  [[ "$arg" == "--write" ]] && write=1
done

if [[ -z "${BUILD:-}" ]]; then
  BUILD="$(curl -fsSL https://build-metadata.protomaps.dev/builds.json \
    | python3 -I -c 'import json,sys; print(json.load(sys.stdin)[-1]["key"].removesuffix(".pmtiles"))')"
fi

pmtiles="$(pmtiles_bin)"
mkdir -p "$DATA_DIR"
out="$DATA_DIR/jabodetabek-$BUILD.pmtiles"
args=(extract "https://build.protomaps.com/$BUILD.pmtiles" "$out" "--bbox=$BBOX" "--maxzoom=$MAXZOOM")

if [[ $write -eq 0 ]]; then
  echo "Dry run for build $BUILD (pass --write to extract):"
  "$pmtiles" "${args[@]}" --dry-run
else
  "$pmtiles" "${args[@]}"
  "$pmtiles" show "$out" | head -30
  echo "Wrote $out"
fi
