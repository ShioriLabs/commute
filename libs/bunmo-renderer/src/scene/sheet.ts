import { dashes } from '../layout/sections'
import { ICON_NAMES, isRail, type Line, type MapDoc, type Point } from '../model/types'
import type { Bounds, Shape } from './build-scene'
import { drawArea, drawIcon, roundOutline } from './decor'
import { plannedAt, type MapGeometry } from './geometry'
import { arrowMarker, closedMarker, drawBadge, drawMarker, expressDashes, pale, trackEdge, trackFill } from './markers'
import { BAND, BRT_BADGE, ICON_LABELS, INK, LINE, LINK_WIDTH, LOOSE_MARKER, PLANNED, RAIL_BADGE, SHEET, WHITE } from './style'
import { CAP_HEIGHT, textWidth } from './text'

/** One row: a sample drawn around the origin, and what it means. */
interface Entry { sample: Shape[], text: string }
interface Group { title: string, entries: Entry[] }

const ORIGIN: Point = { x: 0, y: 0 }

function placed(shape: Shape, to: Point, scale = 1): Shape {
  const at = (p: Point) => ({ x: to.x + p.x * scale, y: to.y + p.y * scale })
  if (shape.kind === 'stroke') return { ...shape, points: shape.points.map(at), width: shape.width * scale }
  if (shape.kind === 'fill') return { ...shape, points: shape.points.map(at), ...shape.holes && { holes: shape.holes.map(h => h.map(at)) }, radius: shape.radius * scale }
  if (shape.kind === 'disc') return { ...shape, at: at(shape.at), radius: shape.radius * scale, inner: shape.inner * scale }
  return { ...shape, at: at(shape.at), size: shape.size * scale, halo: shape.halo * scale }
}

const across = (half: number): Point[] => [{ x: -half, y: 0 }, { x: half, y: 0 }]

/** Each line once, without its branches. */
function lineEntries(lines: Line[]): Entry[] {
  const seen = new Set<string>()
  return lines
    .filter((l) => {
      if (l.branchOf) return false
      const key = `${l.code}|${l.name}|${l.color}`
      return !seen.has(key) && seen.add(key)
    })
    .sort((a, b) => Number(!a.code) - Number(!b.code) || a.code.localeCompare(b.code, 'en', { numeric: true }))
    .map((line) => {
      const [w, h] = isRail(line.type)
        ? [RAIL_BADGE.radius * 2, RAIL_BADGE.radius * 2]
        : [Math.max(BRT_BADGE.width, textWidth(line.code, 'bold', BRT_BADGE.text) + 40), BRT_BADGE.height]
      const scale = isRail(line.type) ? 0.68 : Math.min(1, 96 / w)
      // Pale only when the whole line is still planned.
      const planned = line.path.every(id => plannedAt(line, id))
      // Long enough for high-speed track to show its dashes.
      const bare = across(line.type === 'highspeed' ? 46 : 35)
      const badge: Shape[] = line.code
        ? drawBadge({ line, code: line.code, node: planned ? line.path[0] : '', at: ORIGIN, w, h })
        : planned
          ? [{ kind: 'stroke', points: bare, width: LINE[line.type].width, color: pale(line.color) }]
          : [...trackEdge(line, bare), ...trackFill(line, bare)]
      return { sample: badge.map(s => placed(s, ORIGIN, scale)), text: line.name.trim() || line.code }
    })
}

/** Only what the map really uses. */
function symbolEntries(doc: MapDoc, { markers, loose }: MapGeometry, shapes: Shape[]): Entry[] {
  const entries: Entry[] = []
  const strokes = shapes.filter(s => s.kind === 'stroke')
  const sections = (style: string) => doc.lines.find(l => Object.values(l.sections).includes(style as 'planned'))
  const marker = (type: Line['type']) => {
    const open = markers.filter(m => m.line.type === type && !m.planned && !m.closed && (isRail(type) || !m.line.oneWay[m.node]))
    return open.find(m => m.line.numbers[m.node]) ?? open[0]
  }
  const [rail, brt, bus] = [marker('rail'), marker('brt'), marker('bus')]
  const halte = brt ?? bus
  if (rail) entries.push({ sample: drawMarker({ ...rail, at: ORIGIN }), text: rail.line.numbers[rail.node] ? 'Rail station and its number' : 'Rail station' })
  const [local, highspeed] = [marker('local'), marker('highspeed')]
  if (local) entries.push({ sample: drawMarker({ ...local, at: ORIGIN }), text: 'Local train station' })
  if (highspeed) entries.push({ sample: drawMarker({ ...highspeed, at: ORIGIN }), text: 'High-speed rail station' })
  if (halte) entries.push({ sample: drawMarker({ ...halte, at: ORIGIN }), text: !bus ? 'BRT station' : brt ? 'BRT station or bus stop' : 'Bus stop' })
  if (markers.some(m => !isRail(m.line.type) && !m.planned && !m.closed && m.line.oneWay[m.node])) entries.push({ sample: arrowMarker(ORIGIN, { x: 1, y: 0 }, INK), text: 'Stops this way only' })
  if (markers.some(m => m.closed) || loose.some(l => doc.nodes[l.node].station!.closed)) entries.push({ sample: closedMarker(ORIGIN, 'rail'), text: 'Closed station' })
  const pair = (from: Shape[], bar: Shape) => [bar, ...across(30).flatMap(p => from.map(s => placed(s, p)))]
  const train = rail ?? local ?? highspeed
  if (train && strokes.some(s => s.color === BAND.color && s.width === BAND.width)) {
    entries.push({ sample: pair(drawMarker({ ...train, at: ORIGIN }), { kind: 'stroke', points: across(22), width: BAND.width, color: BAND.color }), text: 'Rail lines sharing a station' })
  }
  const stop = halte ?? train
  if (stop && strokes.some(s => s.color === INK && s.width === LINK_WIDTH)) {
    entries.push({ sample: pair(drawMarker({ ...stop, at: ORIGIN }), { kind: 'stroke', points: across(30), width: LINK_WIDTH, color: INK }), text: 'Interchange' })
  }
  if (doc.areas.some(a => a.kind === 'connection')) {
    const points = [[-80, -48], [80, -48], [80, 48], [-80, 48]].map(([x, y]) => ({ x, y }))
    entries.push({ sample: drawArea({ id: '', kind: 'connection', points, width: 0 }, roundOutline(points, 30, true)).map(s => placed(s, ORIGIN, 0.6)), text: 'Connection outside the station' })
  }
  const express = sections('express')
  if (express) {
    entries.push({
      sample: [...trackEdge(express, across(46)), ...trackFill(express, across(46)), ...expressDashes(express, across(46))],
      text: 'Express section'
    })
  }
  const planned = sections('planned')
  if (planned) entries.push({ sample: dashes(across(52), PLANNED.on * 0.7, PLANNED.off).map(points => ({ kind: 'stroke', points, width: LINE[planned.type].width, color: pale(planned.color), flat: true })), text: 'Planned' })
  const unopened = markers.find(m => m.planned && m.running)
  if (unopened) entries.push({ sample: [...trackEdge(unopened.line, across(46)), ...trackFill(unopened.line, across(46)), ...drawMarker({ ...unopened, at: ORIGIN, direction: { x: 1, y: 0 } })], text: 'Station not open yet' })
  if (loose.some(l => !doc.nodes[l.node].station!.closed)) entries.push({ sample: [{ kind: 'disc', at: ORIGIN, radius: LOOSE_MARKER.radius, inner: 0, color: LOOSE_MARKER.color }], text: 'Station without a line' })
  for (const icon of ICON_NAMES) {
    if (doc.icons.some(i => i.icon === icon)) entries.push({ sample: drawIcon({ id: '', ...ORIGIN, icon }), text: ICON_LABELS[icon] })
  }
  return entries
}

type Row = { heading: string } | Entry | null

/** Every group from the top of its own column. Where one runs on, it lines up under the heading. */
function apart(groups: Group[], height: number): Row[][] {
  return groups.flatMap(({ title, entries }) => {
    const columns: Row[][] = []
    for (let i = 0; i < entries.length; i += height - 1) columns.push([i ? null : { heading: title }, ...entries.slice(i, i + height - 1)])
    return columns
  })
}

/** Fills columns top to bottom. A heading never ends up alone, and an empty row never starts a column. */
function together(groups: Group[], height: number): Row[][] {
  const columns: Row[][] = [[]]
  for (const { title, entries } of groups) {
    entries.forEach((entry, i) => {
      let column = columns[columns.length - 1]
      const rows: Row[] = i ? [entry] : [...column.length ? [null] : [], { heading: title }, entry]
      if (column.length && column.length + rows.length > height) {
        column = []
        columns.push(column)
        if (rows[0] === null) rows.shift()
      }
      column.push(...rows)
    })
  }
  return columns
}

/** The bar and panel above and below the map. `drawn` is what the map takes up. */
export function drawSheet(doc: MapDoc, geometry: MapGeometry, map: Shape[], drawn: Bounds): { shapes: Shape[], page: Bounds } {
  const groups: Group[] = [
    { title: 'Rail', entries: lineEntries(doc.lines.filter(l => isRail(l.type))) },
    { title: 'Bus', entries: lineEntries(doc.lines.filter(l => !isRail(l.type))) },
    { title: 'Legend', entries: symbolEntries(doc, geometry, map) }
  ].filter(g => g.entries.length)
  const scale = Math.max(1, Math.sqrt((drawn.maxX - drawn.minX) * (drawn.maxY - drawn.minY)) / SHEET.grows)
  const [margin, pad, row, sample, middle, text, heading, gap] = [SHEET.margin, SHEET.pad, SHEET.row, SHEET.sample, SHEET.middle, SHEET.text, SHEET.heading, SHEET.gap].map(size => size * scale)

  const wide = Math.max(0, ...groups.flatMap(g => [textWidth(g.title, 'narrow-bold', heading) - sample, ...g.entries.map(e => textWidth(e.text, 'narrow', text))])) + sample
  const width = Math.max(drawn.maxX - drawn.minX + margin * 2, wide + pad * 2, 1000)
  const left = (drawn.minX + drawn.maxX) / 2 - width / 2
  const right = left + width
  const room = width - pad * 2
  const fits = Math.max(1, Math.floor((room + gap) / (wide + gap)))
  const arrange = groups.length <= fits ? apart : together
  let height = 2
  while (arrange(groups, height).length > fits) height++
  // One row more beats a single line left over in the next column.
  if (arrange === apart && apart(groups, height).some(c => c.length === 2 && c[0] === null)) height++
  const columns = groups.length ? arrange(groups, height) : []

  const box = (top: number, bottom: number, color: string): Shape =>
    ({ kind: 'fill', points: [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }], radius: 0, color })
  const fitted = (value: string, size: number, font: 'narrow' | 'narrow-bold') => Math.min(size, size * room / Math.max(1, textWidth(value, font, size)))

  const title = doc.sheet.title.trim() || doc.name.trim()
  const subtitle = doc.sheet.subtitle.trim()
  const titleSize = Math.max(SHEET.title.least, Math.min(SHEET.title.most * scale, width * 0.05))
  const mapTop = drawn.minY - margin
  const shapes: Shape[] = []
  let top = mapTop
  if (title || subtitle) {
    const lines = [
      ...title ? [{ text: title, font: 'narrow-bold' as const, size: fitted(title, titleSize, 'narrow-bold'), color: WHITE }] : [],
      ...subtitle ? [{ text: subtitle, font: 'narrow' as const, size: fitted(subtitle, titleSize * 0.45, 'narrow'), color: SHEET.subtitle }] : []
    ]
    const space = titleSize * 0.3
    const inner = lines.reduce((sum, l) => sum + l.size * CAP_HEIGHT, 0) + space * (lines.length - 1)
    top = mapTop - inner - titleSize * 1.1
    shapes.push(box(top, mapTop, SHEET.bar))
    let y = top + titleSize * 0.55
    for (const l of lines) {
      y += l.size * CAP_HEIGHT
      shapes.push({ kind: 'text', at: { x: left + pad, y }, text: l.text, font: l.font, size: l.size, color: l.color, halo: 0 })
      y += space
    }
  }

  const mapBottom = drawn.maxY + margin
  let bottom = mapBottom
  if (columns.length) {
    bottom = mapBottom + pad * 1.4 + Math.max(...columns.map(c => c.length)) * row
    shapes.push(box(mapBottom, bottom, SHEET.panel))
    columns.forEach((column, i) => column.forEach((entry, j) => {
      if (!entry) return
      const at = { x: left + pad + i * (wide + gap), y: mapBottom + pad * 0.7 + (j + 0.5) * row }
      const write = (value: string, x: number, font: 'narrow' | 'narrow-bold', size: number) =>
        shapes.push({ kind: 'text', at: { x, y: at.y + size * CAP_HEIGHT / 2 }, text: value, font, size, color: INK, halo: 0 })
      if ('heading' in entry) {
        write(entry.heading, at.x, 'narrow-bold', heading)
        return
      }
      shapes.push(...entry.sample.map(s => placed(s, { x: at.x + middle, y: at.y }, scale)))
      write(entry.text, at.x + sample, 'narrow', text)
    }))
  }
  return { shapes, page: { minX: left, minY: top, maxX: right, maxY: bottom } }
}
