import { isLoop, segmentKey, type LineType, type MapDoc, type Point } from '../model/types'
import type { Corridors } from './corridors'
import { add, cross, dist, dot, right, roundCorner, sub, unit } from './path'

export interface LineLayout {
  id: string
  points: Point[]
  /** Where the line passes each node, and which way it is heading there. */
  stops: { node: string, at: Point, direction: Point }[]
}

interface Vertex {
  at: Point
  /** Rounding: corners sharing a key turn around one centre. */
  corner?: { key: string, inner: number, minimum: number }
  /** Index into stops, when this vertex decides that stop's position. */
  stop?: number
}

const RADIUS: Record<LineType, number> = { rail: 110, brt: 55 }
const EASE_RADIUS = 45
const SMALLEST_RADIUS = 14
// Tangent of half a 45 degree turn: keeps neighbours evenly spaced through an ease.
const TAN_EASE = Math.tan(Math.PI / 8)

export function layoutLines(doc: MapDoc, corridors: Corridors): LineLayout[] {
  const drafts = doc.lines.map((line) => {
    const { path } = line
    const loop = isLoop(path)
    const at = (i: number) => doc.nodes[path[i]]
    const segments = path.slice(1).map((to, i) => {
      const from = path[i]
      const { corridor, forward } = corridors.bySegment.get(segmentKey(from, to))!
      const along = forward === (from < to)
      return {
        key: segmentKey(from, to),
        direction: unit(sub(at(i + 1), at(i))),
        length: dist(at(i), at(i + 1)),
        offset: corridor.offsets[line.id] * (along ? 1 : -1),
        inner: Object.values(corridor.offsets).map(o => o * (along ? 1 : -1)),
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
        const reach = Math.max(...before.inner.map(Math.abs), ...after.inner.map(Math.abs)) * TAN_EASE
        const wanted = 26 + reach
        const room = (onBefore ? after : before).length - Math.abs(moved)
        const clear = Math.max(0, Math.min(wanted, room / 2))
        const start = onBefore ? clear : -clear - Math.abs(moved)
        // Both ends shift by the starting offset, so lines easing together stay parallel.
        const shift = -side * o1 * TAN_EASE
        const corner = (offset: number, along: number, turned: number): Vertex => ({
          at: add(add(p, right(d1), offset), d1, along + shift),
          corner: {
            key: `${path[node]}~${before.key}~${after.key}~${turned > 0 ? 'r' : 'l'}`,
            inner: o1 * turned,
            minimum: EASE_RADIUS
          }
        })
        vertices.push(corner(o1, start, side), corner(o2, start + Math.abs(moved), -side))
        return
      }
      if (Math.abs(turn) < 1e-9) {
        // Doubling back on itself.
        const a = add(p, right(d1), o1)
        const b = add(p, right(d2), o2)
        stops.push({ node: path[node], at: a, direction: d1 })
        vertices.push({ at: a })
        if (dist(a, b) > 1e-6) vertices.push({ at: b })
        return
      }
      const [n1, n2] = [right(d1), right(d2)]
      const det = cross(n1, n2)
      const v = { x: (o1 * n2.y - o2 * n1.y) / det, y: (n1.x * o2 - n2.x * o1) / det }
      const side = Math.sign(turn)
      stops.push({ node: path[node], at: add(p, v), direction: unit(add(d1, d2)) })
      vertices.push({
        at: add(p, v),
        stop,
        corner: {
          key: [path[node], ...[before.key, after.key].sort()].join('~'),
          inner: Math.min(o1 * side, o2 * side),
          minimum: Math.max(RADIUS[line.type], SMALLEST_RADIUS + Math.max(...before.inner.map(o => o * side), ...after.inner.map(o => o * side)))
        }
      })
    }

    const first = segments[0]
    const last = segments[segments.length - 1]
    if (loop) {
      joinAt(0, last, first)
      // A loop needs a vertex to start from even when its first node is straight.
      if (vertices.length === 0) vertices.push({ at: stops[0].at })
    } else {
      const p = add(at(0), right(first.direction), first.offset)
      stops.push({ node: path[0], at: p, direction: first.direction })
      vertices.push({ at: p })
    }
    for (let i = 1; i < path.length - 1; i++) joinAt(i, segments[i - 1], segments[i])
    if (!loop) {
      const p = add(at(path.length - 1), right(last.direction), last.offset)
      stops.push({ node: path[path.length - 1], at: p, direction: last.direction })
      vertices.push({ at: p })
    }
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

  return drafts.map((d) => {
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
    return { id: d.id, points, stops: d.stops }
  })
}
