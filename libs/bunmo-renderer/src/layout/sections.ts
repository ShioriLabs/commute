import { isClosed } from '../model/branches'
import type { Line, Point } from '../model/types'
import type { LineLayout } from './offsets'
import { add, dist, distanceToSegment, sub } from './path'

const FINE_STEP = 4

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

/** What's left of a track without the part around `at` that is closer than `gap` to another one. */
export function awayFrom(points: Point[], at: Point, other: Point[], gap: number): Point[][] {
  const between = (p: Point, track: Point[]) => Math.min(...track.slice(1).map((q, i) => distanceToSegment(p, track[i], q).distance))
  if (between(at, points) > 1) return [points]
  const fine = points.flatMap((p, i) => {
    if (!i) return [p]
    const from = points[i - 1]
    const steps = Math.max(1, Math.ceil(dist(from, p) / FINE_STEP))
    return Array.from({ length: steps }, (_, k) => add(from, sub(p, from), (k + 1) / steps))
  })
  const near = (i: number) => between(fine[i], other) < gap
  const middle = fine.reduce((best, p, i) => dist(p, at) < dist(fine[best], at) ? i : best, 0)
  let [from, to] = [middle, middle]
  while (from >= 0 && near(from)) from--
  while (to < fine.length && near(to)) to++
  return [fine.slice(0, from + 1), fine.slice(to)].filter(piece => piece.length > 1)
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
