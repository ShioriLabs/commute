import { cross, dist, dot, roundCorner, sub, unit } from '../layout/path'
import { isClosed } from '../model/branches'
import { bendBetween } from '../model/edit'
import { isRail, type Point } from '../model/types'
import type { Marker } from './geometry'
import { LINK_RADIUS } from './style'

/** Where a bar can start. A station without lines has no marker. */
type Spot = { at: Point } & Partial<Pick<Marker, 'node' | 'direction' | 'line'>>

/** Closer than this there's no room for a corner. */
const NO_CORNER = 90
/** What it costs to leave a stop along its own track, in units of length. */
const ALONG = 600
const PREFER = { corner: 0, diagonalCorner: 60, shallow: 30 }

/** How much a bar hides the track of the stop it leaves. Nothing past the end of a line. */
function hides({ node, direction, line }: Spot, way: Point): number {
  if (!direction || !line) return 0
  const along = dot(unit(direction), way)
  const { path } = line
  if (!isClosed(line) && node === path[along > 0 ? path.length - 1 : 0]) return 0
  return Math.abs(along) ** 3 * ALONG
}

/** Where a bar could turn between two points: square first, then square but diagonal, then the 45 degree bend of a line. */
function turns(a: Point, b: Point): { at: Point | null, cost: number }[] {
  const shallow = bendBetween(a, b, false)
  if (dist(a, b) <= NO_CORNER) return [{ at: shallow, cost: 0 }]
  const d = sub(b, a)
  if (Math.abs(d.x) < 1 || Math.abs(d.y) < 1) return [{ at: null, cost: 0 }]
  const [p, q] = [(d.x + d.y) / 2, (d.x - d.y) / 2]
  return [
    { at: { x: b.x, y: a.y }, cost: PREFER.corner },
    { at: { x: a.x, y: b.y }, cost: PREFER.corner },
    ...Math.min(Math.abs(p), Math.abs(q)) < 1
      ? []
      : [{ x: a.x + p, y: a.y + p }, { x: a.x + q, y: a.y - q }].map(at => ({ at, cost: PREFER.diagonalCorner })),
    { at: shallow, cost: PREFER.shallow }
  ]
}

/** The dot furthest back in a halte's row, so a bar leaving along the row runs through all of them. */
function rowEnd(spots: Spot[], from: Spot, way: Point): Point {
  let end = from.at
  if (!from.line || isRail(from.line.type)) return end
  for (const { at, line } of spots) {
    const back = sub(at, from.at)
    if (line && !isRail(line.type) && Math.abs(cross(back, way)) < 1 && dot(back, way) < dot(sub(end, from.at), way)) end = at
  }
  return end
}

/** An interchange bar. It leaves each stop across its track, with one rounded corner when it needs one. */
export function linkPath(from: Spot[], to: Spot[]): Point[] {
  let best = { cost: Infinity, a: from[0], b: to[0], turn: null as Point | null }
  for (const a of from) {
    for (const b of to) {
      // Around a square corner, whatever the turn, or shortcuts would always win.
      const length = Math.abs(a.at.x - b.at.x) + Math.abs(a.at.y - b.at.y)
      for (const { at, cost } of turns(a.at, b.at)) {
        const total = cost + length + hides(a, unit(sub(at ?? b.at, a.at))) + hides(b, unit(sub(at ?? a.at, b.at)))
        if (total < best.cost) best = { cost: total, a, b, turn: at }
      }
    }
  }
  const { a, b, turn } = best
  const start = rowEnd(from, a, unit(sub(turn ?? b.at, a.at)))
  const end = rowEnd(to, b, unit(sub(turn ?? a.at, b.at)))
  if (!turn) return [start, end]
  const bent = Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(turn, a.at)), unit(sub(b.at, turn))))))
  const room = Math.min(dist(a.at, turn), dist(turn, b.at)) / Math.tan(bent / 2)
  return [start, ...roundCorner(a.at, turn, b.at, Math.min(LINK_RADIUS, room)).points, end]
}
