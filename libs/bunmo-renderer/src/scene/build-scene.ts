import { layoutLabel, type LabelLayout } from '../layout/labels'
import { placeBeside } from '../layout/beside'
import { createObstacles, type Rect } from '../layout/obstacles'
import { awayFrom, cutAtNodes, dashes } from '../layout/sections'
import type { LineLayout } from '../layout/offsets'
import { add, dist, dot, right, sub, unit } from '../layout/path'
import { familyOf, joins, mainId } from '../model/branches'
import { isRail, segmentKey, type Line, type MapDoc, type Point, type TextStyle } from '../model/types'
import { areaOutline, drawArea, drawIcon, drawText, layoutMapText } from './decor'
import { addTrack, layoutMap, placeBadges, plannedAt, type MapGeometry, type Marker } from './geometry'
import { closedMarker, drawBadge, drawMarker, expressDashes, pale, trackEdge, trackFill } from './markers'
import { edgeOf } from './pale'
import { drawSheet } from './sheet'
import { BAND, BESIDE, HALO, INK, LINE, LINK_WIDTH, LOOSE_MARKER, PLANNED, WHITE } from './style'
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

export interface Bounds { minX: number, minY: number, maxX: number, maxY: number }

export interface Scene extends MapGeometry {
  shapes: Shape[]
  /** How many of the first shapes lie under the editor's grid. */
  ground: number
  labels: { node: string, rect: Rect }[]
  areas: { id: string, outline: Point[] }[]
  texts: { id: string, rect: Rect }[]
  /** Around everything drawn, the sheet included. */
  bounds: Bounds | null
  /** What exports show: the bounds with some room, or the sheet to its edges. */
  page: Bounds | null
}

/** Room around a map without a sheet. */
const MARGIN = 80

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
  for (const { points, planned } of links) if (planned) shapes.push({ kind: 'stroke', points, width: LINK_WIDTH, color: PLANNED.ring })
  for (const marker of markers) if (marker.planned && !marker.running) shapes.push(...drawMarker(marker))
  const merged = mergesOf(doc, byId)
  for (const rail of [false, true]) {
    for (const main of doc.lines) {
      const { type } = main
      if (isRail(type) !== rail || main.branchOf) continue
      const family = familyOf(doc, main)
      const solid = family.flatMap(l => runs.get(l.id)!.map(r => ({ ...r, id: l.id }))).filter(r => r.style !== 'planned')
      const outline = (points: Point[], id: string) => {
        let pieces = [points]
        // One that merges with this line would be cut in two there.
        for (const { at, other } of merged.get(id) ?? []) pieces = pieces.flatMap(p => awayFrom(p, at, other, (LINE[type].outline + LINE[type].width) / 2 + 1))
        for (const piece of pieces) shapes.push({ kind: 'stroke', points: piece, width: LINE[type].outline, color: WHITE })
      }
      const edge = (points: Point[]) => shapes.push(...trackEdge(main, points))
      // Branches go on in one coat, or their outline would cut the line they leave.
      if (family.length > 1) {
        for (const { points, id } of solid) outline(points, id)
        for (const { points } of solid) edge(points)
      }
      for (const { points, express, id } of solid) {
        // Outline then colour, line by line: a crossing line cuts the ones below.
        if (family.length === 1) {
          outline(points, id)
          edge(points)
        }
        shapes.push(...trackFill(main, points))
        for (const stretch of express) shapes.push(...expressDashes(main, stretch))
      }
    }
  }

  for (const { points, planned } of links) if (!planned) shapes.push({ kind: 'stroke', points, width: LINK_WIDTH, color: INK })
  for (const group of byNode.values()) shapes.push(...joinMarkers(group.filter(m => !m.planned)))
  for (const { node, at } of loose) {
    if (doc.nodes[node].station!.closed) shapes.push(...closedMarker(at, 'rail'))
    else shapes.push({ kind: 'disc', at, radius: LOOSE_MARKER.radius, inner: 0, color: LOOSE_MARKER.color })
  }
  for (const marker of markers) if (!marker.planned || marker.running) shapes.push(...drawMarker(marker))

  const labels: Scene['labels'] = []
  const names = createObstacles()
  const layouts = new Map<string, LabelLayout>()
  for (const [node, [{ at }]] of spots) {
    const station = doc.nodes[node].station!
    const color = station.planned || byNode.get(node)?.every(m => m.planned) ? PLANNED.text : INK
    const label = layoutLabel(station, byNode.get(node) ?? [], at, geometry.passing.get(node))
    if (!label) continue
    names.rect(label.rect)
    layouts.set(node, label)
    labels.push({ node, rect: label.rect })
    for (const row of label.rows) {
      shapes.push({ kind: 'text', at: row.at, text: row.text, font: 'narrow', size: label.size, color, halo: HALO, ...label.angle && { angle: label.angle } })
    }
  }
  const badges = placeBadges(doc, geometry, names, layouts)
  for (const badge of badges) shapes.push(...drawBadge(badge))

  if (doc.lines.some(l => l.beside)) {
    const obstacles = createObstacles()
    addTrack(obstacles, geometry, doc)
    for (const { rect } of labels) obstacles.rect({ ...rect, width: rect.width + 12, height: rect.height + 12 })
    for (const { at, w, h } of badges) obstacles.rect({ at, along: { x: 1, y: 0 }, width: w + 12, height: h + 12 })
    for (const { at, angle, text, line } of placeBeside(doc, corridors, obstacles)) {
      shapes.push({ kind: 'text', at, text, font: 'narrow-bold', size: BESIDE.size, color: edgeOf(line.color) ?? line.color, halo: HALO, angle })
    }
  }
  for (const line of doc.lines) {
    for (const { x, y, text, turn } of line.codes ?? []) {
      const angle = -turn * Math.PI / 180
      const along = { x: Math.cos(angle), y: Math.sin(angle) }
      const at = add(add({ x, y }, along, -textWidth(text, 'narrow-bold', BESIDE.size) / 2), right(along), BESIDE.size * CAP_HEIGHT / 2)
      shapes.push({ kind: 'text', at, text, font: 'narrow-bold', size: BESIDE.size, color: edgeOf(line.color) ?? line.color, halo: HALO, angle })
    }
  }
  for (const t of doc.texts) if (!underTrack(t.style)) shapes.push(...drawText(t))
  for (const icon of doc.icons) shapes.push(...drawIcon(icon))
  const texts = doc.texts.map(t => ({ id: t.id, rect: layoutMapText(t).rect }))
  const drawn = boundsOf(shapes)
  if (drawn && doc.sheet.shown) {
    const sheet = drawSheet(doc, geometry, shapes, drawn)
    return { ...geometry, shapes: [...shapes, ...sheet.shapes], ground, labels, areas, texts, bounds: sheet.page, page: sheet.page }
  }
  const page = drawn && { minX: drawn.minX - MARGIN, minY: drawn.minY - MARGIN, maxX: drawn.maxX + MARGIN, maxY: drawn.maxY + MARGIN }
  return { ...geometry, shapes, ground, labels, areas, texts, bounds: drawn, page }
}

/** For each line, where it merges with one outside its own family while both are in service, and the track of that one. */
function mergesOf(doc: MapDoc, byId: Map<string, LineLayout>) {
  const found = new Map<string, { at: Point, other: Point[] }[]>()
  const note = (id: string, at: Point, other: string) => found.set(id, [...found.get(id) ?? [], { at, other: byId.get(other)!.points }])
  for (const line of doc.lines) {
    const { points } = byId.get(line.id)!
    for (const [node, at] of [[line.path[0], points[0]], [line.path[line.path.length - 1], points[points.length - 1]]] as const) {
      const host = joins(doc, line, node)
      if (!host || mainId(host) === mainId(line) || plannedAt(line, node) || plannedAt(host, node)) continue
      note(line.id, at, host.id)
      note(host.id, at, line.id)
    }
  }
  return found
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
    if (!isRail(a.line.type) && !isRail(b.line.type) && dist(a.at, b.at) <= 24) continue
    const railOnly = isRail(a.line.type) && isRail(b.line.type)
    if (railOnly) {
      // Cut short of the centres so its round ends stay hidden under the discs.
      const d = unit(sub(b.at, a.at))
      const inset = Math.min(8, dist(a.at, b.at) / 2)
      shapes.push({ kind: 'stroke', points: [add(a.at, d, inset), add(b.at, d, -inset)], width: BAND.width, color: BAND.color })
    } else shapes.push({ kind: 'stroke', points: [a.at, b.at], width: LINK_WIDTH, color: INK })
  }
  return shapes
}

function boundsOf(shapes: Shape[]): Bounds | null {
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
