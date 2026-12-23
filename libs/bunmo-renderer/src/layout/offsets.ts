import { segmentKey, type LineType, type MapDoc, type Point } from '../model/types'
import { isClosed, joins } from '../model/branches'
import type { Corridors } from './corridors'
import { add, cross, dist, distanceToSegment, dot, right, roundCorner, sub, unit } from './path'
import { unfold, type Vertex } from './unfold'

export interface LineLayout {
  id: string
  points: Point[]
  /** Where the line passes each node, and which way it is heading there. */
  stops: { node: string, at: Point, direction: Point }[]
}

const RADIUS: Record<LineType, number> = { rail: 110, local: 110, highspeed: 110, brt: 55, bus: 55 }
const EASE_RADIUS = 45
const SMALLEST_RADIUS = 14
const MOST_SLIDE = 150
/** Lines that move sideways through a corner by amounts further apart than this don't curve as one. */
const SQUEEZE = 60
// Tangent of half a 45 degree turn: keeps neighbours evenly spaced through an ease.
const TAN_EASE = Math.tan(Math.PI / 8)

export function layoutLines(doc: MapDoc, corridors: Corridors): LineLayout[] {
  const drafts = doc.lines.map((line) => {
    const { path } = line
    const loop = isClosed(line)
    const at = (i: number) => doc.nodes[path[i]]
    const segments = path.slice(1).map((to, i) => {
      const from = path[i]
      const { corridor, index, forward } = corridors.bySegment.get(segmentKey(from, to))!
      const along = forward === (from < to)
      return {
        key: segmentKey(from, to),
        direction: unit(sub(at(i + 1), at(i))),
        length: dist(at(i), at(i + 1)),
        offset: corridor.offsets[index][line.id] * (along ? 1 : -1),
        lanes: Object.entries(corridor.offsets[index]).map(([id, o]) => ({ id, offset: o * (along ? 1 : -1) })),
        width: corridor.order.length
      }
    })
    const vertices: Vertex[] = []
    const stops: LineLayout['stops'] = []

    const joinAt = (node: number, before: typeof segments[number], after: typeof segments[number]) => {
      const p = at(node)
      const { direction: d1, offset: o1 } = before
      const { direction: d2, offset: o2 } = after
      const turn = cross(d1, d2)
      const stop = stops.length
      if (Math.abs(turn) < 1e-9 && dot(d1, d2) > 0) {
        const moved = o2 - o1
        // The marker belongs with the wider side; the ease happens beyond it.
        const onBefore = before.width >= after.width
        stops.push({ node: path[node], at: add(p, right(d1), onBefore ? o1 : o2), direction: d1 })
        if (Math.abs(moved) < 1e-6) return
        const side = Math.sign(moved)
        const reach = Math.max(...[...before.lanes, ...after.lanes].map(l => Math.abs(l.offset))) * TAN_EASE
        const wanted = 26 + reach
        const room = (onBefore ? after : before).length - Math.abs(moved)
        const clear = Math.max(0, Math.min(wanted, room / 2))
        const start = onBefore ? clear : -clear - Math.abs(moved)
        // Both ends shift by the starting offset, so lines easing together stay parallel.
        const shift = -side * o1 * TAN_EASE
        const corner = (offset: number, along: number, turned: number, out: Point): Vertex => ({
          at: add(add(p, right(d1), offset), d1, along + shift),
          out,
          corner: {
            key: `${path[node]}~${before.key}~${after.key}~${turned > 0 ? 'r' : 'l'}`,
            inner: o1 * turned,
            minimum: EASE_RADIUS
          }
        })
        vertices.push(corner(o1, start, side, unit(add(d1, right(d1), side))), corner(o2, start + Math.abs(moved), -side, d2))
        return
      }
      if (Math.abs(turn) < 1e-9) {
        // Doubling back on itself.
        const a = add(p, right(d1), o1)
        const b = add(p, right(d2), o2)
        stops.push({ node: path[node], at: a, direction: d1 })
        vertices.push({ at: a, out: dist(a, b) > 1e-6 ? unit(sub(b, a)) : d2 })
        if (dist(a, b) > 1e-6) vertices.push({ at: b, out: d2 })
        return
      }
      const [n1, n2] = [right(d1), right(d2)]
      const det = cross(n1, n2)
      const v = { x: (o1 * n2.y - o2 * n1.y) / det, y: (n1.x * o2 - n2.x * o1) / det }
      const side = Math.sign(turn)
      // Only the lines that turn together have to fit inside each other, wherever in the bundle they are.
      const both = before.lanes.flatMap((l) => {
        const beyond = after.lanes.find(o => o.id === l.id)
        return beyond ? [{ inner: Math.min(l.offset * side, beyond.offset * side), shift: beyond.offset - l.offset }] : []
      }).sort((a, b) => a.shift - b.shift)
      let set = both.findIndex(l => l.shift > o2 - o1 - 1e-6)
      while (set > 0 && both[set].shift - both[set - 1].shift < SQUEEZE) set--
      const beyond = both.findIndex((l, i) => i > set && l.shift - both[i - 1].shift >= SQUEEZE)
      const turning = both.slice(set, beyond < 0 ? undefined : beyond).map(l => l.inner)
      const [outermost, innermost] = [Math.min(...turning), Math.max(...turning)]
      const middle = Math.max(outermost, Math.min(innermost, 0))
      stops.push({ node: path[node], at: add(p, v), direction: unit(add(d1, d2)) })
      vertices.push({
        at: add(p, v),
        out: d2,
        stop,
        corner: {
          key: [path[node], ...[before.key, after.key].sort(), set].join('~'),
          inner: Math.min(o1 * side, o2 * side),
          minimum: middle + Math.max(RADIUS[line.type], SMALLEST_RADIUS + innermost - middle)
        }
      })
    }

    const first = segments[0]
    const last = segments[segments.length - 1]
    if (loop) {
      joinAt(0, last, first)
      // A loop needs a vertex to start from even when its first node is straight.
      if (vertices.length === 0) vertices.push({ at: stops[0].at, out: first.direction })
    } else {
      const p = add(at(0), right(first.direction), first.offset)
      stops.push({ node: path[0], at: p, direction: first.direction })
      vertices.push({ at: p, out: first.direction })
    }
    for (let i = 1; i < path.length - 1; i++) joinAt(i, segments[i - 1], segments[i])
    if (!loop) {
      const p = add(at(path.length - 1), right(last.direction), last.offset)
      stops.push({ node: path[path.length - 1], at: p, direction: last.direction })
      vertices.push({ at: p, out: last.direction })
    }
    unfold(vertices, RADIUS[line.type])
    return { id: line.id, loop, vertices, stops }
  })

  // One base radius per shared corner: the largest wish, cut to what fits for every line in it.
  const radii = new Map<string, { wish: number, fit: number }>()
  const neighbours = (d: typeof drafts[number], i: number) => {
    const n = d.vertices.length
    const prev = i > 0 ? d.vertices[i - 1] : d.loop ? d.vertices[n - 1] : null
    const next = i < n - 1 ? d.vertices[i + 1] : d.loop ? d.vertices[0] : null
    return prev && next && n > 2 ? { prev, next } : null
  }
  for (const d of drafts) {
    d.vertices.forEach((v, i) => {
      const near = neighbours(d, i)
      if (!v.corner || !near) return
      const d1 = unit(sub(v.at, near.prev.at))
      const d2 = unit(sub(near.next.at, v.at))
      const tan = Math.tan(Math.abs(Math.atan2(cross(d1, d2), dot(d1, d2))) / 2)
      const share = (other: Vertex) => dist(v.at, other.at) * (other.corner ? 0.5 : 1)
      const fit = tan < 1e-6 ? Infinity : Math.min(share(near.prev), share(near.next)) / tan + v.corner.inner
      const group = radii.get(v.corner.key)
      if (!group) radii.set(v.corner.key, { wish: v.corner.minimum, fit })
      else {
        group.wish = Math.max(group.wish, v.corner.minimum)
        group.fit = Math.min(group.fit, fit)
      }
    })
  }

  const layouts = drafts.map((d) => {
    const points: Point[] = []
    d.vertices.forEach((v, i) => {
      const near = neighbours(d, i)
      if (!v.corner || !near) {
        points.push(v.at)
        return
      }
      const group = radii.get(v.corner.key)!
      const rounded = roundCorner(near.prev.at, v.at, near.next.at, Math.max(0, Math.min(group.wish, group.fit) - v.corner.inner))
      points.push(...rounded.points)
      if (v.stop !== undefined) d.stops[v.stop].at = rounded.middle
    })
    if (d.loop) points.push(points[0])
    // A bend can reach past the next stop, which then has to find its line again.
    for (const stop of d.stops) {
      if (nearest(points, stop.at).distance < 1) continue
      const { at, direction } = level(points, stop.at, stop.direction) ?? nearest(points, doc.nodes[stop.node])
      Object.assign(stop, { at, direction })
    }
    return { id: d.id, points, stops: d.stops }
  })
  attachBranches(doc, layouts)
  return layouts
}

function nearest(points: Point[], p: Point) {
  let best = { at: points[0], direction: { x: 1, y: 0 }, distance: Infinity }
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const { distance, t } = distanceToSegment(p, a, b)
    if (distance < best.distance) best = { at: add(a, sub(b, a), t), direction: unit(sub(b, a)), distance }
  }
  return best
}

/** Where the line passes straight beside `p`, so stops shared by several lines stay in one row. */
function level(points: Point[], p: Point, along: Point) {
  let best: { at: Point, direction: Point, distance: number } | null = null
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    const [before, after] = [dot(sub(a, p), along), dot(sub(b, p), along)]
    if (before > 0 || after <= 0) continue
    const at = add(a, sub(b, a), before / (before - after))
    const distance = dist(at, p)
    if (distance < (best?.distance ?? MOST_SLIDE)) best = { at, direction: unit(sub(b, a)), distance }
  }
  return best
}

/** Joins each branch to where its line is really drawn, which beside other lines isn't on the grid. */
function attachBranches(doc: MapDoc, layouts: LineLayout[]) {
  const byId = new Map(layouts.map(l => [l.id, l]))
  for (const line of doc.lines) {
    for (const end of [0, line.path.length - 1]) {
      const node = line.path[end]
      const host = joins(doc, line, node)
      if (!host) continue
      const own = byId.get(line.id)!
      const points = end ? own.points.toReversed() : own.points
      const met = meet(points[0], points[1], byId.get(host.id)!.points)
      if (!met) continue
      const { at, along } = met
      const away = sub(points[1], at)
      const heading = unit(away)
      // Without a dot to hide it, the split needs a curve.
      const forward = dot(heading, along) < 0 ? { x: -along.x, y: -along.y } : along
      const start = [at]
      if (!doc.nodes[node].station && dot(heading, forward) > 0.1 && Math.abs(cross(heading, forward)) > 1e-6) {
        const tan = Math.tan(Math.acos(Math.min(1, dot(heading, forward))) / 2)
        const radius = Math.min(RADIUS[line.type], Math.hypot(away.x, away.y) / 2 / tan)
        start.splice(0, 1, ...roundCorner(add(at, forward, -radius), at, points[1], radius).points)
      }
      const joined = [...start, ...points.slice(1)]
      own.points = end ? joined.reverse() : joined
      own.stops[end].at = at
    }
  }
}

/** Where the line through `a` and `b` crosses `track`, near `a` and before `b`. */
function meet(a: Point, b: Point, track: Point[]) {
  const d = unit(sub(b, a))
  let best: { at: Point, along: Point, slide: number } | null = null
  for (let i = 1; i < track.length; i++) {
    const side = sub(track[i], track[i - 1])
    const turn = cross(d, side)
    if (Math.abs(turn) < 1e-6) continue
    const from = sub(track[i - 1], a)
    const slide = cross(from, side) / turn
    const t = cross(from, d) / turn
    if (t < -1e-6 || t > 1 + 1e-6 || slide > dist(a, b) - 1 || Math.abs(slide) > (best ? Math.abs(best.slide) - 1e-6 : MOST_SLIDE)) continue
    best = { at: add(a, d, slide), along: unit(side), slide }
  }
  return best
}
