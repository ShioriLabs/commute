import { LOOK_COLORS, type ThemeLook } from './theme'

type RGB = [number, number, number]

/** What the map is printed on in a dark theme, and what its black ink becomes. Null is the artwork as drawn. */
export interface MapLook { paper: RGB, ink: RGB }

const rgb = (hex: string): RGB => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB
const hex = (color: RGB) => `#${color.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`

export const MAP_LOOKS: Record<ThemeLook, MapLook | null> = {
  light: null,
  dark: { paper: rgb('#2A2C30'), ink: rgb('#ECEDEF') },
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

// The light edge on dark lines: its width in world units, its white, and how much of mapInk's lift the line keeps.
const EDGE_WORLD = 2.4
const EDGE_STRENGTH = 0.5
const LINE_LIFT = 0.25
const BAR = rgb('#1B191A')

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
 * MAP_DARK_GLSL is the same function: change both.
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

/** 1 where interchange bars and badges are big enough to stay dark, 0 where they turn light to be seen. */
export const barsStayDark = (worldPerPx: number) => 1 - smoothstep(4, 7, worldPerPx)

export const MAP_DARK_GLSL = `
uniform float u_dark;
uniform vec3 u_paper;
uniform vec3 u_ink;
bool inKeptRegion(vec2 w) {
  return ${KEPT_REGIONS.map(([x0, y0, x1, y1]) =>
    `(w.x >= ${x0}.0 && w.y >= ${y0}.0 && w.x <= ${x1}.0 && w.y <= ${y1}.0)`).join('\n    || ')};
}
const vec3 SOFT_INKS[${SOFT_INKS.length}] = vec3[](${SOFT_INKS.map(c => `vec3(${c.map(v => v.toFixed(4)).join(', ')})`).join(', ')});
vec3 mapInk(vec3 p) {
  for (int i = 0; i < ${SOFT_INKS.length}; i++) {
    vec3 k = 1.0 - SOFT_INKS[i];
    float soft = dot(1.0 - p, k) / dot(k, k);
    if (distance(1.0 - p, soft * k) < 0.04 && soft > 0.25 && soft < 1.04) return clamp(p - (1.0 - soft) * (1.0 - u_paper), 0.0, 1.0);
  }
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
float inkCover(vec3 p) {
  return clamp((1.0 - min(p.r, min(p.g, p.b))) / 0.75, 0.0, 1.0);
}
// 1 for a line too dark for the paper: navy, deep green, purple.
float dimLine(vec3 p) {
  float hi = max(p.r, max(p.g, p.b));
  float lo = min(p.r, min(p.g, p.b));
  float luminance = dot(pow(p, vec3(2.2)), vec3(0.2126, 0.7152, 0.0722));
  return smoothstep(0.15, 0.45, (hi - lo) / max(hi, 0.001)) * smoothstep(0.2, 0.3, hi)
    * (1.0 - smoothstep(0.115, 0.14, luminance)) * smoothstep(0.8, 0.98, inkCover(p));
}
/*
 * Those lines stay near their own colour and get a light edge instead of mapInk's full lift.
 * The edge needs about a device pixel, so zoomed out the lift takes over again.
 */
vec3 mapPrint(sampler2D tex, vec2 uv, vec2 uvPerWorld, vec3 p, float worldPerPx) {
  vec2 dx = dFdx(uv);
  vec2 dy = dFdy(uv);
  vec3 printed = mapInk(p);
  float dim = dimLine(p);
  float near = smoothstep(0.6, 1.4, ${EDGE_WORLD.toFixed(1)} / worldPerPx);
  if (dim * near <= 0.0) return printed;
  float paper = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982;
    vec4 s = textureGrad(tex, uv + vec2(cos(a), sin(a)) * ${EDGE_WORLD.toFixed(1)} * uvPerWorld, dx, dy);
    paper = max(paper, 1.0 - inkCover(s.rgb + 1.0 - s.a));
  }
  vec3 line = mix(p, printed, ${LINE_LIFT.toFixed(2)});
  line = mix(line, vec3(1.0), ${EDGE_STRENGTH.toFixed(2)} * smoothstep(0.3, 0.9, paper));
  return mix(printed, line, dim * near);
}
/*
 * What the kept mask says to leave alone. g: as drawn. b: interchange bar, painted solid because letters
 * printed over it bring a white halo. a: those letters. Near-black things get the light edge too.
 */
vec3 mapKept(sampler2D mask, vec2 uv, vec2 uvPerPx, vec3 printed, vec3 drawn, float worldPerPx) {
  vec4 m = textureLod(mask, uv, 0.0);
  float kept = max(m.g, m.b);
  if (kept <= 0.0) return printed;
  vec3 c = mix(mix(printed, vec3(${BAR.map(v => v.toFixed(4)).join(', ')}), m.b * (1.0 - m.a)), drawn, m.g);
  float hi = max(c.r, max(c.g, c.b));
  if (hi > 0.5 || m.a > m.g) return c;
  float inside = 1.0;
  float reach = max(1.0, ${EDGE_WORLD.toFixed(1)} / worldPerPx);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7853982;
    vec4 s = textureLod(mask, uv + vec2(cos(a), sin(a)) * reach * uvPerPx, 0.0);
    inside = min(inside, max(s.g, s.b));
  }
  float dark = 1.0 - smoothstep(0.2, 0.3, hi);
  return mix(c, vec3(1.0), ${EDGE_STRENGTH.toFixed(2)} * kept * dark * (1.0 - smoothstep(0.1, 0.7, inside)));
}
`
