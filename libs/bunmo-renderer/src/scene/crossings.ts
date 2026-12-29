import { distanceToSegment } from '../layout/path'
import { mainId } from '../model/branches'
import { isRail, type MapDoc } from '../model/types'
import type { MapGeometry, Marker } from './geometry'
import { BRT_MARKER, LINE, RAIL_MARKER } from './style'

export interface Crossing { line: string, node: string, markers: Marker[] }

/** Less overlap than this only brushes the dot. */
const BRUSH = 4
const CELL = 200
const cell = (at: number) => Math.floor(at / CELL)

/** Lines drawn over the dots of stations they don't stop at. */
export function findCrossings(doc: MapDoc, { lines, markers }: Pick<MapGeometry, 'lines' | 'markers'>): Crossing[] {
  const byId = new Map(lines.map(l => [l.id, l.points]))
  const near = new Map<number, number[]>()
  const key = (x: number, y: number) => x * 1e6 + y
  markers.forEach(({ at }, i) => {
    const here = key(cell(at.x), cell(at.y))
    near.set(here, [...near.get(here) ?? [], i])
  })
  return doc.lines.flatMap((line) => {
    const points = byId.get(line.id)!
    // Lines can share one dot, so ask the line where it stops and not the dot whose it is.
    const stops = new Set(line.path.filter(id => !line.skips.includes(id)))
    // Linked stations are one interchange. A set also visits what is added along the way.
    for (const id of stops) {
      for (const { a, b } of doc.links) if (a === id || b === id) stops.add(a === id ? b : a)
    }
    const passed = new Set<number>()
    const reachOf = (m: Marker) => (isRail(m.line.type) ? RAIL_MARKER.outer : BRT_MARKER.outer) + LINE[line.type].width / 2 - BRUSH
    const most = RAIL_MARKER.outer + LINE[line.type].width / 2
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]]
      for (let x = cell(Math.min(a.x, b.x) - most); x <= cell(Math.max(a.x, b.x) + most); x++) {
        for (let y = cell(Math.min(a.y, b.y) - most); y <= cell(Math.max(a.y, b.y) + most); y++) {
          for (const m of near.get(key(x, y)) ?? []) {
            if (!passed.has(m) && distanceToSegment(markers[m].at, a, b).distance < reachOf(markers[m])) passed.add(m)
          }
        }
      }
    }
    const crossed = [...passed].sort((a, b) => a - b).map(i => markers[i]).filter(m => !stops.has(m.node) && mainId(m.line) !== mainId(line))
    return [...Map.groupBy(crossed, m => m.node)].map(([node, markers]) => ({ line: line.id, node, markers }))
  })
}
