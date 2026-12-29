import { segmentKey, type Line, type LineType, type MapDoc, type Point } from '../model/types'
import { besideIn, isClosed, joins } from '../model/branches'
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
/** Kept clear around a station when a branch curves away near it. */
const DOT = 16
const SHORTEST_CURVE = 8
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
          minimum: middle + Math.max(doc.nodes[path[node]].curve ?? RADIUS[line.type], SMALLEST_RADIUS + innermost - middle)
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
      if (touches(points, stop.at)) continue
      const { at, direction } = level(points, stop.at, stop.direction) ?? nearest(points, doc.nodes[stop.node])
      Object.assign(stop, { at, direction })
    }
    return { id: d.id, points, stops: d.stops }
  })
  attachBranches(doc, layouts)
  return layouts
}

/** Whether the line passes within 1 of `p`. */
function touches(points: Point[], p: Point): boolean {
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]]
    // Most track is nowhere near, and this is far quicker than measuring.
    if (Math.min(a.x, b.x) > p.x + 1 || Math.max(a.x, b.x) < p.x - 1 || Math.min(a.y, b.y) > p.y + 1 || Math.max(a.y, b.y) < p.y - 1) continue
    if (distanceToSegment(p, a, b).distance < 1) return true
  }
  return false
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

/** Joins each branch, and each line that merges into another, to where its line is really drawn, which beside other lines isn't on the grid. */
function attachBranches(doc: MapDoc, layouts: LineLayout[]) {
  const byId = new Map(layouts.map(l => [l.id, l]))
  for (const line of doc.lines) {
    const own = byId.get(line.id)!
    const met = [0, line.path.length - 1].flatMap((end) => {
      const host = joins(doc, line, line.path[end])
      if (!host) return []
      const points = end ? own.points.toReversed() : own.points
      const track = byId.get(host.id)!.points
      const found = meet(points[0], points[1], track)
      if (found) return [{ ...found, end, host }]
      const bent = leaveBend(doc, line, host, end, points, track)
      if (bent) own.points = end ? bent.reverse() : bent
      return []
    })
    for (const { at, end } of met) {
      own.points[end ? own.points.length - 1 : 0] = at
      own.stops[end].at = at
    }
    // One straight piece from track to track, which becomes a single sweep.
    const link = own.points.length === 2 && met.length === 2
    met.forEach(({ at, along, end, host }, i) => {
      // Without a dot to hide it, the split needs a curve.
      if (doc.nodes[line.path[end]].station) return
      const points = end ? own.points.toReversed() : own.points
      const heading = unit(sub(points[1], at))
      const lean = dot(heading, along)
      const side = Math.abs(lean) > 0.1 ? -Math.sign(lean) : trunkSide(line, host, end, doc)
      if (!side || Math.abs(cross(heading, along)) < 1e-6) return
      const back = { x: along.x * side, y: along.y * side }
      const tan = Math.tan(Math.acos(Math.max(-1, Math.min(1, -dot(heading, back)))) / 2)
      const reach = Math.min(
        room(byId.get(host.id)!, at, back, doc),
        room(own, at, heading, doc) / (link && !i ? 2 : 1),
        RADIUS[line.type] * (link ? 2 : 1) * tan
      )
      if (reach < SHORTEST_CURVE) return
      const joined = [...roundCorner(add(at, back, reach), at, points[1], reach / tan).points, ...points.slice(1)]
      own.points = end ? joined.reverse() : joined
    })
  }
}

/**
 * A bend cuts its corner, so a branch from there has to start back where its
 * line still runs straight: on the side it carries on from, or else curving
 * out of the other one.
 */
function leaveBend(doc: MapDoc, line: Line, host: Line, end: number, points: Point[], track: Point[]): Point[] | null {
  const node = line.path[end]
  const [p, next] = points
  const heading = unit(sub(next, p))
  const sides = besideIn(host.path, node).flatMap((id) => {
    const away = unit(sub(doc.nodes[id], doc.nodes[node]))
    const from = straightEnd(track, doc.nodes[node], away)
    return from ? [{ away, from, turn: cross(heading, away), lean: dot(heading, away) }] : []
  })
  if (sides.length !== 2 || Math.abs(cross(sides[0].away, sides[1].away)) < 1e-6) return null
  const ahead = sides.find(s => Math.abs(s.turn) < 1e-6 && s.lean < 0 && Math.abs(cross(sub(s.from, p), heading)) < 1)
  if (ahead) return dot(sub(p, ahead.from), heading) > 0 ? [ahead.from, ...points.slice(1)] : null
  if (doc.nodes[node].station) return null
  const [side] = sides.filter(s => Math.abs(s.turn) > 1e-6).sort((a, b) => a.lean - b.lean)
  if (!side) return null
  const { away, from, turn } = side
  const corner = add(p, heading, cross(sub(from, p), away) / turn)
  const [behind, before] = [dot(sub(from, corner), away), dot(sub(next, corner), heading)]
  if (behind < 0 || before < SHORTEST_CURVE || dist(corner, p) > MOST_SLIDE) return null
  const tan = Math.tan(Math.acos(Math.max(-1, Math.min(1, -side.lean))) / 2)
  const curve = roundCorner(from, corner, next, Math.min(RADIUS[line.type], Math.min(behind, before) / tan))
  return [from, ...curve.points, ...points.slice(1)]
}

/** Where a line's straight track towards a bend at `node` ends, coming from the side `away` points to. */
function straightEnd(track: Point[], node: Point, away: Point): Point | null {
  let best: { at: Point, along: number } | null = null
  for (let i = 1; i < track.length; i++) {
    const [a, b] = [track[i - 1], track[i]]
    if (dist(a, b) < 1 || Math.abs(cross(unit(sub(b, a)), away)) > 1e-3 || Math.abs(cross(sub(a, node), away)) > MOST_SLIDE) continue
    for (const at of [a, b]) {
      const along = dot(sub(at, node), away)
      if (Math.abs(along) < Math.abs(best?.along ?? Infinity)) best = { at, along }
    }
  }
  return best?.at ?? null
}

/** Which way along its line a branch at a right angle turns: 1 onwards, -1 back, 0 for either. */
function trunkSide(line: Line, host: Line, end: number, doc: MapDoc): -1 | 0 | 1 {
  const here = host.path.indexOf(line.path[end])
  const there = host.path.indexOf(line.path[end ? 0 : line.path.length - 1])
  // A branch that comes back left from further out, on both sides.
  if (there >= 0) return Math.sign(here - there) as -1 | 0 | 1
  if (isClosed(host)) return 0
  const stations = (path: string[]) => path.filter(id => doc.nodes[id].station).length
  return Math.sign(stations(host.path.slice(here + 1)) - stations(host.path.slice(0, here))) as -1 | 0 | 1
}

/** How far a line runs straight from `at`, up to its next station. */
function room({ points, stops }: LineLayout, at: Point, way: Point, doc: MapDoc): number {
  const ahead = (p: Point) => Math.abs(cross(sub(p, at), way)) < 1 ? dot(sub(p, at), way) : -1
  let far = 0
  for (let grew = true; grew;) {
    grew = false
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [ahead(points[i - 1]), ahead(points[i])]
      if (Math.min(a, b) > far + 1 || Math.max(a, b) <= far + 1e-6) continue
      if (Math.min(a, b) < 0 && distanceToSegment(at, points[i - 1], points[i]).distance > 1) continue
      far = Math.max(a, b)
      grew = true
    }
  }
  return stops.reduce((least, s) => doc.nodes[s.node].station && ahead(s.at) > 1 ? Math.min(least, ahead(s.at) - DOT) : least, far)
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
