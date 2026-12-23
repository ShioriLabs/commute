import { buildCorridors, type Corridors } from '../layout/corridors'
import { layoutLines, type LineLayout } from '../layout/offsets'
import { layoutLabel, type Box } from '../layout/labels'
import { add, dist, dot, roundCorner, sub, unit } from '../layout/path'
import { bendBetween } from '../model/edit'
import type { Line, MapDoc, Point } from '../model/types'
import { BAND, BRT_BADGE, BRT_MARKER, HALO, INK, LINE, LINK_RADIUS, LINK_WIDTH, LOOSE_MARKER, MARKER_TEXT, RAIL_BADGE, RAIL_MARKER, WHITE } from './style'
import { CAP_HEIGHT, textWidth, type FontName } from './text'

const SHARED_SPOT_SHIFT = 40

/** Everything the renderer draws, in painting order. */
export type Shape =
  | { kind: 'stroke', points: Point[], width: number, color: string }
  /** A disc, or a ring when `inner` is above zero. */
  | { kind: 'disc', at: Point, radius: number, inner: number, color: string }
  | { kind: 'text', at: Point, text: string, font: FontName, size: number, color: string, halo: number }

export interface Marker { node: string, line: Line, at: Point, direction: Point }

export interface Scene {
  shapes: Shape[]
  corridors: Corridors
  lines: LineLayout[]
  markers: Marker[]
  /** Stations no line stops at. */
  loose: { node: string, at: Point }[]
  labels: { node: string, box: Box }[]
  links: { id: string, points: Point[] }[]
  bounds: { minX: number, minY: number, maxX: number, maxY: number } | null
}

export function buildScene(doc: MapDoc): Scene {
  const corridors = buildCorridors(doc)
  const lines = layoutLines(doc, corridors)
  const byId = new Map(lines.map(l => [l.id, l]))
  const shapes: Shape[] = []

  for (const type of ['brt', 'rail'] as const) {
    for (const line of doc.lines) {
      if (line.type !== type) continue
      const { points } = byId.get(line.id)!
      // Outline then colour, line by line: a crossing line cuts the ones below.
      shapes.push({ kind: 'stroke', points, width: LINE[type].outline, color: WHITE })
      shapes.push({ kind: 'stroke', points, width: LINE[type].width, color: line.color })
    }
  }

  const markers = placeMarkers(doc, byId)
  const byNode = Map.groupBy(markers, m => m.node)
  const stops = new Map(lines.flatMap(l => l.stops).map(s => [s.node, s.at]))
  const loose = Object.values(doc.nodes)
    .filter(n => n.station && !byNode.has(n.id))
    .map(n => ({ node: n.id, at: stops.get(n.id) ?? { x: n.x, y: n.y } }))
  const spots = new Map<string, { at: Point }[]>(byNode)
  for (const l of loose) spots.set(l.node, [l])

  const links: Scene['links'] = []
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
    shapes.push({ kind: 'stroke', points, width: LINK_WIDTH, color: INK })
  }
  for (const group of byNode.values()) shapes.push(...joinMarkers(group))
  for (const { at } of loose) shapes.push({ kind: 'disc', at, radius: LOOSE_MARKER.radius, inner: 0, color: LOOSE_MARKER.color })
  for (const marker of markers) shapes.push(...drawMarker(marker))

  const labels: Scene['labels'] = []
  const boxes: Box[] = []
  for (const [node, [{ at }]] of spots) {
    const station = doc.nodes[node].station!
    const label = layoutLabel(station, byNode.get(node) ?? [], at)
    if (!label) continue
    boxes.push(label.box)
    labels.push({ node, box: label.box })
    for (const row of label.rows) {
      shapes.push({ kind: 'text', at: row.at, text: row.text, font: 'narrow', size: label.size, color: INK, halo: HALO })
    }
  }
  shapes.push(...drawBadges(doc, byId, boxes))
  return { shapes, corridors, lines, markers, loose, labels, links, bounds: boundsOf(shapes) }
}

/**
 * One marker per stopping line. BRT lines meeting at one spot share a dot; a
 * rail line shifts along its track instead, so its number still shows.
 */
function placeMarkers(doc: MapDoc, byId: Map<string, LineLayout>): Marker[] {
  const markers: Marker[] = []
  // Rail over BRT, later lines over earlier.
  const lines = [...doc.lines].sort((a, b) => Number(a.type === 'rail') - Number(b.type === 'rail'))
  for (const line of lines) {
    const done = new Set<string>()
    for (const stop of byId.get(line.id)!.stops) {
      if (done.has(stop.node) || !doc.nodes[stop.node].station || line.skips.includes(stop.node)) continue
      done.add(stop.node)
      const here = markers.filter(m => m.node === stop.node)
      const clear = (p: Point) => here.every(m => dist(m.at, p) > (m.line.type === 'rail' ? 34 : 8))
      let { at } = stop
      if (!clear(at)) {
        const under = here.find(m => dist(m.at, at) < 8)
        if (under?.line.type === 'brt') markers.splice(markers.indexOf(under), 1)
        else if (line.type === 'rail') {
          // Backwards at the end of the line, where there is no track ahead.
          const last = line.path[line.path.length - 1] === stop.node
          at = [1, -1, 2, -2].map(k => add(stop.at, stop.direction, k * SHARED_SPOT_SHIFT * (last ? -1 : 1))).find(clear) ?? at
        }
      }
      markers.push({ node: stop.node, line, at, direction: stop.direction })
    }
  }
  return markers
}

/** Black bar where rail and BRT share a station, grey band between rail markers. */
function joinMarkers(group: Marker[]): Shape[] {
  if (group.length < 2) return []
  let ends: [Point, Point] = [group[0].at, group[1].at]
  for (const m of group) for (const n of group) if (dist(m.at, n.at) > dist(...ends) + 1e-6) ends = [m.at, n.at]
  const axis = sub(ends[1], ends[0])
  const across = [...group].sort((a, b) => dot(a.at, axis) - dot(b.at, axis))
  const shapes: Shape[] = []
  for (let i = 1; i < across.length; i++) {
    const [a, b] = [across[i - 1], across[i]]
    if (a.line.type === 'brt' && b.line.type === 'brt' && dist(a.at, b.at) <= 24) continue
    const railOnly = a.line.type === 'rail' && b.line.type === 'rail'
    if (railOnly) {
      // Cut short of the centres so its round ends stay hidden under the discs.
      const d = unit(sub(b.at, a.at))
      const inset = Math.min(8, dist(a.at, b.at) / 2)
      shapes.push({ kind: 'stroke', points: [add(a.at, d, inset), add(b.at, d, -inset)], width: BAND.width, color: BAND.color })
    } else shapes.push({ kind: 'stroke', points: [a.at, b.at], width: LINK_WIDTH, color: INK })
  }
  return shapes
}

function centred(text: string, at: Point, font: FontName, size: number, color: string): Shape {
  return { kind: 'text', at: { x: at.x - textWidth(text, font, size) / 2, y: at.y }, text, font, size, color, halo: 0 }
}

function drawMarker({ line, node, at }: Marker): Shape[] {
  if (line.type === 'brt') {
    return [
      { kind: 'disc', at, radius: BRT_MARKER.outer, inner: 0, color: INK },
      { kind: 'disc', at, radius: BRT_MARKER.inner, inner: 0, color: WHITE }
    ]
  }
  const shapes: Shape[] = [
    { kind: 'disc', at, radius: RAIL_MARKER.outer, inner: 0, color: line.color },
    { kind: 'disc', at, radius: RAIL_MARKER.inner, inner: 0, color: WHITE }
  ]
  const number = line.numbers[node]
  if (number) {
    if (line.code) shapes.push(centred(line.code, { x: at.x, y: at.y - MARKER_TEXT.codeUp }, 'narrow-bold', MARKER_TEXT.code, INK))
    shapes.push(centred(number, { x: at.x, y: at.y + (line.code ? MARKER_TEXT.numberDown : MARKER_TEXT.number * CAP_HEIGHT / 2) }, 'narrow-bold', MARKER_TEXT.number, INK))
  } else if (line.code) {
    shapes.push(centred(line.code, { x: at.x, y: at.y + MARKER_TEXT.number * CAP_HEIGHT / 2 }, 'narrow-bold', MARKER_TEXT.number, INK))
  }
  return shapes
}

/** Line badges past each terminus, side by side where several lines end together. */
function drawBadges(doc: MapDoc, byId: Map<string, LineLayout>, taken: Box[]): Shape[] {
  const ends = new Map<string, { line: Line, at: Point, out: Point }[]>()
  for (const line of doc.lines) {
    const { stops } = byId.get(line.id)!
    if (line.badges === 'none' || !line.code || line.path[0] === line.path[line.path.length - 1]) continue
    const [first, last] = [stops[0], stops[stops.length - 1]]
    for (const [stop, sign, end] of [[first, -1, 'start'], [last, 1, 'end']] as const) {
      if (line.badges !== 'both' && line.badges !== end) continue
      const out = { x: stop.direction.x * sign, y: stop.direction.y * sign }
      const key = `${stop.node}:${out.x.toFixed(2)},${out.y.toFixed(2)}`
      if (!ends.has(key)) ends.set(key, [])
      ends.get(key)!.push({ line, at: stop.at, out })
    }
  }
  const shapes: Shape[] = []
  for (const group of ends.values()) {
    const { out } = group[0]
    const sideways = Math.abs(out.x) > 0.5 ? { x: 0, y: 1 } : { x: 1, y: 0 }
    group.sort((a, b) => dot(a.at, sideways) - dot(b.at, sideways))
    const size = (l: Line) => l.type === 'rail'
      ? { w: RAIL_BADGE.radius * 2, h: RAIL_BADGE.radius * 2 }
      : { w: Math.max(BRT_BADGE.width, textWidth(l.code, 'bold', BRT_BADGE.text) + 40), h: BRT_BADGE.height }
    const extent = (l: Line) => sideways.x ? size(l).w : size(l).h
    const gap = 8
    const total = group.reduce((s, g) => s + extent(g.line) + gap, -gap)
    const middle = group.reduce((p, g) => add(p, g.at, 1 / group.length), { x: 0, y: 0 })
    let along = -total / 2
    const placed = group.map(({ line }) => {
      const { w, h } = size(line)
      const reach = RAIL_MARKER.outer + RAIL_BADGE.gap + (Math.abs(out.x) * w + Math.abs(out.y) * h) / 2
      const at = add(add(middle, out, reach), sideways, along + extent(line) / 2)
      along += extent(line) + gap
      return { line, at, w, h }
    })
    // Slide the whole group outward until it clears every label.
    let push = 0
    const hits = () => placed.some(({ at, w, h }) => taken.some(b =>
      at.x + out.x * push - w / 2 < b.maxX + 6 && at.x + out.x * push + w / 2 > b.minX - 6
      && at.y + out.y * push - h / 2 < b.maxY + 6 && at.y + out.y * push + h / 2 > b.minY - 6))
    while (hits() && push < 800) push += 10
    for (const { line, at, w, h } of placed) {
      const c = add(at, out, push)
      taken.push({ minX: c.x - w / 2, maxX: c.x + w / 2, minY: c.y - h / 2, maxY: c.y + h / 2 })
      if (line.type === 'rail') {
        const short = line.code.length < 2
        let text = short ? RAIL_BADGE.text : RAIL_BADGE.narrowText
        const font = short ? 'bold' : 'narrow-bold'
        text = Math.min(text, text * 58 / textWidth(line.code, font, text))
        shapes.push(
          { kind: 'disc', at: c, radius: RAIL_BADGE.radius, inner: 0, color: WHITE },
          { kind: 'disc', at: c, radius: RAIL_BADGE.radius, inner: RAIL_BADGE.radius - RAIL_BADGE.ring, color: line.color },
          centred(line.code, { x: c.x, y: c.y + text * CAP_HEIGHT / 2 }, font, text, INK)
        )
      } else {
        const half = (w - h) / 2
        shapes.push(
          { kind: 'stroke', points: [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }], width: h, color: line.color },
          centred(line.code, { x: c.x, y: c.y + BRT_BADGE.text * CAP_HEIGHT / 2 }, 'bold', BRT_BADGE.text, textOn(line.color))
        )
      }
    }
  }
  return shapes
}

/** Same luma cut-off as getForegroundColor in apps/web. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 186 ? INK : WHITE
}

function boundsOf(shapes: Shape[]): Scene['bounds'] {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
  const cover = (p: Point, rx: number, ry = rx) => {
    minX = Math.min(minX, p.x - rx)
    maxX = Math.max(maxX, p.x + rx)
    minY = Math.min(minY, p.y - ry)
    maxY = Math.max(maxY, p.y + ry)
  }
  for (const s of shapes) {
    if (s.kind === 'stroke') for (const p of s.points) cover(p, s.width / 2)
    else if (s.kind === 'disc') cover(s.at, s.radius)
    else {
      cover(s.at, s.halo, s.size)
      cover({ x: s.at.x + textWidth(s.text, s.font, s.size), y: s.at.y }, s.halo, s.size)
    }
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY }
}
