import { getTintFromColor } from './colors'

/*
 * The map's bottom sheet behind a floating header, tinted like Transit's: the
 * same flat pastel the line cards use (getTintFromColor), not the scrim's
 * OKLCH fields. A card-like surface wants the card's colour language.
 *
 * - One line: its pastel.
 * - Several: their pastels left to right in roundel order. Pastels sit close
 *   to white, so a plain sRGB blend between them stays clean.
 *
 * A wash of the ground over the top half lightens it, so the sheet deepens toward its
 * foot. The transparent fade at its very top, where the map runs into it, is
 * the layer's mask, not part of this. Thin on dark, or that fade runs through grey. Null without colours: the sheet stays
 * plain.
 */

// Line cards sit at 0.065; the sheet under them a step deeper, so the cards
// read as lighter surfaces on it.
const SHEET_TINT = 0.16
// Extra on dark, where the same share of a colour reads as grey.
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
