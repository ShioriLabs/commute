import data from '../data/map-roundels.json'
import type { CutShape } from './map-renderer'

// What a dark map leaves as drawn. Built by scripts/build-map-roundels.ts.

const circle = (x: number, y: number, r: number): CutShape => ({ ax: x, ay: y, bx: x, by: y, r, cr: r })

/** A box with corners of radius cr. */
function box([x, y, w, h]: number[], cr: number): CutShape {
  const r = Math.min(w, h) / 2
  const [dx, dy] = [w / 2 - r, h / 2 - r]
  return { ax: x - dx, ay: y - dy, bx: x + dx, by: y + dy, r, cr }
}

/** Rail roundels, line letters and route pills. */
export const ROUNDEL_SHAPES: CutShape[] = [
  ...data.roundels.map(([x, y, r]) => circle(x, y, r)),
  ...data.pills.map(pill => box(pill, pill[3] / 2))
]

/** A bar as capsules, with a square piece at each end: the stroke has no caps. */
function bar([width, ...flat]: number[]): CutShape[] {
  const r = width / 2
  let points = Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], flat[i * 2 + 1]])
  const ends: CutShape[] = []
  for (let end = 0; end < 2; end++) {
    // Pull this end in by r, walking over short pieces of a curve.
    let left = r
    while (points.length > 2 && Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1]) <= left) {
      left -= Math.hypot(points[1][0] - points[0][0], points[1][1] - points[0][1])
      points = points.slice(1)
    }
    const [[ax, ay], [bx, by]] = points
    const length = Math.hypot(bx - ax, by - ay) || 1
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length]
    const [x, y] = [ax + ux * left, ay + uy * left]
    points = [[x, y], ...points.slice(1)]
    ends.push({ ax: x, ay: y, bx: x + ux * 0.1, by: y + uy * 0.1, r, cr: 0 })
    points.reverse()
  }
  return [...points.slice(1).map(([x, y], i) => ({ ax: points[i][0], ay: points[i][1], bx: x, by: y, r, cr: r })), ...ends]
}

function triangle([x, y, corner, side, angle]: number[]): CutShape[] {
  const r = 2 * side - corner
  const tips = [0, 120, 240].map(turn => (angle + turn) * Math.PI / 180)
    .map(a => [x + Math.cos(a) * (corner - r), y + Math.sin(a) * (corner - r)])
  return [circle(x, y, side), ...tips.map(([ax, ay], i) => ({ ax, ay, bx: tips[(i + 1) % 3][0], by: tips[(i + 1) % 3][1], r, cr: r }))]
}

const BAR_SHAPES = data.bars.flatMap(bar)
const BADGE_SHAPES = data.badges.map(badge => box(badge, 7))

/** Near-black interchange bars. */
export const BAR_MASK = BAR_SHAPES
/** Letters over a bar, which stay light like the rest of their label. */
export const BAR_LABEL_MASK: CutShape[] = data.labels.map(([x, y, w, h]) => box([x, y, w + 1, h + 1], 0))
/** The dots and triangles on a bar, and the navy badges. */
export const BAR_MARKER_MASK: CutShape[] = [
  ...data.dots.map(([x, y, r]) => circle(x, y, r)),
  ...data.triangles.flatMap(triangle),
  ...BADGE_SHAPES
]

const clearOfLabels = (s: CutShape) => !data.labels.some(([x, y, w, h]) =>
  Math.abs((s.ax + s.bx) / 2 - x) < Math.abs(s.ax - s.bx) / 2 + s.r + w / 2 && Math.abs((s.ay + s.by) / 2 - y) < Math.abs(s.ay - s.by) / 2 + s.r + h / 2)

/** All of it as a CSS clip over the map as <img>, in world units. */
export const ROUNDEL_CLIP = `path('${[...ROUNDEL_SHAPES, ...BAR_MARKER_MASK, ...BAR_SHAPES.filter(clearOfLabels)].map(({ ax, ay, bx, by, r, cr }) => {
  const length = Math.hypot(bx - ax, by - ay)
  const [ux, uy] = length > 0 ? [(bx - ax) / length, (by - ay) / length] : [1, 0]
  const at = (along: number, across: number) => {
    const [ox, oy] = along > 0 ? [bx, by] : [ax, ay]
    return `${(ox + ux * along - uy * across).toFixed(1)} ${(oy + uy * along + ux * across).toFixed(1)}`
  }
  const i = r - cr
  const arc = `A${cr} ${cr} 0 0 1 `
  return `M${at(-i, -r)}L${at(i || 0.001, -r)}${arc}${at(r, -i)}L${at(r, i)}${arc}${at(i || 0.001, r)}L${at(-i, r)}${arc}${at(-r, i)}L${at(-r, -i)}${arc}${at(-i, -r)}Z`
}).join('')}')`
