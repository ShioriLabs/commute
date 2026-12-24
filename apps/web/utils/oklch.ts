/*
 * OKLCH for the map's line-tinted scrim.
 *
 * getTintFromColor (utils/colors.ts) mixes in sRGB, which is right for the flat
 * card tints it serves but greys out a gradient's middle. A gradient that
 * should glow wants a perceptual space, the same reason interlinedTrackFill
 * (transit-geometry.ts) blends `in oklch`.
 *
 * Converted here rather than with CSS relative colour syntax
 * (`oklch(from #hex …)`), which needs Safari 18. Plain `oklch()` values work
 * from Safari 15.4.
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

/** sRGB hex to OKLCH (Björn Ottosson's OKLab, then polar). Null on a bad hex. */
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
  // Achromatic colours have no meaningful hue; 0 keeps the output stable.
  const h = c < 1e-4 ? 0 : (Math.atan2(B, A) * 180 / Math.PI + 360) % 360
  return { l: L, c, h }
}

export function rotateHue(h: number, degrees: number): number {
  return ((h + degrees) % 360 + 360) % 360
}

/** CSS `oklch()` value. */
export function oklchCss({ l, c, h }: Oklch, alpha = 1): string {
  const body = `${(l * 100).toFixed(1)}% ${c.toFixed(4)} ${h.toFixed(1)}`
  return alpha >= 1 ? `oklch(${body})` : `oklch(${body} / ${alpha})`
}

/*
 * The strings below follow the theme on their own: --dark (app.css) is 0 or 1,
 * and at 0 each resolves to exactly the light recipe.
 */

// Below this a line's colour sinks into a dark page (Soekarno-Hatta's navy is about 0.28).
const DARK_STROKE_L = 0.5

/**
 * A line's colour as a stroke, icon or text on the page: itself on light, a dark one lifted on
 * dark. Not for roundels or filled chips, which carry the line's real colour.
 */
export function lineStroke(hex: string): string {
  const l = hexToOklch(hex)?.l ?? 1
  if (l >= DARK_STROKE_L) return hex
  const lift = ((DARK_STROKE_L - l) / (1 - l)) * 100
  return `color-mix(in oklab, ${hex}, white calc(var(--dark, 0) * ${lift.toFixed(1)}%))`
}

// The page's ground at an alpha. Denser on dark: the light map behind turns a thin one grey.
const ground = (percent: number) =>
  `color-mix(in srgb, var(--color-ground) calc(${percent}% + ${+((100 - percent) * 0.7).toFixed(1)}% * var(--dark, 0)), transparent)`

/*
 * The scrim behind the map's floating station header, after Apple Card's
 * Wallet gradient: the colours of what you are looking at, as soft overlapping
 * fields on a pale base, blended in a perceptual space so where they meet they
 * glow instead of greying.
 *
 * Each of the station's lines gets a field, spread across the top: Kuningan is
 * Lin Bekasi green running into Lin Cibubur blue. A one-line station would be a
 * flat wash that way, so it gets its colour and its two analogous neighbours
 * (hue ±25°), which is what gives the card its depth.
 *
 * Kept pale on purpose. Lightness stays high and chroma capped, so the header's
 * dark text reads on every line, navy and yellow alike, and the scrim reads as
 * a wash of the colours rather than blocks of them.
 *
 * No colours (unknown station, still loading) is the same shape in white, so
 * colour arriving only changes colour, never layout.
 *
 * The downward fade is not here: the layer masks it, so fields and base fade
 * together.
 */

// More fields than this turn to mud across a phone's width; a big TJ halte
// shows the first few in display order.
const MAX_FIELDS = 4

/*
 * `wash` is the faint version laid over the whole map (multiplied): barely
 * chromatic, so it shifts the map toward the station's colours, the way
 * Transit's map takes on a line's cast, instead of glowing like the header.
 */
const CHROMA = {
  header: { floor: 0.05, cap: 0.1 },
  // The desktop card's aura: a whole side of the screen, so calmer than a phone header.
  aura: { floor: 0.02, cap: 0.035 },
  wash: { floor: 0.02, cap: 0.04 }
} as const

// On dark the fields go deep rather than faint: a pastel laid thinly over a dark page is nearly grey.
// Chroma is a multiple of the pastel's. The aura's pastel is
// far calmer than the header's, and that little chroma turns a deep red brown.
const DARK_FIELD = {
  header: { l: 0.32, c: 0.8 },
  aura: { l: 0.29, c: 2.4 }
} as const

function fieldCss({ l, c, h }: Oklch, strength: keyof typeof CHROMA, alpha: 0 | 1): string {
  // The wash multiplies over the map, which is light in every theme.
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

  /*
   * Lifted to a pale lightness, but with a chroma FLOOR as well as a cap. Just
   * lightening a dark line (navy Soekarno-Hatta) leaves it near-grey, and grey
   * fields are what make the blend read as mud. A floor keeps every field a
   * colour; the cap keeps a vivid one from shouting over the header text.
   */
  const soften = (colour: Oklch, l: number): Oklch => ({
    l,
    // Pastel: high lightness, a narrow chroma band. The floor still matters;
    // without it navy fades to grey.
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

  // Spread evenly from the left edge to the right, wide enough to overlap.
  const radial = fields.map((field, index) => {
    const x = fields.length === 1 ? 50 : (index / (fields.length - 1)) * 100
    const width = Math.round(140 / fields.length) + 20
    // Opaque at the centre: stacked translucent layers composite in sRGB
    // whatever the gradient is interpolated in, and that compositing is where
    // overlapping fields went grey. Each colour is solid where it leads and
    // only mixes in its fade.
    return `radial-gradient(ellipse ${width}% 130% at ${x.toFixed(0)}% 0% in oklch, ${fieldCss(field, strength, 1)}, ${fieldCss(field, strength, 0)})`
  })

  // A plain base. Tinting it with one line put that line under every
  // other field, muddying the rest.
  return [
    ...radial,
    strength === 'wash'
      ? 'linear-gradient(to bottom, oklch(100% 0 0 / 0.97), oklch(100% 0 0 / 0.9))'
      : `linear-gradient(to bottom, ${ground(97)}, ${ground(90)})`
  ].join(', ')
}

/*
 * The station name's ink in the phone map's floating header. Never one colour
 * per line: a name striped through an interchange's lines was tried and read
 * as an RGB keyboard. Instead the lines' hues are averaged around the wheel,
 * weighted by chroma (a greyish line should not pull the average), and how
 * tightly they cluster decides what the name gets:
 *
 * - They agree (one line, or e.g. several green TJ corridors; within roughly
 *   ±37° of each other): a DEEP tone of that hue, as readable on the pastel
 *   scrim as plain slate (around L 0.4). Cikini is deep crimson.
 * - They don't (Manggarai's navy, red and teal): a tinted neutral, near-black
 *   with a faint cast of the average hue. It sits with the scrim without
 *   claiming any one line. The cast fades as the hues spread, so opposite
 *   colours, whose average means nothing, give almost plain slate.
 *
 * Yellow and orange deep tones stop at a lighter 0.5 and lean a few degrees
 * toward orange: darkened further they turn olive.
 *
 * Null means plain text (no colours yet). On dark every name is plain text: a
 * deep tone can't be read there.
 */

// Mean resultant length at or above which the hues count as one colour:
// cos(37°), i.e. two lines up to about 74° apart.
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
