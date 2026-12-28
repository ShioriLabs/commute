import iconPolygons from '../assets/icons.json' with { type: 'json' }
import type { Rect } from '../layout/obstacles'
import { add, dist, dot, right, roundCorner, sub, unit } from '../layout/path'
import { isRing } from '../model/decor'
import { isStrip, type Area, type MapDoc, type MapIcon, type MapText, type Point } from '../model/types'
import type { Shape } from './build-scene'
import { AREA_COLOR, AREA_RADIUS, BORDER_WIDTH, CONNECTION, ICON, TEXT, WHITE } from './style'
import { CAP_HEIGHT, textWidth } from './text'

const POLYGONS = iconPolygons as unknown as Record<string, [number, number][][][]>

/** Rounds every corner, as far as the sides beside it have room. */
export function roundOutline(points: Point[], radius: number, closed: boolean): Point[] {
  const n = points.length
  return points.flatMap((v, i) => {
    if (!closed && (i === 0 || i === n - 1)) return [v]
    const [a, b] = [points[(i + n - 1) % n], points[(i + 1) % n]]
    const cos = dot(unit(sub(v, a)), unit(sub(b, v)))
    // tan of half the turn: how far rounding reaches along each side, per unit of radius.
    const reach = Math.sqrt(Math.max(0, 1 - cos) / Math.max(1e-9, 1 + cos))
    // A corner that doubles back has no room to be round.
    if (reach < 1e-6 || reach > 1e3) return [v]
    return roundCorner(a, v, b, Math.min(radius, Math.min(dist(a, v), dist(v, b)) / 2 / reach)).points
  })
}

export const stripWidth = (area: Area) => area.kind === 'border' ? BORDER_WIDTH : area.width

export function areaOutline(area: Area): Point[] {
  if (isRing(area)) {
    const outline = roundOutline(area.points.slice(0, -1), area.radius ?? AREA_RADIUS, true)
    return [...outline, outline[0]]
  }
  return roundOutline(area.points, area.radius ?? (area.kind === 'connection' ? CONNECTION.radius : AREA_RADIUS), !isStrip(area.kind))
}

export function drawArea(area: Area, outline: Point[]): Shape[] {
  if (area.kind !== 'connection' && isStrip(area.kind)) return [{ kind: 'stroke', points: outline, width: stripWidth(area), color: AREA_COLOR[area.kind] }]
  if (area.kind !== 'connection') return [{ kind: 'fill', points: outline, radius: 0, color: AREA_COLOR[area.kind] }]
  const border = [...outline, outline[0]]
  return [
    { kind: 'fill', points: outline, radius: 0, color: WHITE },
    ...stripes(outline).map((points): Shape => ({ kind: 'stroke', points, width: CONNECTION.width, color: CONNECTION.stripe, flat: true })),
    { kind: 'stroke', points: border, width: CONNECTION.border, color: CONNECTION.color },
    { kind: 'stroke', points: border, width: CONNECTION.border - CONNECTION.line * 2, color: WHITE }
  ]
}

/** Rising lines across a polygon. They are placed from the map's origin, so stripes of touching areas meet. */
function stripes(outline: Point[]): Point[][] {
  const step = CONNECTION.every * Math.SQRT2
  const level = (p: Point) => p.x + p.y
  const levels = outline.map(level)
  const out: Point[][] = []
  for (let k = Math.ceil(Math.min(...levels) / step); k * step < Math.max(...levels); k++) {
    // Off by a hair, so a line never runs exactly through a corner.
    const c = k * step + 1e-4
    const at: number[] = []
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length]
      const [la, lb] = [level(a) - c, level(b) - c]
      if ((la < 0) !== (lb < 0)) at.push(a.x + (b.x - a.x) * la / (la - lb))
    })
    at.sort((a, b) => a - b)
    for (let i = 0; i + 1 < at.length; i += 2) out.push([{ x: at[i], y: c - at[i] }, { x: at[i + 1], y: c - at[i + 1] }])
  }
  return out
}

function styleOf(t: MapText) {
  const style = TEXT[t.style]
  const size = t.size ?? style.size
  return { ...style, font: t.font ?? style.font, size, leading: style.leading * size / style.size, color: t.color ?? style.color }
}

export function layoutMapText(t: MapText): { rect: Rect, rows: { text: string, at: Point }[] } {
  const style = styleOf(t)
  const rows = t.text.split('\n').map(r => r.trim())
  const widths = rows.map(r => textWidth(r, style.font, style.size))
  const angle = -t.turn * Math.PI / 180
  const along = { x: Math.cos(angle), y: Math.sin(angle) }
  const down = right(along)
  const cap = CAP_HEIGHT * style.size
  const height = cap + (rows.length - 1) * style.leading
  return {
    // Empty text keeps some size, or it couldn't be clicked again.
    rect: { at: { x: t.x, y: t.y }, along, width: Math.max(40, ...widths), height: height + style.size * 0.3 },
    rows: rows.map((text, i) => ({ text, at: add(add(t, along, -widths[i] / 2), down, cap + i * style.leading - height / 2) }))
  }
}

export function drawText(t: MapText): Shape[] {
  const { font, size, color, halo } = styleOf(t)
  const { rows } = layoutMapText(t)
  return rows.filter(r => r.text).map(({ text, at }) => ({ kind: 'text', at: { x: at.x, y: at.y }, text, font, size, color, halo, ...t.turn && { angle: -t.turn * Math.PI / 180 } }))
}

export const iconRect = (icon: MapIcon): Rect => ({ at: { x: icon.x, y: icon.y }, along: { x: 1, y: 0 }, width: ICON.size, height: ICON.size })

export function drawIcon(icon: MapIcon): Shape[] {
  const half = ICON.size / 2 - ICON.radius
  const place = (ring: [number, number][]) => ring.map(([x, y]) => ({ x: icon.x + x * ICON.glyph, y: icon.y + y * ICON.glyph }))
  return [
    { kind: 'fill', points: [[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, y]) => ({ x: icon.x + x, y: icon.y + y })), radius: ICON.radius, color: ICON.color },
    ...POLYGONS[icon.icon].map(([outer, ...holes]): Shape => ({ kind: 'fill', points: place(outer), holes: holes.map(place), radius: 0, color: WHITE }))
  ]
}

/** What names and line codes should stay clear of. Pale district names give way. */
export function decorObstacles(doc: MapDoc): { rect: Rect, owner: string, weight: number }[] {
  return [
    ...doc.icons.map(i => ({ rect: iconRect(i), owner: `icon:${i.id}`, weight: 40 })),
    ...doc.texts.map(t => ({ rect: layoutMapText(t).rect, owner: `text:${t.id}`, weight: t.style === 'district' ? 3 : 40 }))
  ]
}
