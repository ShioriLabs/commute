import type { LabelSide, Point, Station } from '../model/types'
import type { Marker } from '../scene/build-scene'
import { BRT_MARKER, LABEL, LOOSE_MARKER, RAIL_MARKER } from '../scene/style'
import { CAP_HEIGHT, textWidth } from '../scene/text'

export interface Box { minX: number, minY: number, maxX: number, maxY: number }

export const SIDE_VECTOR: Record<LabelSide, Point> = {
  n: { x: 0, y: -1 },
  ne: { x: 1, y: -1 },
  e: { x: 1, y: 0 },
  se: { x: 1, y: 1 },
  s: { x: 0, y: 1 },
  sw: { x: -1, y: 1 },
  w: { x: -1, y: 0 },
  nw: { x: -1, y: -1 }
}

/**
 * Rows of a station's label. BRT stops lead with their corridor numbers
 * ("1-10 Tosari"); two or more take a row of their own above the name.
 */
export function labelRows(station: Station, markers: Marker[]): string[] {
  const rows = station.name.split('\n').map(r => r.trim()).filter(Boolean)
  const numbers = markers
    .filter(m => m.line.type === 'brt' && m.line.numbers[m.node])
    .map(m => `${m.line.code}-${m.line.numbers[m.node]}`)
  const unique = [...new Set(numbers)]
  if (unique.length === 1 && rows.length) return [`${unique[0]} ${rows[0]}`, ...rows.slice(1)]
  if (unique.length) return [unique.join(' '), ...rows]
  return rows
}

/** `at` is where the station sits when no line stops there. */
export function layoutLabel(station: Station, markers: Marker[], at: Point) {
  const rows = labelRows(station, markers)
  if (!rows.length) return null
  const style = LABEL[markers.some(m => m.line.type === 'rail') ? 'rail' : 'brt']
  const side = SIDE_VECTOR[station.label]
  const widths = rows.map(r => textWidth(r, 'narrow', style.size))
  const width = Math.max(...widths)
  const cap = style.size * CAP_HEIGHT
  const height = cap + (rows.length - 1) * style.leading

  const hull: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  const discs = markers.map(m => ({ at: m.at, r: m.line.type === 'rail' ? RAIL_MARKER.outer : BRT_MARKER.outer }))
  if (!discs.length) discs.push({ at, r: LOOSE_MARKER.radius })
  for (const { at: c, r } of discs) {
    hull.minX = Math.min(hull.minX, c.x - r)
    hull.maxX = Math.max(hull.maxX, c.x + r)
    hull.minY = Math.min(hull.minY, c.y - r)
    hull.maxY = Math.max(hull.maxY, c.y + r)
  }
  const diagonal = side.x !== 0 && side.y !== 0
  // On a diagonal the label tucks in towards the marker's corner.
  const gapX = diagonal ? 0 : style.gap
  const gapY = diagonal ? -4 : style.gap
  const left = side.x > 0
    ? hull.maxX + gapX
    : side.x < 0 ? hull.minX - gapX - width : (hull.minX + hull.maxX - width) / 2
  const top = side.y > 0
    ? hull.maxY + gapY
    : side.y < 0 ? hull.minY - gapY - height : (hull.minY + hull.maxY - height) / 2
  return {
    size: style.size,
    rows: rows.map((text, i) => ({
      text,
      at: {
        x: side.x > 0 ? left : side.x < 0 ? left + width - widths[i] : left + (width - widths[i]) / 2,
        y: top + cap + i * style.leading
      }
    })),
    box: { minX: left, minY: top, maxX: left + width, maxY: top + height } satisfies Box
  }
}
