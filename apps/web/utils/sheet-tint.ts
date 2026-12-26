import { getTintFromColor } from './colors'

// The map's bottom sheet in its lines' pastels, left to right, fading towards the top. Null without colours.

/** Deeper than the cards' 0.065, so they stand out. */
const SHEET_TINT = 0.16
/** On dark the same share looks grey. */
const DARK_EXTRA = 0.1

export function sheetBackground(hexes: readonly string[]): string | null {
  const tints = [...new Set(hexes.map(hex => hex.toLowerCase()))]
    .filter(hex => /^#[0-9a-f]{6}$/.test(hex))
    .slice(0, 4)
    .map(hex => getTintFromColor(hex, SHEET_TINT, DARK_EXTRA))
  if (tints.length === 0) return null
  const across = tints.length === 1 ? `${tints[0]}, ${tints[0]}` : tints.join(', ')
  return `linear-gradient(to bottom, color-mix(in srgb, var(--color-ground) calc(60% - 45% * var(--dark, 0)), transparent), transparent 60%), linear-gradient(to right, ${across})`
}
