import { distanceToSegment } from '../layout/path'
import { mainId } from '../model/branches'
import { isRail, type MapDoc } from '../model/types'
import type { MapGeometry, Marker } from './geometry'
import { BRT_MARKER, LINE, RAIL_MARKER } from './style'

export interface Crossing { line: string, node: string, markers: Marker[] }

/** Less overlap than this only brushes the dot. */
const BRUSH = 4

/** Lines drawn over the dots of stations they don't stop at. */
export function findCrossings(doc: MapDoc, { lines, markers }: Pick<MapGeometry, 'lines' | 'markers'>): Crossing[] {
  const byId = new Map(lines.map(l => [l.id, l.points]))
  return doc.lines.flatMap((line) => {
    const points = byId.get(line.id)!
    // Lines can share one dot, so ask the line where it stops and not the dot whose it is.
    const stops = new Set(line.path.filter(id => !line.skips.includes(id)))
    // Linked stations are one interchange. A set also visits what is added along the way.
    for (const id of stops) {
      for (const { a, b } of doc.links) if (a === id || b === id) stops.add(a === id ? b : a)
    }
    const crossed = markers.filter((m) => {
      if (stops.has(m.node) || mainId(m.line) === mainId(line)) return false
      const reach = (isRail(m.line.type) ? RAIL_MARKER.outer : BRT_MARKER.outer) + LINE[line.type].width / 2 - BRUSH
      const { x, y } = m.at
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]
        const b = points[i]
        // Most track is nowhere near, and this is far quicker than measuring.
        if ((a.x < x - reach && b.x < x - reach) || (a.x > x + reach && b.x > x + reach)) continue
        if ((a.y < y - reach && b.y < y - reach) || (a.y > y + reach && b.y > y + reach)) continue
        if (distanceToSegment(m.at, a, b).distance < reach) return true
      }
      return false
    })
    return [...Map.groupBy(crossed, m => m.node)].map(([node, markers]) => ({ line: line.id, node, markers }))
  })
}
