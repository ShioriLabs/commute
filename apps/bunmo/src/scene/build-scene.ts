import { layoutLabel } from '../layout/labels'
import { placeBeside } from '../layout/beside'
import { createObstacles, type Rect } from '../layout/obstacles'
import { cutAtNodes, dashes } from '../layout/sections'
import type { LineLayout } from '../layout/offsets'
import { add, dist, dot, sub, unit } from '../layout/path'
import { segmentKey, type Line, type MapDoc, type Point, type TextStyle } from '../model/types'
import { areaOutline, drawArea, drawIcon, drawText, layoutMapText } from './decor'
import { addTrack, layoutMap, placeBadges, plannedAt, type MapGeometry, type Marker, type PlacedBadge } from './geometry'
import { ARROW_MARKER, BAND, BESIDE, BRT_BADGE, BRT_MARKER, EXPRESS, HALO, INK, LINE, LINK_WIDTH, LOOSE_MARKER, MARKER_TEXT, PLANNED, RAIL_BADGE, RAIL_MARKER, WHITE } from './style'
import { CAP_HEIGHT, textWidth, type FontName } from './text'

/** Everything the renderer draws, in painting order. */
export type Shape =
  /** Round ends, or square ones when `flat`. */
  | { kind: 'stroke', points: Point[], width: number, color: string, flat?: boolean }
  /** A polygon grown by `radius`, which also rounds its corners. */
  | { kind: 'fill', points: Point[], holes?: Point[][], radius: number, color: string }
  /** A disc, or a ring when `inner` is above zero. */
  | { kind: 'disc', at: Point, radius: number, inner: number, color: string }
  /** `at` is the left end of the baseline; `angle` turns the text around it. */
  | { kind: 'text', at: Point, text: string, font: FontName, size: number, color: string, halo: number, angle?: number }

export interface Scene extends MapGeometry {
  shapes: Shape[]
  /** How many of the first shapes lie under the editor's grid. */
  ground: number
  labels: { node: string, rect: Rect }[]
  areas: { id: string, outline: Point[] }[]
  texts: { id: string, rect: Rect }[]
  bounds: { minX: number, minY: number, maxX: number, maxY: number } | null
}

export function buildScene(doc: MapDoc): Scene {
  const geometry = layoutMap(doc)
  const { corridors, lines, markers, byNode, loose, spots, links } = geometry
  const byId = new Map(lines.map(l => [l.id, l]))
  const shapes: Shape[] = []

  const areas = doc.areas.map(area => ({ id: area.id, outline: areaOutline(area) }))
  for (const over of [false, true]) {
    doc.areas.forEach((area, i) => {
      if ((area.kind === 'connection') === over) shapes.push(...drawArea(area, areas[i].outline))
    })
  }
  const ground = shapes.length
  const underTrack = (style: TextStyle) => style === 'district' || style === 'water'
  for (const t of doc.texts) if (underTrack(t.style)) shapes.push(...drawText(t))

  const runs = new Map(doc.lines.map(l => [l.id, runsOf(l, byId.get(l.id)!)]))
  for (const line of doc.lines) {
    for (const run of runs.get(line.id)!) {
      if (run.style !== 'planned') continue
      for (const points of dashes(run.points, PLANNED.on, PLANNED.off)) {
        shapes.push({ kind: 'stroke', points, width: LINE[line.type].width, color: pale(line.color), flat: true })
      }
    }
  }
  for (const marker of markers) if (marker.planned) shapes.push(...drawMarker(marker))
  for (const type of ['brt', 'rail'] as const) {
    for (const line of doc.lines) {
      if (line.type !== type) continue
      for (const { points, style, express } of runs.get(line.id)!) {
        if (style === 'planned') continue
        // Outline then colour, line by line: a crossing line cuts the ones below.
        shapes.push({ kind: 'stroke', points, width: LINE[type].outline, color: WHITE })
        shapes.push({ kind: 'stroke', points, width: LINE[type].width, color: line.color })
        for (const stretch of express) {
          for (const dash of dashes(stretch, EXPRESS.on, EXPRESS.off)) shapes.push({ kind: 'stroke', points: dash, width: EXPRESS.width, color: WHITE, flat: true })
        }
      }
    }
  }

  for (const { points } of links) shapes.push({ kind: 'stroke', points, width: LINK_WIDTH, color: INK })
  for (const group of byNode.values()) shapes.push(...joinMarkers(group.filter(m => !m.planned)))
  for (const { at } of loose) shapes.push({ kind: 'disc', at, radius: LOOSE_MARKER.radius, inner: 0, color: LOOSE_MARKER.color })
  for (const marker of markers) if (!marker.planned) shapes.push(...drawMarker(marker))

  const labels: Scene['labels'] = []
  const names = createObstacles()
  for (const [node, [{ at }]] of spots) {
    const station = doc.nodes[node].station!
    const color = byNode.get(node)?.every(m => m.planned) ? PLANNED.text : INK
    const label = layoutLabel(station, byNode.get(node) ?? [], at)
    if (!label) continue
    names.rect(label.rect)
    labels.push({ node, rect: label.rect })
    for (const row of label.rows) {
      shapes.push({ kind: 'text', at: row.at, text: row.text, font: 'narrow', size: label.size, color, halo: HALO, ...label.angle && { angle: label.angle } })
    }
  }
  const badges = placeBadges(doc, geometry, names)
  for (const badge of badges) shapes.push(...drawBadge(badge))

  if (doc.lines.some(l => l.beside)) {
    const obstacles = createObstacles()
    addTrack(obstacles, geometry, doc)
    for (const { rect } of labels) obstacles.rect({ ...rect, width: rect.width + 12, height: rect.height + 12 })
    for (const { at, w, h } of badges) obstacles.rect({ at, along: { x: 1, y: 0 }, width: w + 12, height: h + 12 })
    for (const { at, angle, text, line } of placeBeside(doc, corridors, obstacles)) {
      shapes.push({ kind: 'text', at, text, font: 'narrow-bold', size: BESIDE.size, color: line.color, halo: HALO, angle })
    }
  }
  for (const t of doc.texts) if (!underTrack(t.style)) shapes.push(...drawText(t))
  for (const icon of doc.icons) shapes.push(...drawIcon(icon))
  const texts = doc.texts.map(t => ({ id: t.id, rect: layoutMapText(t).rect }))
  return { ...geometry, shapes, ground, labels, areas, texts, bounds: boundsOf(shapes) }
}

interface Run { style: 'planned' | 'solid', points: Point[], express: Point[][] }

/** A line as stretches drawn in one go, with the express parts of each. */
function runsOf(line: Line, layout: LineLayout): Run[] {
  if (!Object.keys(line.sections).length) return [{ style: 'solid', points: layout.points, express: [] }]
  const styles = line.path.slice(1).map((id, i) => line.sections[segmentKey(line.path[i], id)])
  const pieces = cutAtNodes(line, layout)
  const join = (group: Point[][]) => group.flatMap((p, i) => i ? p.slice(1) : p)
  /** Neighbouring pieces that share a kind. */
  const grouped = <T>(kind: (i: number) => T) => pieces.reduce<{ kind: T, from: number, to: number }[]>((all, _, i) => {
    const last = all[all.length - 1]
    if (last && last.kind === kind(i)) last.to = i + 1
    else all.push({ kind: kind(i), from: i, to: i + 1 })
    return all
  }, [])
  const express = grouped(i => styles[i] === 'express').filter(g => g.kind)
  return grouped(i => styles[i] === 'planned').map(({ kind, from, to }) => ({
    style: kind ? 'planned' : 'solid',
    points: join(pieces.slice(from, to)),
    express: kind ? [] : express.filter(g => g.from >= from && g.to <= to).map(g => join(pieces.slice(g.from, g.to)))
  }))
}

/** The colour as it looks when faded on white. */
function pale(color: string): string {
  return '#' + [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(color.slice(i, i + 2), 16)) * PLANNED.tint).toString(16).padStart(2, '0')).join('')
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

/** A triangle pointing the way the line stops. */
function arrowMarker(at: Point, forward: Point, color: string): Shape[] {
  const { width, length, ring } = ARROW_MARKER
  const [w, l] = [width / 2 - ring, length / 2 - ring]
  const side = { x: -forward.y, y: forward.x }
  const corners = [add(add(at, forward, -l), side, w), add(at, forward, l), add(add(at, forward, -l), side, -w)]
  // The same triangle, moved in by the rounding of the white part.
  const slope = Math.hypot(w, 2 * l)
  const inscribed = 2 * w * l * 2 / (2 * slope + 2 * w)
  const centre = add(at, forward, -l + inscribed)
  const round = 1.2
  return [
    { kind: 'fill', points: corners, radius: ring, color },
    { kind: 'fill', points: corners.map(c => add(centre, sub(c, centre), 1 - round / inscribed)), radius: round, color: WHITE }
  ]
}

function drawMarker({ line, node, at, direction, planned }: Marker): Shape[] {
  const ink = planned ? PLANNED.text : INK
  if (line.type === 'brt') {
    const ring = planned ? PLANNED.ring : INK
    const way = line.oneWay[node]
    if (way) return arrowMarker(at, way === 'forward' ? direction : { x: -direction.x, y: -direction.y }, ring)
    return [
      { kind: 'disc', at, radius: BRT_MARKER.outer, inner: 0, color: ring },
      { kind: 'disc', at, radius: BRT_MARKER.inner, inner: 0, color: WHITE }
    ]
  }
  const shapes: Shape[] = [
    { kind: 'disc', at, radius: RAIL_MARKER.outer, inner: 0, color: planned ? pale(line.color) : line.color },
    { kind: 'disc', at, radius: RAIL_MARKER.inner, inner: 0, color: WHITE }
  ]
  const number = line.numbers[node]
  const fit = (text: string) => Math.min(MARKER_TEXT.number, MARKER_TEXT.number * MARKER_TEXT.widest / textWidth(text, 'narrow-bold', MARKER_TEXT.number))
  if (number) {
    if (line.code) shapes.push(centred(line.code, { x: at.x, y: at.y - MARKER_TEXT.codeUp }, 'narrow-bold', MARKER_TEXT.code, ink))
    shapes.push(centred(number, { x: at.x, y: at.y + (line.code ? MARKER_TEXT.numberDown : fit(number) * CAP_HEIGHT / 2) }, 'narrow-bold', fit(number), ink))
  } else if (line.code) {
    shapes.push(centred(line.code, { x: at.x, y: at.y + fit(line.code) * CAP_HEIGHT / 2 }, 'narrow-bold', fit(line.code), ink))
  }
  return shapes
}

function drawBadge({ line, node, at: c, w, h }: PlacedBadge): Shape[] {
  const planned = plannedAt(line, node)
  const color = planned ? pale(line.color) : line.color
  if (line.type === 'rail') {
    const short = line.code.length < 2
    let text = short ? RAIL_BADGE.text : RAIL_BADGE.narrowText
    const font = short ? 'bold' : 'narrow-bold'
    text = Math.min(text, text * 58 / textWidth(line.code, font, text))
    return [
      { kind: 'disc', at: c, radius: RAIL_BADGE.radius, inner: 0, color: WHITE },
      { kind: 'disc', at: c, radius: RAIL_BADGE.radius, inner: RAIL_BADGE.radius - RAIL_BADGE.ring, color },
      centred(line.code, { x: c.x, y: c.y + text * CAP_HEIGHT / 2 }, font, text, planned ? PLANNED.text : INK)
    ]
  }
  const half = (w - h) / 2
  return [
    { kind: 'stroke', points: [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }], width: h, color },
    centred(line.code, { x: c.x, y: c.y + BRT_BADGE.text * CAP_HEIGHT / 2 }, 'bold', BRT_BADGE.text, planned ? '#9A9A9A' : textOn(line.color))
  ]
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
    else if (s.kind === 'fill') for (const p of s.points) cover(p, s.radius)
    else if (s.kind === 'disc') cover(s.at, s.radius)
    else {
      cover(s.at, s.angle ? s.size : s.halo, s.size)
      const width = textWidth(s.text, s.font, s.size)
      const angle = s.angle ?? 0
      cover({ x: s.at.x + width * Math.cos(angle), y: s.at.y + width * Math.sin(angle) }, s.angle ? s.size : s.halo, s.size)
    }
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY }
}
