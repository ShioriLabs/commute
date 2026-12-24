import { buildCorridors, type Corridors } from '../layout/corridors'
import { createObstacles, type Obstacles } from '../layout/obstacles'
import { layoutLines, type LineLayout } from '../layout/offsets'
import { SIDE_VECTOR, type LabelLayout } from '../layout/labels'
import { add, cross, dist, dot, right } from '../layout/path'
import { isClosed, joins } from '../model/branches'
import { isRail, segmentKey, type LabelSide, type Line, type MapDoc, type Point } from '../model/types'
import { ARROW_MARKER, BRT_BADGE, BRT_MARKER, LINE, LINK_WIDTH, LOOSE_MARKER, RAIL_BADGE, RAIL_MARKER } from './style'
import { decorObstacles } from './decor'
import { linkPath } from './links'
import { textWidth } from './text'

const SHARED_SPOT_SHIFT = 40

export interface Marker {
  node: string
  line: Line
  at: Point
  direction: Point
  planned: boolean
  /** The track here is in service, even if the stop isn't yet. */
  running: boolean
  closed: boolean
  /** Other lines that stop at this same dot. */
  shared: Line[]
}

/** Where everything sits, before labels: what labels have to keep clear of. */
export interface MapGeometry {
  corridors: Corridors
  lines: LineLayout[]
  markers: Marker[]
  byNode: Map<string, Marker[]>
  /** Stations no line stops at. */
  loose: { node: string, at: Point }[]
  /** Every station's markers, or its one dot. */
  spots: Map<string, { at: Point, node: string, line?: Line, direction?: Point }[]>
  /** Where lines go past stations they don't stop at. */
  passing: Map<string, Point[]>
  /** `planned` when nothing serves one of its ends yet. */
  links: { id: string, points: Point[], planned: boolean }[]
}

let last: { doc: MapDoc, geometry: MapGeometry } | null = null

/** Whether two maps only differ in things that don't move any track or marker, such as names. */
function sameLayout(a: MapDoc, b: MapDoc): boolean {
  if (a.lines !== b.lines || a.links !== b.links || a.trackOrders !== b.trackOrders) return false
  if (a.nodes === b.nodes) return true
  const ids = Object.keys(a.nodes)
  return ids.length === Object.keys(b.nodes).length && ids.every((id) => {
    const [m, n] = [a.nodes[id], b.nodes[id]]
    return m === n || (!!n && m.x === n.x && m.y === n.y && m.curve === n.curve && !m.station === !n.station
      && m.station?.closed === n.station?.closed && m.station?.planned === n.station?.planned)
  })
}

/** Remembers the last map, so maps must be replaced, never changed in place. */
export function layoutMap(doc: MapDoc): MapGeometry {
  if (!last || !sameLayout(last.doc, doc)) last = { doc, geometry: layOut(doc) }
  return last.geometry
}

function layOut(doc: MapDoc): MapGeometry {
  const corridors = buildCorridors(doc)
  const lines = layoutLines(doc, corridors)
  const markers = placeMarkers(doc, new Map(lines.map(l => [l.id, l])))
  const byNode = Map.groupBy(markers, m => m.node)
  const stops = new Map(lines.flatMap(l => l.stops).map(s => [s.node, s.at]))
  const loose = Object.values(doc.nodes)
    .filter(n => n.station && !byNode.has(n.id))
    .map(n => ({ node: n.id, at: stops.get(n.id) ?? { x: n.x, y: n.y } }))
  const spots = new Map<string, { at: Point, node: string, line?: Line, direction?: Point }[]>(byNode)
  for (const l of loose) spots.set(l.node, [l])

  const passing = new Map<string, Point[]>()
  doc.lines.forEach((line, i) => {
    if (!line.skips.length) return
    for (const { node, at } of lines[i].stops) {
      if (doc.nodes[node].station && line.skips.includes(node)) (passing.get(node) ?? passing.set(node, []).get(node)!).push(at)
    }
  })

  const links: MapGeometry['links'] = []
  const unopened = (node: string) => !!byNode.get(node)?.every(m => m.planned)
  for (const link of doc.links) {
    const [from, to] = [spots.get(link.a), spots.get(link.b)]
    if (!from || !to) continue
    links.push({ id: link.id, points: linkPath(from, to), planned: unopened(link.a) || unopened(link.b) })
  }
  return { corridors, lines, markers, byNode, loose, spots, passing, links }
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
  for (const m of markers) obstacles.disc(m.at, isRail(m.line.type) ? RAIL_MARKER.outer : ARROW_MARKER.length / 2, `station:${m.node}`, 30)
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
  const lines = [...doc.lines].sort((a, b) => Number(isRail(a.type)) - Number(isRail(b.type)))
  for (const [line, planned] of [false, true].flatMap(p => lines.map(l => [l, p] as const))) {
    const done = new Set<string>()
    for (const stop of byId.get(line.id)!.stops) {
      if (done.has(stop.node) || !doc.nodes[stop.node].station || line.skips.includes(stop.node) || (plannedAt(line, stop.node) || !!doc.nodes[stop.node].station!.planned) !== planned) continue
      done.add(stop.node)
      // A branch shares the dot of the line it leaves.
      const host = joins(doc, line, stop.node)
      if (host && !host.skips.includes(stop.node)) continue
      const here = markers.filter(m => m.node === stop.node)
      const clear = (p: Point) => here.every(m => dist(m.at, p) > (isRail(m.line.type) ? 34 : 8))
      let { at } = stop
      let shared: Line[] = []
      if (!clear(at)) {
        const under = here.find(m => dist(m.at, at) < 8)
        if (planned && !isRail(line.type) && under && !under.planned) continue
        if (under && !isRail(under.line.type) && !line.oneWay[stop.node] && !under.line.oneWay[stop.node]) {
          markers.splice(markers.indexOf(under), 1)
          shared = [...under.shared, under.line]
        } else if (isRail(line.type)) {
          // Backwards at the end of the line, where there is no track ahead.
          const last = line.path[line.path.length - 1] === stop.node
          at = [1, -1, 2, -2].map(k => add(stop.at, stop.direction, k * SHARED_SPOT_SHIFT * (last ? -1 : 1))).find(clear) ?? at
        }
      }
      markers.push({ node: stop.node, line, at, direction: stop.direction, planned, running: !plannedAt(line, stop.node), closed: !planned && !!doc.nodes[stop.node].station!.closed, shared })
    }
  }
  return markers
}

/** Further away than this, a badge no longer reads as the line's own. */
const BADGE_REACH = 250
/** Past the end of the track, more badges than this start another row. */
const BADGES_ACROSS = 4
/** Badges this close past the end of the track are better there than at the far end of a slanted name. */
const CLOSE = 10
const LEVEL = { x: 1, y: 0 }

/** Away from the inside of a loop. */
function outwards(points: Point[], { direction }: { direction: Point }): Point {
  const area = points.reduce((sum, p, i) => i ? sum + cross(points[i - 1], p) : 0, 0)
  const { x, y } = right(direction)
  return area > 0 ? { x: -x, y: -y } : { x, y }
}

export interface PlacedBadge { line: Line, code: string, node: string, at: Point, w: number, h: number }

/**
 * Line badges at each terminus, or at a loop's first station, and wherever else the map asks for them: beside the station's name where that's clear, or else past the end of the track.
 * Without `labels` they all go past the end.
 */
export function placeBadges(doc: MapDoc, geometry: MapGeometry, names: Obstacles, labels = new Map<string, LabelLayout>()): PlacedBadge[] {
  const { lines: layouts, links, markers, spots } = geometry
  const byId = new Map(layouts.map(l => [l.id, l]))
  const byHand: { line: Line, code: string, node: string, at: Point }[] = []
  const ends = new Map<string, { line: Line, code: string, node: string, at: Point, out: Point }[]>()
  for (const line of doc.lines) {
    const { stops } = byId.get(line.id)!
    const put = (key: string, codes: string[], stop: typeof stops[number], out: Point) => {
      const group = ends.get(key) ?? ends.set(key, []).get(key)!
      for (const code of codes) group.push({ line, code, node: stop.node, at: stop.at, out })
    }
    const seen = new Set<string>()
    for (const [i, stop] of stops.entries()) {
      const codes = line.badgesAt[stop.node]?.split(/\s+/).filter(Boolean)
      if (!codes?.length || line.skips.includes(stop.node) || seen.has(stop.node)) continue
      seen.add(stop.node)
      const spots = line.badgeSpots?.[stop.node]
      if (spots) {
        codes.forEach((code, i) => byHand.push({ line, code, node: stop.node, at: add(doc.nodes[stop.node], spots[Math.min(i, spots.length - 1)]) }))
        continue
      }
      const { x, y } = stop.direction
      const end = !isClosed(line) && !joins(doc, line, stop.node) && (i === 0 ? -1 : i === stops.length - 1 ? 1 : 0)
      const out = end ? { x: x * end, y: y * end } : right(stop.direction)
      put(`${stop.node}:${out.x.toFixed(2)},${out.y.toFixed(2)}`, codes, stop, out)
    }
    if (line.badges === 'none' || !line.code) continue
    const [first, last] = [stops[0], stops[stops.length - 1]]
    if (isClosed(line)) {
      const start = stops.find(s => doc.nodes[s.node].station && !line.skips.includes(s.node))
      if (start && !seen.has(start.node)) put(`${line.id}:loop`, [line.code], start, outwards(byId.get(line.id)!.points, start))
      continue
    }
    for (const [stop, sign, end] of [[first, -1, 'start'], [last, 1, 'end']] as const) {
      if (seen.has(stop.node) || joins(doc, line, stop.node)) continue
      if (line.badges !== 'both' && line.badges !== end) continue
      const spot = line.badgeSpots?.[stop.node]?.[0]
      if (spot) {
        byHand.push({ line, code: line.code, node: stop.node, at: add(doc.nodes[stop.node], spot) })
        continue
      }
      const out = { x: stop.direction.x * sign, y: stop.direction.y * sign }
      put(`${stop.node}:${out.x.toFixed(2)},${out.y.toFixed(2)}`, [line.code], stop, out)
    }
  }
  const track = createObstacles()
  for (const m of markers) track.disc(m.at, isRail(m.line.type) ? RAIL_MARKER.outer : ARROW_MARKER.length / 2)
  for (const { rect, weight } of decorObstacles(doc)) if (weight > 3) track.rect(rect)
  const pale = createObstacles()
  layouts.forEach((l, i) => {
    const line = doc.lines[i]
    const planned = line.path.every((id, k) => !k || line.sections[segmentKey(line.path[k - 1], id)] === 'planned')
    ;(planned ? pale : track).stroke(l.points, LINE[line.type].outline / 2)
  })
  for (const l of links) track.stroke(l.points, LINK_WIDTH / 2)
  const all: PlacedBadge[] = []
  const badges: { minX: number, minY: number, maxX: number, maxY: number }[] = []
  const size = ({ line, code }: { line: Line, code: string }) => isRail(line.type)
    ? { w: RAIL_BADGE.radius * 2, h: RAIL_BADGE.radius * 2 }
    : { w: Math.max(BRT_BADGE.width, textWidth(code, 'narrow-bold', BRT_BADGE.text) + 40), h: BRT_BADGE.height }
  const keep = (placed: PlacedBadge[]) => {
    for (const p of placed) {
      badges.push({ minX: p.at.x - p.w / 2, maxX: p.at.x + p.w / 2, minY: p.at.y - p.h / 2, maxY: p.at.y + p.h / 2 })
      all.push(p)
    }
  }
  const blocked = (placed: PlacedBadge[], byTrack: boolean, byPale = byTrack) => placed.some(({ at, w, h }) =>
    names.hits({ at, along: LEVEL, width: w + 12, height: h + 12 })
    || (byTrack && track.hits({ at, along: LEVEL, width: w, height: h }))
    || (byPale && pale.hits({ at, along: LEVEL, width: w, height: h }))
    || badges.some(b => at.x - w / 2 < b.maxX + 6 && at.x + w / 2 > b.minX - 6 && at.y - h / 2 < b.maxY + 6 && at.y + h / 2 > b.minY - 6))

  keep(byHand.map(b => ({ ...b, ...size(b) })))
  const beside = new Set<string>()
  const tips = new Map<string, PlacedBadge[]>()
  /** The station whose name stands for this one: itself, or one it's linked to when it has no name. */
  const named = (node: string): string => {
    const reached = [node]
    for (const id of reached) {
      if (labels.has(id)) return id
      for (const { a, b } of doc.links) {
        const next = a === id ? b : b === id ? a : null
        if (next !== null && !reached.includes(next)) reached.push(next)
      }
    }
    return node
  }
  for (const [name, here] of Map.groupBy([...ends.values()].flat(), e => named(e.node))) {
    const label = labels.get(name)
    if (!label) continue
    const lines = here.toSorted((a, b) => Number(!isRail(a.line.type)) - Number(!isRail(b.line.type)) || a.code.localeCompare(b.code, 'en', { numeric: true }))
    const all = lines.map(({ line, code, node }) => ({ line, code, node, ...size({ line, code }) }))
    const options = besideName(doc.nodes[name].station!.label, label, spots.get(name)!, all)
    if (label.angle) {
      const tip = pastName(label, doc.nodes[name].station!.label === 'slant-n', all)
      const oneEnd = here.every(e => e.node === here[0].node && dot(e.out, here[0].out) > 0.99)
      if (oneEnd) tips.set(here[0].node, tip)
      else options.push(tip)
    }
    // Over planned track is better than far from the name.
    const placed = options.find(o => !blocked(o, true)) ?? options.find(o => !blocked(o, true, false))
    if (!placed) continue
    for (const e of here) beside.add(e.node)
    keep(placed)
  }

  for (const group of ends.values()) {
    if (beside.has(group[0].node)) continue
    const { out: ahead, node } = group[0]
    const gap = 8
    const middle = group.reduce((p, g) => add(p, g.at, 1 / group.length), { x: 0, y: 0 })
    /** The badges in rows, the first `push` further out than it needs to be. */
    const row = (out: Point, push: number): PlacedBadge[] => {
      const sideways = Math.abs(out.x) > 0.5 ? { x: 0, y: 1 } : { x: 1, y: 0 }
      const extent = (g: typeof group[number]) => sideways.x ? size(g).w : size(g).h
      const deep = ({ w, h }: { w: number, h: number }) => Math.abs(out.x) * w + Math.abs(out.y) * h
      const sorted = group.toSorted((a, b) => dot(a.at, sideways) - dot(b.at, sideways))
      const rows = Array.from({ length: Math.ceil(sorted.length / BADGES_ACROSS) }, (_, i) => sorted.slice(i * BADGES_ACROSS, (i + 1) * BADGES_ACROSS))
      let past = RAIL_MARKER.outer + RAIL_BADGE.gap + push
      return rows.flatMap((badges) => {
        const start = past
        past += Math.max(...badges.map(g => deep(size(g)))) + gap
        let along = -badges.reduce((s, g) => s + extent(g) + gap, -gap) / 2
        return badges.map((g) => {
          const { w, h } = size(g)
          const at = add(add(middle, out, start + deep({ w, h }) / 2), sideways, along + extent(g) / 2)
          along += extent(g) + gap
          return { line: g.line, code: g.code, node, at, w, h }
        })
      })
    }
    const slide = (out: Point, most: number, byTrack: boolean) => {
      for (let push = 0; push <= most; push += 10) {
        const placed = row(out, push)
        if (!blocked(placed, byTrack)) return { placed, push }
      }
      return null
    }
    const tip = tips.get(node)
    if (tip && !blocked(tip, true) && !slide(ahead, CLOSE, true)) {
      keep(tip)
      continue
    }
    // Straight past the end if that's clear, or else the nearest clear spot around it.
    const around = (byTrack: boolean) => {
      let best: { placed: PlacedBadge[], cost: number } | null = null
      for (const turn of [0, 45, -45, 90, -90, 180]) {
        const angle = turn * Math.PI / 180
        const out = { x: ahead.x * Math.cos(angle) - ahead.y * Math.sin(angle), y: ahead.x * Math.sin(angle) + ahead.y * Math.cos(angle) }
        const found = slide(out, BADGE_REACH, byTrack)
        const cost = found ? found.push + Math.abs(turn) : Infinity
        if (found && (!best || cost < best.cost)) best = { placed: found.placed, cost }
      }
      return best?.placed
    }
    // Over track if it must, but not over a name.
    keep(around(true) ?? around(false) ?? slide(ahead, 800, false)?.placed ?? row(ahead, 0))
  }
  return all
}

type Badge = Omit<PlacedBadge, 'at'>

const BADGE_GAP = 8
/** Letters hang below their baseline, so badges under a name need more room than ones over it. */
const NAME_GAP = { beside: 14, above: 12, below: 18, marker: 12 }

/** Rows to put badges in, best first. Rail badges never share a row with the smaller BRT ones. */
function badgeRows(badges: Badge[]): Badge[][][] {
  const rowsOf = (list: Badge[], most: number) => Array.from({ length: Math.ceil(list.length / most) }, (_, i) => list.slice(i * most, (i + 1) * most))
  const stacked = (most: (count: number) => number) => [true, false].flatMap((rail) => {
    const list = badges.filter(b => isRail(b.line.type) === rail)
    return rowsOf(list, Math.max(1, most(list.length)))
  })
  const ways = [stacked(n => n <= 3 ? n : n === 4 ? 2 : n <= 9 ? 3 : 4)]
  if (badges.length > 1) ways.push(stacked(n => n <= 4 ? 1 : 2), stacked(n => n))
  return ways
}

/** The rows centred at `x`, or with their left (-1) or right (1) edge there. */
function setRows(rows: Badge[][], x: number, top: number, align: number): PlacedBadge[] {
  let y = top
  return rows.flatMap((row) => {
    let left = x - rowWidth(row) * (align + 1) / 2
    const height = Math.max(...row.map(b => b.h))
    const middle = y + height / 2
    y += height + BADGE_GAP
    return row.map((b) => {
      const at = { x: left + b.w / 2, y: middle }
      left += b.w + BADGE_GAP
      return { ...b, at }
    })
  })
}

const rowWidth = (row: Badge[]) => row.reduce((sum, b) => sum + b.w + BADGE_GAP, -BADGE_GAP)
const rowsHeight = (rows: Badge[][]) => rows.reduce((sum, r) => sum + Math.max(...r.map(b => b.h)) + BADGE_GAP, -BADGE_GAP)

/** Just past the end of a slanted name that is furthest from its station. */
function pastName({ rect }: LabelLayout, up: boolean, badges: Badge[]): PlacedBadge[] {
  const [rows] = badgeRows(badges)
  const tip = add(rect.at, rect.along, (up ? 1 : -1) * rect.width / 2)
  const clear = rect.height / 2 + NAME_GAP.beside
  return setRows(rows, tip.x, up ? tip.y - clear - rowsHeight(rows) : tip.y + clear, 0)
}

/** Every spot for a terminus's badges around its name, best first, the way FDTJ sets them. */
function besideName(side: LabelSide, { rect, angle, align }: LabelLayout, dots: { at: Point, line?: Line }[], badges: Badge[]): PlacedBadge[][] {
  const radius = ({ line }: { line?: Line }) => !line ? LOOSE_MARKER.radius : isRail(line.type) ? RAIL_MARKER.outer : BRT_MARKER.outer
  const hull = {
    left: Math.min(...dots.map(m => m.at.x - radius(m))), right: Math.max(...dots.map(m => m.at.x + radius(m))),
    top: Math.min(...dots.map(m => m.at.y - radius(m))), bottom: Math.max(...dots.map(m => m.at.y + radius(m)))
  }
  const name = { left: rect.at.x - rect.width / 2, right: rect.at.x + rect.width / 2, top: rect.at.y - rect.height / 2, bottom: rect.at.y + rect.height / 2 }
  const { x: sx, y: sy } = side === 'slant-n' ? SIDE_VECTOR.n : side === 'slant-s' ? SIDE_VECTOR.s : SIDE_VECTOR[side]

  return badgeRows(badges).flatMap((rows) => {
    const height = rowsHeight(rows)
    const block = (x: number, top: number, align: number) => setRows(rows, x, top, align)
    const middle = (hull.left + hull.right) / 2
    const across = sx
      ? block(sx > 0 ? hull.left - NAME_GAP.marker : hull.right + NAME_GAP.marker, (hull.top + hull.bottom - height) / 2, sx)
      : block(middle, sy < 0 ? hull.bottom + NAME_GAP.marker : hull.top - NAME_GAP.marker - height, 0)
    if (angle) return [across]

    const lean = sx ? -sx : align
    const edge = lean < 0 ? name.left : lean > 0 ? name.right : rect.at.x
    const above = block(edge, name.top - NAME_GAP.above - height, lean)
    const below = block(edge, name.bottom + NAME_GAP.below, lean)
    const level = rect.at.y - height / 2
    const after = [block(name.right + NAME_GAP.beside, level, -1), block(name.left - NAME_GAP.beside, level, 1)]
    if (!sx) return [sy < 0 ? above : below, ...after, across]
    const past = after[sx > 0 ? 0 : 1]
    // Over or under the dots, reaching away from the name.
    const inner = sx > 0 ? hull.right : hull.left
    const dots = [block(inner, hull.top - NAME_GAP.marker - height, sx), block(inner, hull.bottom + NAME_GAP.marker, sx)]
    if (badges.some(b => isRail(b.line.type))) return [past, across, below, above, ...dots]
    return badges.length === 1 ? [across, below, above, past, ...dots] : [below, above, past, across, ...dots]
  })
}
