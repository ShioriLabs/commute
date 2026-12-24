import type { ThemeLook } from './theme'

type RGB = [number, number, number]

/** What the map is printed on in a dark theme, and what its black ink becomes. Null is the artwork as drawn. */
export interface MapLook { paper: RGB, ink: RGB }

const rgb = (hex: string): RGB => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB
const hex = (color: RGB) => `#${color.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`

export const MAP_LOOKS: Record<ThemeLook, MapLook | null> = {
  light: null,
  dark: { paper: rgb('#2A2C30'), ink: rgb('#ECEDEF') },
  black: { paper: rgb('#000000'), ink: rgb('#E8EAED') }
}

// Line colours soft enough to read as part paper, as the artwork draws them: lin C, koridor 9, koridor 12.
const SOFT_INKS = ['#50C3F1', '#4DA599', '#6CC774'].map(rgb)

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/*
 * Each pixel is ink over white paper; print the same ink on dark paper. That keeps hues and
 * antialiased edges, which inverting doesn't. Only inks too dark to see get lifted.
 * lib/map-dark-svg.ts runs the whole artwork through it.
 */
export function mapInk(p: RGB, look: MapLook | null): RGB {
  if (!look) return p
  for (const ink of SOFT_INKS) {
    const k = ink.map(v => 1 - v)
    const cover = p.reduce((sum, v, i) => sum + (1 - v) * k[i], 0) / k.reduce((sum, v) => sum + v * v, 0)
    const off = Math.hypot(...p.map((v, i) => 1 - v - cover * k[i]))
    if (off < 0.04 && cover > 0.25 && cover < 1.04) return p.map((v, i) => clamp(v - (1 - cover) * (1 - look.paper[i]))) as RGB
  }
  const cover = clamp((1 - Math.min(...p)) / 0.75)
  const c = p.map(v => cover > 0.001 ? clamp((v - (1 - cover)) / cover) : 0)
  const hi = Math.max(...c)
  const lo = Math.min(...c)
  const boost = Math.max(hi, 0.62) / Math.max(hi, 0.001)
  const luma = (c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722) * boost
  const lift = Math.max(0, 0.4 - luma) * (1 - smoothstep(0.6, 0.85, hi))
  const hue = smoothstep(0.15, 0.45, (hi - lo) / Math.max(hi, 0.001)) * smoothstep(0.2, 0.3, hi)
  return c.map((v, i) => {
    const grey = v + look.ink[i] * (1 - hi)
    const printed = grey + (v * boost + lift - grey) * hue
    return clamp(printed * cover + look.paper[i] * (1 - cover))
  }) as RGB
}

export const mapInkHex = (color: string, look: MapLook | null) => look ? hex(mapInk(rgb(color), look)) : color

export const mapPaperHex = (look: ThemeLook) => MAP_LOOKS[look] ? hex(MAP_LOOKS[look].paper) : '#ffffff'
