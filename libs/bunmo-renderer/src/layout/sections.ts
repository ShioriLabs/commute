import { isClosed } from '../model/branches'
import type { Line, Point } from '../model/types'
import type { LineLayout } from './offsets'
import { add, dist, distanceToSegment, sub } from './path'

/** The points of a laid-out line, cut where it passes each node of its path: one piece per segment. */
export function cutAtNodes(line: Line, { points, stops }: LineLayout): Point[][] {
  const ends = [0]
  for (let i = 1; i < points.length; i++) ends.push(ends[i - 1] + dist(points[i - 1], points[i]))
  const total = ends[ends.length - 1]

  /** Distance along the line of the first pass by `p`, or the closest one, from `from` on. */
  const locate = (p: Point, from: number, to: number) => {
    let best = { along: from, distance: Infinity }
    for (let i = 1; i < points.length; i++) {
      if (ends[i] < from - 1e-6 || ends[i - 1] > to) continue
      const { distance, t } = distanceToSegment(p, points[i - 1], points[i])
      const along = ends[i - 1] + t * (ends[i] - ends[i - 1])
      if (along < from - 1e-6 || distance >= best.distance - 1e-6) continue
      best = { along, distance }
      if (distance < 0.5) break
    }
    return best.along
  }
  const between = (from: number, to: number): Point[] => {
    const at = (d: number): Point => {
      let i = 1
      while (i < ends.length - 1 && ends[i] < d) i++
      const length = ends[i] - ends[i - 1]
      return add(points[i - 1], sub(points[i], points[i - 1]), length ? (d - ends[i - 1]) / length : 0)
    }
    const inner = points.filter((_, i) => ends[i] > from + 1e-6 && ends[i] < to - 1e-6)
    return [at(from), ...inner, at(to)]
  }

  if (!isClosed(line)) {
    const marks = [0]
    for (let i = 1; i < stops.length - 1; i++) marks.push(locate(stops[i].at, marks[i - 1], total))
    marks.push(total)
    return marks.slice(1).map((to, i) => between(marks[i], to))
  }
  // A loop's points may start past its first node, so pieces can run over the seam.
  const start = locate(stops[0].at, 0, total)
  const marks = [start]
  for (let i = 1; i < stops.length; i++) {
    const last = marks[i - 1]
    const ahead = last < total ? locate(stops[i].at, last, total) : total
    const near = (d: number) => between(d, d)[0]
    marks.push(last < total && dist(near(ahead), stops[i].at) < 0.5 ? ahead : total + locate(stops[i].at, Math.max(0, last - total), total))
  }
  marks.push(total + start)
  return marks.slice(1).map((to, i) => {
    const from = marks[i]
    if (from >= total) return between(from - total, to - total)
    return to <= total ? between(from, to) : [...between(from, total), ...between(0, to - total).slice(1)]
  })
}

/** Evenly spaced dashes, starting and ending with a whole one where they fit. */
export function dashes(points: Point[], on: number, off: number): Point[][] {
  const lengths = points.slice(1).map((p, i) => dist(points[i], p))
  const total = lengths.reduce((s, l) => s + l, 0)
  const count = Math.max(1, Math.round((total + off) / (on + off)))
  const period = total / (count - off / (on + off))
  const scale = period / (on + off)
  const out: Point[][] = []
  for (let k = 0; k < count; k++) {
    const from = k * period
    const to = Math.min(total, from + on * scale)
    const dash: Point[] = []
    let passed = 0
    lengths.forEach((length, i) => {
      const [a, b] = [Math.max(from, passed), Math.min(to, passed + length)]
      if (b - a > 1e-6) {
        const direction = sub(points[i + 1], points[i])
        if (!dash.length) dash.push(add(points[i], direction, (a - passed) / length))
        dash.push(add(points[i], direction, (b - passed) / length))
      }
      passed += length
    })
    if (dash.length) out.push(dash)
  }
  return out
}
