import type { Point } from '../model/types'

export const add = (a: Point, b: Point, k = 1): Point => ({ x: a.x + b.x * k, y: a.y + b.y * k })
export const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y })
export const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y
export const cross = (a: Point, b: Point) => a.x * b.y - a.y * b.x
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
/** Right-hand side of a direction, with y pointing down. */
export const right = (d: Point): Point => ({ x: -d.y, y: d.x })

export function unit(a: Point): Point {
  const l = Math.hypot(a.x, a.y)
  return l === 0 ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l }
}

const ARC_STEP = 4

export interface Corner {
  points: Point[]
  middle: Point
  /** How far the rounding reaches along each side. */
  reach: number
}

/** Rounds the corner at `v` between a and b with the given radius. */
export function roundCorner(a: Point, v: Point, b: Point, radius: number): Corner {
  const d1 = unit(sub(v, a))
  const d2 = unit(sub(b, v))
  const turn = Math.atan2(cross(d1, d2), dot(d1, d2))
  const reach = radius * Math.tan(Math.abs(turn) / 2)
  if (radius <= 0 || Math.abs(turn) < 1e-6 || !Number.isFinite(reach)) return { points: [v], middle: v, reach: 0 }
  const side = Math.sign(turn)
  const start = add(v, d1, -reach)
  const centre = add(start, right(d1), side * radius)
  const steps = Math.max(4, Math.ceil(Math.abs(turn) * radius / ARC_STEP))
  const at = (t: number): Point => {
    const angle = turn * t
    const r = sub(start, centre)
    return {
      x: centre.x + r.x * Math.cos(angle) - r.y * Math.sin(angle),
      y: centre.y + r.x * Math.sin(angle) + r.y * Math.cos(angle)
    }
  }
  const points: Point[] = []
  for (let i = 0; i <= steps; i++) points.push(at(i / steps))
  return { points, middle: at(0.5), reach }
}

export function distanceToSegment(p: Point, a: Point, b: Point): { distance: number, t: number } {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2))
  return { distance: dist(p, add(a, ab, t)), t }
}
