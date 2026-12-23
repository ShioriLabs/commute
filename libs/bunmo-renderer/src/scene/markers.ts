import { add, sub } from '../layout/path'
import { dashes } from '../layout/sections'
import { isRail, type Line, type LineType, type Point } from '../model/types'
import type { Shape } from './build-scene'
import { plannedAt, type Marker, type PlacedBadge } from './geometry'
import { edgeOf } from './pale'
import { ARROW_MARKER, BRT_BADGE, BRT_MARKER, CLOSED_MARKER, EDGE, EXPRESS, HIGHSPEED, HIGHSPEED_MARKER, INK, LINE, LOCAL_MARKER, MARKER_TEXT, PLANNED, RAIL_BADGE, RAIL_MARKER, WHITE } from './style'
import { CAP_HEIGHT, textWidth, type FontName } from './text'

/** The colour as it looks when faded on white. */
export function pale(own: string): string {
  const color = edgeOf(own) ?? own
  return '#' + [1, 3, 5].map(i => Math.round(255 - (255 - parseInt(color.slice(i, i + 2), 16)) * PLANNED.tint).toString(16).padStart(2, '0')).join('')
}

export function centred(text: string, at: Point, font: FontName, size: number, color: string): Shape {
  return { kind: 'text', at: { x: at.x - textWidth(text, font, size) / 2, y: at.y }, text, font, size, color, halo: 0 }
}

/** A triangle pointing the way the line stops. */
export function arrowMarker(at: Point, forward: Point, color: string): Shape[] {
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

export function closedMarker(at: Point, type: LineType): Shape[] {
  const { brt, outer, inner, arm, stroke, ring, cross } = CLOSED_MARKER
  const k = isRail(type) ? 1 : brt
  const reach = arm * k * Math.SQRT1_2
  return [
    { kind: 'disc', at, radius: outer * k, inner: 0, color: ring },
    { kind: 'disc', at, radius: inner * k, inner: 0, color: WHITE },
    ...[1, -1].map((s): Shape => ({
      kind: 'stroke', points: [add(at, { x: -reach, y: -reach * s }), add(at, { x: reach, y: reach * s })], width: stroke * k, color: cross, flat: true
    }))
  ]
}

/** Lets what's below show through. Discs stacked on each other become rings, so they don't add up. */
function faded(shapes: Shape[]): Shape[] {
  const alpha = Math.round(PLANNED.fade * 255).toString(16)
  return shapes.map((s, i) => {
    const next = shapes[i + 1]
    return { ...s, color: s.color + alpha, ...s.kind === 'disc' && next?.kind === 'disc' && { inner: next.radius } }
  })
}

export function drawMarker(marker: Marker): Shape[] {
  const { line, node, at, direction, planned, running, closed } = marker
  if (closed) return closedMarker(at, line.type)
  if (planned && running && line.type === 'rail') return faded(drawMarker({ ...marker, planned: false }))
  const ink = planned ? PLANNED.text : INK
  if (!isRail(line.type)) {
    const ring = planned ? PLANNED.ring : INK
    const way = line.oneWay[node]
    if (way) return arrowMarker(at, way === 'forward' ? direction : { x: -direction.x, y: -direction.y }, ring)
    return [
      { kind: 'disc', at, radius: BRT_MARKER.outer, inner: 0, color: ring },
      { kind: 'disc', at, radius: BRT_MARKER.inner, inner: 0, color: WHITE }
    ]
  }
  const number = line.numbers[node]
  const color = planned ? pale(line.color) : line.color
  const edge = planned ? null : edgeOf(line.color)
  if (line.type === 'highspeed' && !number) {
    return [
      { kind: 'disc', at, radius: HIGHSPEED_MARKER.outer, inner: 0, color: planned ? PLANNED.ring : INK },
      { kind: 'disc', at, radius: HIGHSPEED_MARKER.inner, inner: 0, color: WHITE }
    ]
  }
  const square = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([x, y]) => add(at, { x, y }, LOCAL_MARKER.half))
  const shapes: Shape[] = line.type === 'local'
    ? [
        { kind: 'fill', points: square, radius: LOCAL_MARKER.outer, color: edge ?? color },
        ...edge ? [{ kind: 'fill' as const, points: square, radius: LOCAL_MARKER.outer - EDGE.ring, color }] : [],
        { kind: 'fill', points: square, radius: LOCAL_MARKER.inner, color: WHITE }
      ]
    : [
        { kind: 'disc', at, radius: RAIL_MARKER.outer, inner: 0, color: edge ?? color },
        ...edge ? [{ kind: 'disc' as const, at, radius: RAIL_MARKER.outer - EDGE.ring, inner: 0, color }] : [],
        { kind: 'disc', at, radius: RAIL_MARKER.inner, inner: 0, color: WHITE }
      ]
  const fit = (text: string) => Math.min(MARKER_TEXT.number, MARKER_TEXT.number * MARKER_TEXT.widest / textWidth(text, 'narrow-bold', MARKER_TEXT.number))
  if (number) {
    if (line.code) shapes.push(centred(line.code, { x: at.x, y: at.y - MARKER_TEXT.codeUp }, 'narrow-bold', MARKER_TEXT.code, ink))
    shapes.push(centred(number, { x: at.x, y: at.y + (line.code ? MARKER_TEXT.numberDown : fit(number) * CAP_HEIGHT / 2) }, 'narrow-bold', fit(number), ink))
  } else if (line.code) {
    shapes.push(centred(line.code, { x: at.x, y: at.y + fit(line.code) * CAP_HEIGHT / 2 }, 'narrow-bold', fit(line.code), ink))
  }
  return shapes
}

export function drawBadge({ line, code, node, at: c, w, h }: PlacedBadge): Shape[] {
  const planned = plannedAt(line, node)
  const color = planned ? pale(line.color) : line.color
  const edge = planned ? null : edgeOf(line.color)
  if (isRail(line.type)) {
    const short = code.length < 2
    let text = short ? RAIL_BADGE.text : RAIL_BADGE.narrowText
    const font = short ? 'bold' : 'narrow-bold'
    text = Math.min(text, text * 58 / textWidth(code, font, text))
    return [
      { kind: 'disc', at: c, radius: RAIL_BADGE.radius, inner: 0, color: WHITE },
      { kind: 'disc', at: c, radius: RAIL_BADGE.radius, inner: RAIL_BADGE.radius - RAIL_BADGE.ring, color: edge ?? color },
      ...edge ? [{ kind: 'disc' as const, at: c, radius: RAIL_BADGE.radius - EDGE.badge, inner: RAIL_BADGE.radius - RAIL_BADGE.ring + EDGE.badge, color }] : [],
      centred(code, { x: c.x, y: c.y + text * CAP_HEIGHT / 2 }, font, text, planned ? PLANNED.text : INK)
    ]
  }
  const half = (w - h) / 2
  const pill = [{ x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }]
  return [
    { kind: 'stroke', points: pill, width: h, color: edge ?? color },
    ...edge ? [{ kind: 'stroke' as const, points: pill, width: h - EDGE.badge * 2, color }] : [],
    centred(code, { x: c.x, y: c.y + BRT_BADGE.text * CAP_HEIGHT / 2 }, 'bold', BRT_BADGE.text, planned ? '#9A9A9A' : textOn(line.color))
  ]
}

/** Same luma cut-off as getForegroundColor in apps/web. */
export function textOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
  return 0.299 * r + 0.587 * g + 0.114 * b > 186 ? INK : WHITE
}

/** What goes over a line's own colour: the dashes inside high-speed track. */
function trackCore({ type, color: own }: Track, points: Point[]): Shape[] {
  if (type !== 'highspeed') return []
  const { on, off } = HIGHSPEED
  const edge = edgeOf(own)
  const { width, color } = edge ? { width: EDGE.dash, color: edge } : HIGHSPEED
  return dashes(points, on, off).map(dash => ({ kind: 'stroke', points: dash, width, color, flat: true }))
}

type Track = Pick<Line, 'type' | 'color'>

export function trackEdge({ type, color }: Track, points: Point[]): Shape[] {
  const edge = edgeOf(color)
  return edge ? [{ kind: 'stroke', points, width: LINE[type].width, color: edge }] : []
}

/** Goes inside `trackEdge`. */
export function trackFill(line: Track, points: Point[]): Shape[] {
  const width = LINE[line.type].width * (edgeOf(line.color) ? 1 - EDGE.track * 2 : 1)
  return [{ kind: 'stroke', points, width, color: line.color }, ...trackCore(line, points)]
}

export function expressDashes({ color }: Track, points: Point[]): Shape[] {
  return dashes(points, EXPRESS.on, EXPRESS.off).map(dash => ({ kind: 'stroke', points: dash, width: EXPRESS.width, color: edgeOf(color) ?? WHITE, flat: true }))
}
