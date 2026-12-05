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

export function lineScrim(hexes: readonly string[]): string {
  const colours = [...new Set(hexes.map(hex => hex.toLowerCase()))]
    .map(hexToOklch)
    .filter((colour): colour is Oklch => colour !== null)
    .slice(0, MAX_FIELDS)

  if (colours.length === 0) {
    return 'linear-gradient(to bottom, oklch(100% 0 0 / 0.96), oklch(100% 0 0 / 0.9))'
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
    c: Math.min(Math.max(colour.c * 0.6, 0.05), 0.1),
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
    return `radial-gradient(ellipse ${width}% 130% at ${x.toFixed(0)}% 0% in oklch, ${oklchCss(field)}, ${oklchCss(field, 0)})`
  })

  // A plain white base. Tinting it with one line put that line under every
  // other field, muddying the rest.
  return [
    ...radial,
    'linear-gradient(to bottom, oklch(100% 0 0 / 0.97), oklch(100% 0 0 / 0.9))'
  ].join(', ')
}
