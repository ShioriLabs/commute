import { LOOK_COLORS, type ThemeLook } from './theme'

type RGB = [number, number, number]

/** What the map is printed on in a dark theme, and what its black ink becomes. Null is the artwork as drawn. */
export interface MapLook { paper: RGB, ink: RGB }

const rgb = (hex: string): RGB => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB
const hex = (color: RGB) => `#${color.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`

export const MAP_LOOKS: Record<ThemeLook, MapLook | null> = {
  light: null,
  dark: { paper: rgb(LOOK_COLORS.dark.canvas), ink: rgb('#E8EEF5') },
  black: { paper: rgb(LOOK_COLORS.black.canvas), ink: rgb('#E8EAED') }
}

// Poster furniture that is already dark, world units [x0, y0, x1, y1]: title bar, legend headers, footer, QR (inverted, it may not scan).
const KEPT_REGIONS = [
  [0, 0, 9514, 627],
  [8630, 3127, 9514, 3443],
  [8630, 4799, 9514, 5019],
  [8630, 6308, 9514, 6727],
  [8070, 5785, 8520, 6320]
]

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/*
 * Each pixel is ink over white paper; print the same ink on dark paper. That keeps hues and
 * antialiased edges, which inverting doesn't. Only inks too dark to see get lifted.
 * MAP_DARK_GLSL is the same function: change both.
 */
export function mapInk(p: RGB, look: MapLook | null): RGB {
  if (!look) return p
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

export const MAP_DARK_GLSL = `
uniform float u_dark;
uniform vec3 u_paper;
uniform vec3 u_ink;
bool inKeptRegion(vec2 w) {
  return ${KEPT_REGIONS.map(([x0, y0, x1, y1]) =>
    `(w.x >= ${x0}.0 && w.y >= ${y0}.0 && w.x <= ${x1}.0 && w.y <= ${y1}.0)`).join('\n    || ')};
}
vec3 mapInk(vec3 p) {
  float cover = clamp((1.0 - min(p.r, min(p.g, p.b))) / 0.75, 0.0, 1.0);
  vec3 c = cover > 0.001 ? clamp((p - (1.0 - cover)) / cover, 0.0, 1.0) : vec3(0.0);
  float hi = max(c.r, max(c.g, c.b));
  float lo = min(c.r, min(c.g, c.b));
  float boost = max(hi, 0.62) / max(hi, 0.001);
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722)) * boost;
  float lift = max(0.0, 0.4 - luma) * (1.0 - smoothstep(0.6, 0.85, hi));
  float hue = smoothstep(0.15, 0.45, (hi - lo) / max(hi, 0.001)) * smoothstep(0.2, 0.3, hi);
  vec3 printed = mix(c + u_ink * (1.0 - hi), c * boost + lift, hue);
  return clamp(printed * cover + u_paper * (1.0 - cover), 0.0, 1.0);
}
`
