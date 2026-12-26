/**
 * OKLCH, for the map's tinted scrim. sRGB turns the middle of a gradient grey. Computed here, since
 * `oklch(from …)` needs Safari 18.
 */

export interface Oklch {
  l: number // 0..1
  c: number // 0..~0.37
  h: number // degrees, 0..360
}

function srgbToLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
}

function parseHex(hex: string): [number, number, number] | null {
  let clean = hex.trim().replace(/^#/, '')
  if (clean.length === 3) clean = [...clean].map(ch => ch + ch).join('')
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null
  const value = parseInt(clean, 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** Null for a bad hex. */
export function hexToOklch(hex: string): Oklch | null {
  const rgb = parseHex(hex)
  if (!rgb) return null
  const [r, g, b] = rgb.map(v => srgbToLinear(v / 255)) as [number, number, number]

  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)

  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s

  const c = Math.hypot(A, B)
  // Greys have no hue.
  const h = c < 1e-4 ? 0 : (Math.atan2(B, A) * 180 / Math.PI + 360) % 360
  return { l: L, c, h }
}

export function rotateHue(h: number, degrees: number): number {
  return ((h + degrees) % 360 + 360) % 360
}

/** CSS `oklch()`. */
export function oklchCss({ l, c, h }: Oklch, alpha = 1): string {
  const body = `${(l * 100).toFixed(1)}% ${c.toFixed(4)} ${h.toFixed(1)}`
  return alpha >= 1 ? `oklch(${body})` : `oklch(${body} / ${alpha})`
}

// These follow the theme through --dark (0 or 1) in app.css.

/** Darker lines disappear on a dark page. */
const DARK_STROKE_L = 0.5

/** A line's colour for strokes, icons and text, lifted on dark. Never for roundels. */
export function lineStroke(hex: string): string {
  const l = hexToOklch(hex)?.l ?? 1
  if (l >= DARK_STROKE_L) return hex
  const lift = ((DARK_STROKE_L - l) / (1 - l)) * 100
  return `color-mix(in oklab, ${hex}, white calc(var(--dark, 0) * ${lift.toFixed(1)}%))`
}

/** Denser on dark, or the light map makes it grey. */
const ground = (percent: number) =>
  `color-mix(in srgb, var(--color-ground) calc(${percent}% + ${+((100 - percent) * 0.7).toFixed(1)}% * var(--dark, 0)), transparent)`

// The scrim behind the map's header: a soft field per line. One line also gets its two neighbouring
// hues. Keep it pale, so the text reads. White without colours. The layer's mask does the fade.

/** More turn to mud. */
const MAX_FIELDS = 4

/** `wash` is the faint one over the whole map. */
const CHROMA = {
  header: { floor: 0.05, cap: 0.1 },
  // For the desktop card; calmer, since it is large.
  aura: { floor: 0.02, cap: 0.035 },
  wash: { floor: 0.02, cap: 0.04 }
} as const

/** Deep rather than faint on dark, or they turn grey. */
const DARK_FIELD = {
  header: { l: 0.32, c: 0.8 },
  aura: { l: 0.29, c: 2.4 }
} as const

function fieldCss({ l, c, h }: Oklch, strength: keyof typeof CHROMA, alpha: 0 | 1): string {
  // Multiplied over the map, which is always light.
  if (strength === 'wash') return oklchCss({ l, c, h }, alpha)
  const dark = DARK_FIELD[strength]
  const lightness = `calc(${(l * 100).toFixed(1)}% - ${((l - dark.l) * 100).toFixed(1)}% * var(--dark, 0))`
  const chroma = `calc(${c.toFixed(4)} + ${(c * (dark.c - 1)).toFixed(4)} * var(--dark, 0))`
  return `oklch(${lightness} ${chroma} ${h.toFixed(1)} / ${alpha})`
}

export function lineScrim(hexes: readonly string[], strength: keyof typeof CHROMA = 'header'): string {
  const colours = [...new Set(hexes.map(hex => hex.toLowerCase()))]
    .map(hexToOklch)
    .filter((colour): colour is Oklch => colour !== null)
    .slice(0, MAX_FIELDS)

  if (colours.length === 0) {
    return `linear-gradient(to bottom, ${ground(96)}, ${ground(90)})`
  }

  /** Pale, with a least chroma, or dark lines turn grey. */
  const soften = (colour: Oklch, l: number): Oklch => ({
    l,
    // Pale, within a narrow range of chroma.
    c: Math.min(Math.max(colour.c * 0.6, CHROMA[strength].floor), CHROMA[strength].cap),
    h: colour.h
  })
  const fields: Oklch[] = colours.length === 1
    ? [
        { ...soften(colours[0]!, 0.92), h: rotateHue(colours[0]!.h, -25) },
        soften(colours[0]!, 0.93),
        { ...soften(colours[0]!, 0.94), h: rotateHue(colours[0]!.h, 25) }
      ]
    : colours.map(colour => soften(colour, 0.93))

  /** Left to right, overlapping. */
  const radial = fields.map((field, index) => {
    const x = fields.length === 1 ? 50 : (index / (fields.length - 1)) * 100
    const width = Math.round(140 / fields.length) + 20
    // Opaque in the middle, or overlaps turn grey.
    return `radial-gradient(ellipse ${width}% 130% at ${x.toFixed(0)}% 0% in oklch, ${fieldCss(field, strength, 1)}, ${fieldCss(field, strength, 0)})`
  })

  // Plain; a line's colour here muddies the rest.
  return [
    ...radial,
    strength === 'wash'
      ? 'linear-gradient(to bottom, oklch(100% 0 0 / 0.97), oklch(100% 0 0 / 0.9))'
      : `linear-gradient(to bottom, ${ground(97)}, ${ground(90)})`
  ].join(', ')
}

// The name's colour in the map's header: a deep tone when the lines' hues agree, else nearly black.
// Yellow and orange stay lighter, or they turn olive. Null and dark give plain text. Never one
// colour per line.

/** cos(37°): two lines up to about 74° apart. */
const AGREE = 0.8

const inkCss = (ink: Oklch) => `color-mix(in oklab, ${oklchCss(ink)} calc(100% - 100% * var(--dark, 0)), var(--color-slate-900))`

export function lineInk(hexes: readonly string[]): string | null {
  const colours = [...new Set(hexes.map(hex => hex.toLowerCase()))]
    .map(hexToOklch)
    .filter((colour): colour is Oklch => colour !== null)
  if (colours.length === 0) return null

  let x = 0
  let y = 0
  let weight = 0
  let chroma = 0
  for (const colour of colours) {
    const w = Math.max(colour.c, 1e-3)
    x += Math.cos(colour.h * Math.PI / 180) * w
    y += Math.sin(colour.h * Math.PI / 180) * w
    weight += w
    chroma += colour.c
  }
  const agreement = Math.hypot(x, y) / weight
  const hue = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360

  if (agreement >= AGREE) {
    const warm = hue >= 55 && hue <= 115
    return inkCss({
      l: warm ? 0.5 : 0.4,
      c: Math.min(Math.max(chroma / colours.length, 0.08), 0.16),
      h: warm ? rotateHue(hue, -12) : hue
    })
  }
  return inkCss({ l: 0.27, c: 0.012 + 0.02 * agreement, h: hue })
}
