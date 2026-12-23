import { buildCorridors, type Corridors } from '../layout/corridors'
import { createObstacles, type Obstacles } from '../layout/obstacles'
import { layoutLines, type LineLayout } from '../layout/offsets'
import { add, dist, dot, roundCorner } from '../layout/path'
import { joins } from '../model/branches'
import { bendBetween } from '../model/edit'
import { segmentKey, type Line, type MapDoc, type Point } from '../model/types'
import { ARROW_MARKER, BRT_BADGE, LINE, LINK_RADIUS, LINK_WIDTH, LOOSE_MARKER, RAIL_BADGE, RAIL_MARKER } from './style'
import { decorObstacles } from './decor'
import { textWidth } from './text'

const SHARED_SPOT_SHIFT = 40

export interface Marker { node: string, line: Line, at: Point, direction: Point, planned: boolean }

/** Where everything sits, before labels: what labels have to keep clear of. */
export interface MapGeometry {
  corridors: Corridors
  lines: LineLayout[]
  markers: Marker[]
  byNode: Map<string, Marker[]>
  /** Stations no line stops at. */
  loose: { node: string, at: Point }[]
  /** Every station's markers, or its one dot. */
  spots: Map<string, { at: Point }[]>
  links: { id: string, points: Point[] }[]
}

export function layoutMap(doc: MapDoc): MapGeometry {
  const corridors = buildCorridors(doc)
  const lines = layoutLines(doc, corridors)
  const markers = placeMarkers(doc, new Map(lines.map(l => [l.id, l])))
  const byNode = Map.groupBy(markers, m => m.node)
  const stops = new Map(lines.flatMap(l => l.stops).map(s => [s.node, s.at]))
  const loose = Object.values(doc.nodes)
    .filter(n => n.station && !byNode.has(n.id))
    .map(n => ({ node: n.id, at: stops.get(n.id) ?? { x: n.x, y: n.y } }))
  const spots = new Map<string, { at: Point }[]>(byNode)
  for (const l of loose) spots.set(l.node, [l])

  const links: MapGeometry['links'] = []
  for (const link of doc.links) {
    const [from, to] = [spots.get(link.a), spots.get(link.b)]
    if (!from || !to) continue
    let best = { a: from[0].at, b: to[0].at }
    for (const m of from) {
      for (const n of to) if (dist(m.at, n.at) < dist(best.a, best.b)) best = { a: m.at, b: n.at }
    }
    const bend = bendBetween(best.a, best.b, false)
    const points = bend
      ? [best.a, ...roundCorner(best.a, bend, best.b, Math.min(LINK_RADIUS, Math.min(dist(best.a, bend), dist(bend, best.b)) / Math.tan(Math.PI / 8) / 2)).points, best.b]
      : [best.a, best.b]
    links.push({ id: link.id, points })
  }
  return { corridors, lines, markers, byNode, loose, spots, links }
}

/** Lines, bars, markers, icons and free text. Weights say how bad it is to write over each. */
const EDGE = 6

export function addTrack(obstacles: Obstacles, { lines, links, markers, loose }: MapGeometry, doc: MapDoc) {
  lines.forEach((l, i) => {
    const edge = LINE[doc.lines[i].type].outline / 2
    // Brushing a line's edge is better than sitting on it.
    obstacles.stroke(l.points, edge, `edge:${l.id}`, 9)
    obstacles.stroke(l.points, edge - EDGE, `line:${l.id}`, 7)
  })
  for (const l of links) obstacles.stroke(l.points, LINK_WIDTH / 2, `link:${l.id}`, 24)
  for (const m of markers) obstacles.disc(m.at, m.line.type === 'rail' ? RAIL_MARKER.outer : ARROW_MARKER.length / 2, `station:${m.node}`, 30)
  for (const l of loose) obstacles.disc(l.at, LOOSE_MARKER.radius, `station:${l.node}`, 30)
  for (const { rect, owner, weight } of decorObstacles(doc)) obstacles.rect(rect, owner, weight)
}

export function plannedAt(line: Line, node: string): boolean {
  const { path, sections } = line
  const around = path.slice(1).flatMap((id, i) => id === node || path[i] === node ? [sections[segmentKey(path[i], id)]] : [])
  return around.length > 0 && around.every(s => s === 'planned')
}

/**
 * One marker per stopping line. BRT lines meeting at one spot share a dot; a
 * rail line shifts along its track instead, so its number still shows.
 */
function placeMarkers(doc: MapDoc, byId: Map<string, LineLayout>): Marker[] {
  const markers: Marker[] = []
  // Rail over BRT, later lines over earlier. Planned stops go last, so they make way for working ones.
  const lines = [...doc.lines].sort((a, b) => Number(a.type === 'rail') - Number(b.type === 'rail'))
  for (const [line, planned] of [false, true].flatMap(p => lines.map(l => [l, p] as const))) {
    const done = new Set<string>()
    for (const stop of byId.get(line.id)!.stops) {
      if (done.has(stop.node) || !doc.nodes[stop.node].station || line.skips.includes(stop.node) || plannedAt(line, stop.node) !== planned) continue
      done.add(stop.node)
      // A branch shares the dot of the line it leaves.
      const host = joins(doc, line, stop.node)
      if (host && !host.skips.includes(stop.node)) continue
      const here = markers.filter(m => m.node === stop.node)
      const clear = (p: Point) => here.every(m => dist(m.at, p) > (m.line.type === 'rail' ? 34 : 8))
      let { at } = stop
      if (!clear(at)) {
        const under = here.find(m => dist(m.at, at) < 8)
        if (planned && line.type === 'brt' && under && !under.planned) continue
        if (under?.line.type === 'brt' && !line.oneWay[stop.node] && !under.line.oneWay[stop.node]) markers.splice(markers.indexOf(under), 1)
        else if (line.type === 'rail') {
          // Backwards at the end of the line, where there is no track ahead.
          const last = line.path[line.path.length - 1] === stop.node
          at = [1, -1, 2, -2].map(k => add(stop.at, stop.direction, k * SHARED_SPOT_SHIFT * (last ? -1 : 1))).find(clear) ?? at
        }
      }
      markers.push({ node: stop.node, line, at, direction: stop.direction, planned })
    }
  }
  return markers
}

/** Further away than this, a badge no longer reads as the line's own. */
const BADGE_REACH = 250
const LEVEL = { x: 1, y: 0 }

export interface PlacedBadge { line: Line, node: string, at: Point, w: number, h: number }

/** Line badges past each terminus, side by side where several lines end together, and clear of `names` and track. */
export function placeBadges(doc: MapDoc, { lines: layouts, links }: Pick<MapGeometry, 'lines' | 'links'>, names: Obstacles): PlacedBadge[] {
  const byId = new Map(layouts.map(l => [l.id, l]))
  const ends = new Map<string, { line: Line, node: string, at: Point, out: Point }[]>()
  for (const line of doc.lines) {
    const { stops } = byId.get(line.id)!
    if (line.badges === 'none' || !line.code || line.path[0] === line.path[line.path.length - 1]) continue
    const [first, last] = [stops[0], stops[stops.length - 1]]
    for (const [stop, sign, end] of [[first, -1, 'start'], [last, 1, 'end']] as const) {
      if (joins(doc, line, stop.node)) continue
      if (line.badges !== 'both' && line.badges !== end) continue
      const out = { x: stop.direction.x * sign, y: stop.direction.y * sign }
      const key = `${stop.node}:${out.x.toFixed(2)},${out.y.toFixed(2)}`
      if (!ends.has(key)) ends.set(key, [])
      ends.get(key)!.push({ line, node: stop.node, at: stop.at, out })
    }
  }
  const track = createObstacles()
  layouts.forEach((l, i) => track.stroke(l.points, LINE[doc.lines[i].type].outline / 2))
  for (const l of links) track.stroke(l.points, LINK_WIDTH / 2)
  const all: PlacedBadge[] = []
  const badges: { minX: number, minY: number, maxX: number, maxY: number }[] = []
  const size = (l: Line) => l.type === 'rail'
    ? { w: RAIL_BADGE.radius * 2, h: RAIL_BADGE.radius * 2 }
    : { w: Math.max(BRT_BADGE.width, textWidth(l.code, 'bold', BRT_BADGE.text) + 40), h: BRT_BADGE.height }
  for (const group of ends.values()) {
    const { out: ahead, node } = group[0]
    const gap = 8
    const middle = group.reduce((p, g) => add(p, g.at, 1 / group.length), { x: 0, y: 0 })
    /** The badges in a row, `push` further out than they need to be. */
    const row = (out: Point, push: number): PlacedBadge[] => {
      const sideways = Math.abs(out.x) > 0.5 ? { x: 0, y: 1 } : { x: 1, y: 0 }
      const extent = (l: Line) => sideways.x ? size(l).w : size(l).h
      let along = -group.reduce((s, g) => s + extent(g.line) + gap, -gap) / 2
      return group.toSorted((a, b) => dot(a.at, sideways) - dot(b.at, sideways)).map(({ line }) => {
        const { w, h } = size(line)
        const reach = RAIL_MARKER.outer + RAIL_BADGE.gap + (Math.abs(out.x) * w + Math.abs(out.y) * h) / 2 + push
        const at = add(add(middle, out, reach), sideways, along + extent(line) / 2)
        along += extent(line) + gap
        return { line, node, at, w, h }
      })
    }
    const blocked = (placed: PlacedBadge[], byTrack: boolean) => placed.some(({ at, w, h }) =>
      names.hits({ at, along: LEVEL, width: w + 12, height: h + 12 })
      || (byTrack && track.hits({ at, along: LEVEL, width: w, height: h }))
      || badges.some(b => at.x - w / 2 < b.maxX + 6 && at.x + w / 2 > b.minX - 6 && at.y - h / 2 < b.maxY + 6 && at.y + h / 2 > b.minY - 6))
    const slide = (out: Point, most: number, byTrack: boolean) => {
      for (let push = 0; push <= most; push += 10) {
        const placed = row(out, push)
        if (!blocked(placed, byTrack)) return { placed, push }
      }
      return null
    }
    // Straight past the end if that's clear, or else the nearest clear spot around it.
    let best: { placed: PlacedBadge[], cost: number } | null = null
    for (const turn of [0, 45, -45, 90, -90]) {
      const angle = turn * Math.PI / 180
      const out = { x: ahead.x * Math.cos(angle) - ahead.y * Math.sin(angle), y: ahead.x * Math.sin(angle) + ahead.y * Math.cos(angle) }
      const found = slide(out, BADGE_REACH, true)
      const cost = found ? found.push + Math.abs(turn) : Infinity
      if (found && (!best || cost < best.cost)) best = { placed: found.placed, cost }
    }
    const placed = best?.placed ?? (slide(ahead, 800, false)?.placed ?? row(ahead, 0))
    for (const p of placed) {
      badges.push({ minX: p.at.x - p.w / 2, maxX: p.at.x + p.w / 2, minY: p.at.y - p.h / 2, maxY: p.at.y + p.h / 2 })
      all.push(p)
    }
  }
  return all
}
