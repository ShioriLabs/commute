#!/usr/bin/env bash
# Build MapLibre glyphs for PT Sans and PT Sans Narrow, into data/fonts/<Font Name>/.
#
#   pnpm --filter @commute/shirase build:glyphs
#
# The map style must use the stack names below exactly. Empty ranges are kept, or they are 404s.
# Latin and Cyrillic only, so label with name:id or name:latin. SIL OFL 1.1; the licence is in
# data/fonts-src.

source "$(dirname "${BASH_SOURCE[0]}")/tools.sh"

# Pinned, so a re-run gives the same glyphs.
FONTS_REF="29b4ec6df2522a8aee279414b78a07910b065874"
BASE="https://raw.githubusercontent.com/google/fonts/$FONTS_REF/ofl"
# google/fonts path to stack name.
declare -A FONTS=(
  ["ptsans/PT_Sans-Web-Regular.ttf"]="PT Sans Regular"
  ["ptsans/PT_Sans-Web-Bold.ttf"]="PT Sans Bold"
  ["ptsans/PT_Sans-Web-Italic.ttf"]="PT Sans Italic"
  ["ptsansnarrow/PT_Sans-Narrow-Web-Regular.ttf"]="PT Sans Narrow Regular"
  ["ptsansnarrow/PT_Sans-Narrow-Web-Bold.ttf"]="PT Sans Narrow Bold"
)

src="$DATA_DIR/fonts-src"
out="$DATA_DIR/fonts"
rm -rf "$src" "$out"
mkdir -p "$src" "$out"

for file in "${!FONTS[@]}"; do
  curl -fsSL -o "$src/$(basename "$file")" "$BASE/$file"
done
curl -fsSL -o "$src/OFL.txt" "$BASE/ptsans/OFL.txt"

"$(glyphs_bin)" "$src" "$out"

for file in "${!FONTS[@]}"; do
  built="$out/$(basename "$file" .ttf)"
  if [[ ! -d "$built" ]]; then
    echo "Expected $built from build_pbf_glyphs; its naming changed?" >&2
    exit 1
  fi
  mv "$built" "$out/${FONTS[$file]}"
done

echo "Font stacks written to $out:"
ls -1 "$out"
