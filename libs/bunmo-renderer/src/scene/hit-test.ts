import { isRail, isStrip, type MapDoc, type Point } from '../model/types'
import { cross, distanceToSegment, dot, sub } from '../layout/path'
import type { Rect } from '../layout/obstacles'
import type { DecorRef } from '../model/decor'
import type { Scene } from './build-scene'
import { iconRect, stripWidth } from './decor'
import { BRT_MARKER, LINE, LINK_WIDTH, LOOSE_MARKER, RAIL_MARKER } from './style'

export type Hit =
  | { kind: 'node', id: string }
  | { kind: 'line', id: string, segment: [string, string] }
  | { kind: 'link', id: string }
  | DecorRef

function near(p: Point, points: Point[]): number {
  let best = Infinity
  for (let i = 1; i < points.length; i++) best = Math.min(best, distanceToSegment(p, points[i - 1], points[i]).distance)
  return best
}

function contains(ring: Point[], p: Point): boolean {
  let odd = false
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) odd = !odd
  })
  return odd
}

/** What is under a point, topmost first. `slack` is extra reach in world units. Without `names`, clicks go through those, texts and icons. */
export function hitTest(doc: MapDoc, scene: Scene, p: Point, slack: number, names = true): Hit | null {
  const within = (rect: Rect, extra = 0) => {
    const from = sub(p, rect.at)
    return Math.abs(dot(from, rect.along)) <= rect.width / 2 + extra && Math.abs(cross(rect.along, from)) <= rect.height / 2 + extra
  }
  let marker: { node: string, distance: number } | null = null
  for (const m of scene.markers.toReversed()) {
    const r = isRail(m.line.type) ? RAIL_MARKER.outer : BRT_MARKER.outer
    const distance = Math.max(0, Math.hypot(m.at.x - p.x, m.at.y - p.y) - r)
    if (distance <= slack && (!marker || distance < marker.distance)) marker = { node: m.node, distance }
  }
  if (marker) return { kind: 'node', id: marker.node }
  for (const { node, at } of scene.loose) {
    if (Math.hypot(at.x - p.x, at.y - p.y) <= LOOSE_MARKER.radius + slack) return { kind: 'node', id: node }
  }
  for (const { node, rect } of names ? scene.labels : []) {
    if (within(rect)) return { kind: 'node', id: node }
  }
  if (names) {
    const icon = doc.icons.findLast(i => within(iconRect(i)))
    if (icon) return { kind: 'icon', id: icon.id }
    const text = scene.texts.findLast(t => within(t.rect))
    if (text) return { kind: 'text', id: text.id }
  }
  // Plain bends, including the ends of lines without a station.
  for (const line of scene.lines) {
    for (const stop of line.stops) {
      if (!doc.nodes[stop.node].station && Math.hypot(stop.at.x - p.x, stop.at.y - p.y) <= 10 + slack) return { kind: 'node', id: stop.node }
    }
  }
  for (const link of scene.links) if (near(p, link.points) <= LINK_WIDTH / 2 + slack) return { kind: 'link', id: link.id }

  let best: { id: string, distance: number } | null = null
  const stacking = doc.lines.toSorted((a, b) => Number(a.type === 'brt') - Number(b.type === 'brt'))
  for (const line of stacking) {
    const distance = Math.max(0, near(p, scene.lines.find(l => l.id === line.id)!.points) - LINE[line.type].width / 2)
    // Later lines of a type are on top, so they win a tie.
    if (distance <= slack && (!best || distance < best.distance || (distance === best.distance && isRail(line.type) === isRail(doc.lines.find(l => l.id === best!.id)!.type)))) {
      best = { id: line.id, distance }
    }
  }
  if (!best) {
    const layers = [...doc.areas.filter(a => a.kind !== 'connection'), ...doc.areas.filter(a => a.kind === 'connection')]
    const area = layers.findLast((a) => {
      const { outline } = scene.areas.find(s => s.id === a.id)!
      return isStrip(a.kind) ? near(p, outline) <= stripWidth(a) / 2 + slack : contains(outline, p)
    })
    return area ? { kind: 'area', id: area.id } : null
  }
  return { kind: 'line', id: best.id, segment: nearestSegment(doc, best.id, p) }
}

/** The stretch between two nodes of a line that is closest to a point, on the grid. */
export function nearestSegment(doc: MapDoc, lineId: string, p: Point): [string, string] {
  const { path } = doc.lines.find(l => l.id === lineId)!
  let best: { pair: [string, string], distance: number } = { pair: [path[0], path[1]], distance: Infinity }
  for (let i = 1; i < path.length; i++) {
    const { distance } = distanceToSegment(p, doc.nodes[path[i - 1]], doc.nodes[path[i]])
    if (distance < best.distance) best = { pair: [path[i - 1], path[i]], distance }
  }
  return best.pair
}
