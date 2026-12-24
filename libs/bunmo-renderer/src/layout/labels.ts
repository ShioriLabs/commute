import { isRail, type LabelSide, type Point, type Station } from '../model/types'
import type { Marker } from '../scene/geometry'
import { BRT_MARKER, LABEL, LOOSE_MARKER, RAIL_MARKER } from '../scene/style'
import { CAP_HEIGHT, textWidth } from '../scene/text'
import type { Rect } from './obstacles'
import { add, right } from './path'

export interface LabelLayout {
  size: number
  /** 0 for upright labels. */
  angle: number
  /** The edge the rows share: -1 for left, 0 for the middle, 1 for right. */
  align: -1 | 0 | 1
  rows: { text: string, at: Point }[]
  rect: Rect
}

const LEVEL: Point = { x: 1, y: 0 }
const RISING: Point = { x: Math.SQRT1_2, y: -Math.SQRT1_2 }

export const SIDE_VECTOR: Record<Exclude<LabelSide, 'slant-n' | 'slant-s'>, Point> = {
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
  nw: { x: -1, y: -1 }
}

const ALIGN = { left: -1, center: 0, right: 1 } as const

const inOrder = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

/**
 * Rows of a station's label. BRT stops lead with their corridor numbers
 * ("1-10 Tosari"); two or more take a row of their own above the name, in order of line code,
 * and so does a single one with `numberAbove`.
 */
export function labelRows(station: Station, markers: Marker[]): string[] {
  const rows = station.name.split('\n').map(r => r.trim()).filter(Boolean)
  const numbers = markers
    .flatMap(m => [m.line, ...m.shared].map(line => ({ line, number: line.numbers[m.node] })))
    .filter(({ line, number }) => !isRail(line.type) && number)
    .map(({ line, number }) => ({ code: line.code, number }))
    .sort((a, b) => inOrder(a.code, b.code) || inOrder(a.number, b.number))
    .map(({ code, number }) => `${code}-${number}`)
  const unique = [...new Set(numbers)]
  if (unique.length && rows.length && !(station.numberAbove ?? unique.length > 1)) return [`${unique.join(' ')} ${rows[0]}`, ...rows.slice(1)]
  if (unique.length) return [unique.join(' '), ...rows]
  return rows
}

/** Passing lanes this close to the station's own are part of the same bundle. */
const BUNDLED = 60

/** `at` is where the station sits when no line stops there, and `passing` where lines go past it. */
export function layoutLabel(station: Station, markers: Marker[], at: Point, passing: Point[] = []): LabelLayout | null {
  const label = autoLabel(station, markers, at, passing)
  const { nudge } = station
  if (!label || !nudge) return label
  return { ...label, rows: label.rows.map(r => ({ ...r, at: add(r.at, nudge) })), rect: { ...label.rect, at: add(label.rect.at, nudge) } }
}

function autoLabel(station: Station, markers: Marker[], at: Point, passing: Point[]): LabelLayout | null {
  const rows = labelRows(station, markers)
  if (!rows.length) return null
  const style = LABEL[markers.some(m => isRail(m.line.type)) ? 'rail' : 'brt']
  const widths = rows.map(r => textWidth(r, 'narrow', style.size))
  const width = Math.max(...widths)
  const cap = style.size * CAP_HEIGHT
  const height = cap + (rows.length - 1) * style.leading

  const hull = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  const discs = markers.map(m => ({ at: m.at, r: isRail(m.line.type) ? RAIL_MARKER.outer : BRT_MARKER.outer }))
  if (!discs.length) discs.push({ at, r: LOOSE_MARKER.radius })
  for (const { at: c, r } of discs) {
    hull.minX = Math.min(hull.minX, c.x - r)
    hull.maxX = Math.max(hull.maxX, c.x + r)
    hull.minY = Math.min(hull.minY, c.y - r)
    hull.maxY = Math.max(hull.maxY, c.y + r)
  }
  // Above or below a bundle, the name clears the lines that don't stop as well.
  const up = station.label === 'n' || station.label === 'slant-n'
  if (up || station.label === 's' || station.label === 'slant-s') {
    for (const { x, y } of passing.toSorted((a, b) => up ? b.y - a.y : a.y - b.y)) {
      if (x < hull.minX - BUNDLED || x > hull.maxX + BUNDLED) continue
      if (up && y < hull.minY && hull.minY - y < BUNDLED) hull.minY = y - BRT_MARKER.outer
      if (!up && y > hull.maxY && y - hull.maxY < BUNDLED) hull.maxY = y + BRT_MARKER.outer
    }
  }
  if (station.label === 'slant-n' || station.label === 'slant-s') {
    // Measured on the sheet: the text's near corner sits just past the marker.
    const above = station.label === 'slant-n'
    const align = station.align ? ALIGN[station.align] : above ? -1 : 1
    const middle = (hull.minX + hull.maxX) / 2
    const corner = above ? { x: middle + 4, y: hull.minY - 12 } : { x: middle + 12, y: hull.maxY + 12 }
    const down = right(RISING)
    // Top left of the block, in its own turned frame.
    const start = above ? add(corner, down, -height) : add(corner, RISING, -width)
    return {
      size: style.size,
      angle: -Math.PI / 4,
      align,
      rows: rows.map((text, i) => ({
        text,
        at: add(add(start, RISING, (width - widths[i]) * (align + 1) / 2), down, cap + i * style.leading)
      })),
      rect: { at: add(add(start, RISING, width / 2), down, height / 2), along: RISING, width, height }
    }
  }
  const side = SIDE_VECTOR[station.label]
  const align = station.align ? ALIGN[station.align] : side.x > 0 ? -1 : side.x < 0 ? 1 : 0
  const diagonal = side.x !== 0 && side.y !== 0
  // On a diagonal the label tucks in towards the marker's corner.
  const gapX = diagonal ? 0 : style.gap
  const gapY = diagonal ? -4 : style.gap
  const left = side.x > 0
    ? hull.maxX + gapX
    : side.x < 0 ? hull.minX - gapX - width : align < 0 ? hull.minX : align > 0 ? hull.maxX - width : (hull.minX + hull.maxX - width) / 2
  const top = side.y > 0
    ? hull.maxY + gapY
    : side.y < 0 ? hull.minY - gapY - height : (hull.minY + hull.maxY - height) / 2
  return {
    size: style.size,
    angle: 0,
    align,
    rows: rows.map((text, i) => ({
      text,
      at: {
        x: left + (width - widths[i]) * (align + 1) / 2,
        y: top + cap + i * style.leading
      }
    })),
    rect: { at: { x: left + width / 2, y: top + height / 2 }, along: LEVEL, width, height }
  }
}
