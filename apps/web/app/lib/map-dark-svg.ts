import roundelData from '../data/map-roundels.json'
import { mapInk, type MapLook } from './map-dark'

type RGB = [number, number, number]
type Matrix = [number, number, number, number, number, number]
type Box = [x0: number, y0: number, x1: number, y1: number]

// Poster furniture that is already dark, world units: title bar, legend headers, footer, QR (recoloured, it may not scan).
const KEPT_REGIONS: Box[] = [
  [0, 0, 9514, 627],
  [8627, 625, 9514, 650],
  [8627, 3124, 9514, 3445],
  [8627, 4795, 9514, 5021],
  [8627, 6304, 9514, 6728],
  [8072, 5780, 8520, 6322]
]

const EDGE = 1.4
const BAR_WIDTH = [20, 35]
const LINE_WIDTH = 8

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]
const multiply = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]
]
const apply = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))

const attr = (attrs: string, name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1]
const numbers = (text: string) => (text.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/g) ?? []).map(Number)

function parseMatrix(attrs: string): Matrix | null {
  const values = numbers(attr(attrs, 'transform')?.replace(/^matrix/, '') ?? '')
  return values.length === 6 ? values as Matrix : null
}

function parseColor(value: string | undefined): RGB | null {
  const m = value && /^rgb\(([\d.]+)%, ([\d.]+)%, ([\d.]+)%\)$/.exec(value)
  return m ? [+m[1] / 100, +m[2] / 100, +m[3] / 100] : null
}
const css = (c: RGB) => `rgb(${c.map(v => `${+(v * 100).toFixed(2)}%`).join(', ')})`
const mix = (a: RGB, b: RGB, t: number) => a.map((v, i) => v + (b[i] - v) * t) as RGB

/** The control points' box: near enough for what sits inside what. */
function pathBox(d: string, m: Matrix): Box {
  const v = numbers(d)
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i + 1 < v.length; i += 2) {
    const [x, y] = apply(m, v[i], v[i + 1])
    if (x < box[0]) box[0] = x
    if (y < box[1]) box[1] = y
    if (x > box[2]) box[2] = x
    if (y > box[3]) box[3] = y
  }
  return box
}

const within = (b: Box, [x0, y0, x1, y1]: Box, slack: number) =>
  b[0] >= x0 - slack && b[1] >= y0 - slack && b[2] <= x1 + slack && b[3] <= y1 + slack
const withinCircle = (b: Box, x: number, y: number, r: number) =>
  Math.hypot((b[0] + b[2]) / 2 - x, (b[1] + b[3]) / 2 - y) + Math.max(b[2] - b[0], b[3] - b[1]) / 2 <= r + 1.5

const ROUNDELS = roundelData.roundels
const boxOf = ([x, y, w, h]: number[]): Box => [x - w / 2, y - h / 2, x + w / 2, y + h / 2]
const PILLS = roundelData.pills.map(boxOf)
const BADGES = roundelData.badges.map(boxOf)
const DOTS = roundelData.dots
const TRIANGLES = roundelData.triangles

/** Navy, deep green, purple: lines that sink into dark paper. */
function isDim(c: RGB) {
  const hi = Math.max(...c)
  const luminance = c.reduce((sum, v, i) => sum + v ** 2.2 * [0.2126, 0.7152, 0.0722][i], 0)
  return hi > 0.2 && (hi - Math.min(...c)) / hi > 0.3 && luminance < 0.125
}
const isBlack = (c: RGB) => Math.max(...c) < 0.13

/**
 * An FDTJ tile (as pdf2svg writes it) reprinted for a dark look. Text in, text out, so the build
 * and the browser's own rasterizing share it.
 *
 * Every ink goes through mapInk, except what stays as drawn: roundels, route pills, badges,
 * interchange bars with their markers. Dark lines keep most of their colour and get a light edge.
 * `far` is for the half-size tiles, where that edge is too thin to see: there the lines go lighter.
 */
export function darkenSvg(svg: string, look: MapLook, far = false): string {
  const cache = new Map<string, string>()
  const ink = (value: string, color: RGB) => {
    let out = cache.get(value)
    if (!out) cache.set(value, out = css(mapInk(color, look)))
    return out
  }

  const out: string[] = []
  const stack: { matrix: Matrix, inDefs: boolean, untouched: boolean }[] = [{ matrix: IDENTITY, inDefs: false, untouched: false }]
  // Paths of one line drawn back to back share an edge underneath them all, or it would cross their joints.
  let run = null as { key: string, at: number, open: boolean } | null
  const faced = new Set<number>()
  const bars: { box: Box, at: number }[] = []
  let last = 0

  for (const m of svg.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>/g)) {
    const [whole, closing, tag, attrs, selfClosing] = m
    out.push(svg.slice(last, m.index))
    last = m.index + whole.length
    if (closing) {
      stack.pop()
      out.push(whole)
      continue
    }
    const parent = stack[stack.length - 1]
    const own = parseMatrix(attrs)
    const matrix = own ? multiply(parent.matrix, own) : parent.matrix
    const state = {
      matrix,
      inDefs: parent.inDefs || tag === 'defs',
      untouched: parent.untouched || tag === 'mask' || tag === 'clipPath'
    }
    if (!selfClosing) stack.push(state)

    const fill = parseColor(attr(attrs, 'fill'))
    const stroke = parseColor(attr(attrs, 'stroke'))
    if (state.untouched || (!fill && !stroke)) {
      out.push(whole)
      continue
    }

    let kept = false
    let marker = false
    let furniture = false
    // Shapes in <defs> are placed by whoever uses them, so where they are says nothing.
    if (!state.inDefs) {
      let box: Box | null = null
      if (tag === 'path') box = pathBox(attr(attrs, 'd') ?? '', matrix)
      else if (tag === 'g') {
        // A run of text: its glyphs carry the position.
        const use = /^\s*<use[^>]*?\sx="([^"]+)"\s+y="([^"]+)"/.exec(svg.slice(last, last + 400))
        if (use) {
          const [x, y] = apply(matrix, +use[1], +use[2])
          box = [x, y, x, y]
        }
      }
      if (box) {
        const b = box
        const roundel = ROUNDELS.findIndex(([x, y, r]) => withinCircle(b, x, y, r))
        if (roundel >= 0 && !faced.has(roundel) && tag === 'path' && stack.length === 2) {
          faced.add(roundel)
          // Some letters are a bare ring whose face is the paper.
          const [x, y, r] = ROUNDELS[roundel]
          out.push(`<circle cx="${x}" cy="${y}" r="${r - 2}" fill="#fff"/>`)
        }
        marker = DOTS.some(([x, y, r]) => withinCircle(b, x, y, r))
          || TRIANGLES.some(([x, y, corner]) => withinCircle(b, x, y, corner + 1))
        furniture = KEPT_REGIONS.some(region => within(b, region, 3))
        kept = marker || furniture || roundel >= 0
          || PILLS.some(pill => within(b, pill, 1.5))
          || BADGES.some(badge => within(b, badge, 1.5))
      }
    }

    const width = stroke ? parseFloat(attr(attrs, 'stroke-width') ?? '1') * scaleOf(matrix) : 0
    const isBar = !!stroke && !state.inDefs && isBlack(stroke) && width > BAR_WIDTH[0] && width < BAR_WIDTH[1]
    const isLine = !!stroke && !state.inDefs && !kept && !far && width > LINE_WIDTH && isDim(stroke)
    const isBadge = !!fill && kept && !furniture && !marker && Math.max(...fill) < 0.2 && tag === 'path' && BADGES.some(b => withinSameBox(pathBox(attr(attrs, 'd')!, matrix), b))
    const isRing = !!fill && marker && isBlack(fill) && tag === 'path'

    let next = attrs
    const paint = (name: string, value: string) => {
      next = next.replace(new RegExp(`(^|\\s)${name}="[^"]*"`), `$1${name}="${value}"`)
    }
    if (isBar || isLine || isBadge || isRing) {
      const color = (isBar || isLine ? stroke : fill)!
      const base = isLine ? mix(color, mapInk(color, look), 0.25) : color
      const key = `${isLine ? css(color) : 'bar'}|${stack.length}`
      const edge = css(mix(base, [1, 1, 1], 0.5))
      const scale = scaleOf(matrix) || 1
      const clone = isBar || isLine
        ? attrs.replace(/(^|\s)(fill|stroke|stroke-width)="[^"]*"/g, '') + ` fill="none" stroke="${edge}" stroke-width="${(width + 2 * EDGE) / scale}"`
        : attrs.replace(/(^|\s)(fill|stroke|stroke-width|stroke-opacity|stroke-linejoin)="[^"]*"/g, '') + ` fill="${edge}" stroke="${edge}" stroke-linejoin="round" stroke-width="${2 * EDGE / scale}"`
      const under = `<${tag}${clone}/>`
      const box = pathBox(attr(attrs, 'd') ?? '', matrix)
      // A marker's edge goes under the bar it sits on.
      const bar = isRing ? [...bars].reverse().find(b => stack.length === 2 && within([(box[0] + box[2]) / 2, (box[1] + box[3]) / 2, (box[0] + box[2]) / 2, (box[1] + box[3]) / 2], b.box, BAR_WIDTH[0])) : undefined
      if (bar) out[bar.at] = under + out[bar.at]
      else if (run?.key === key && run.open) out[run.at] += under
      else {
        run = { key, at: out.length, open: true }
        out.push(under)
      }
      if (isBar && stack.length === 2) bars.push({ box, at: run!.at })
      if (isLine) paint('stroke', css(base))
    } else {
      // A marker's white face doesn't end a bar's run.
      if (run && !marker) run.open = false
      if (!kept) {
        if (fill) paint('fill', ink(attr(attrs, 'fill')!, fill))
        if (stroke) paint('stroke', ink(attr(attrs, 'stroke')!, stroke))
      }
    }
    out.push(`<${tag}${next}${selfClosing}>`)
  }
  out.push(svg.slice(last))
  return out.join('')
}

const withinSameBox = (a: Box, b: Box) => a.every((v, i) => Math.abs(v - b[i]) < 2)
