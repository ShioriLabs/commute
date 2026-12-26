/**
 * A ride's path from map-lines.json, by line key. Better than matching when the line was traced.
 * Stations are found by projecting them onto the stroke.
 */

import type { LinesManifest } from './map-line-isolate'
import {
  extractSubPolyline,
  prepareCorridor,
  projectOntoPolyline,
  type PreparedCorridor
} from './map-corridors'
import { pointStationId, type Point } from './map-renderer'

/**
 * A station further off means a gap in the trace, so fall back to matching. 50 to 70 give the same
 * result.
 */
export const TRACED_PATH_MAX_OFFSET_WORLD = 60

/** Above float error (0.29), below real breaks (282). */
const STROKE_JOINT_TOLERANCE_WORLD = 1

/** `stops` matches the segment's markers. Never key it by id; a loop has its first station twice. */
interface PreparedSegment {
  stroke: PreparedCorridor
  stops: Array<{ id: string, s: number, dist: number } | null>
}

export interface PreparedLinePaths {
  segments: Map<string, PreparedSegment[]>
}

/** Project every station once, for the whole manifest. */
export function prepareLinePaths(
  manifest: LinesManifest | undefined,
  points: readonly Point[]
): PreparedLinePaths {
  const segments = new Map<string, PreparedSegment[]>()
  if (!manifest) return { segments }

  // An exact id beats an alias, then the first alias. The same rule everywhere.
  const byStation = new Map<string, Point>()
  for (const p of points) {
    const stationId = pointStationId(p)
    if (p.id === stationId || !byStation.has(stationId)) byStation.set(stationId, p)
  }

  for (const line of manifest.lines) {
    const prepared: PreparedSegment[] = []
    for (const segment of line.segments) {
      // A broken segment becomes several strokes, or every station past the break is lost.
      for (const pts of strokesOf(segment.edges)) {
        // Too short to project onto.
        if (pts.length < 2) continue
        const stroke = prepareCorridor({ pts, c: line.color, w: line.r * 2 })
        /** Try every marker on every piece; the distance test picks the right one. */
        const stops = segment.markers.map((id) => {
          const point = byStation.get(id)
          if (!point) return null
          const { dist, s } = projectOntoPolyline((point.ax + point.bx) / 2, (point.ay + point.by) / 2, stroke)
          return { id, s, dist }
        })
        resolveLoopWrap(stroke, stops)
        prepared.push({ stroke, stops })
      }
    }
    if (prepared.length > 0) segments.set(line.key, prepared)
  }
  return { segments }
}

/**
 * Put a loop's closing station at the end of its stroke, not back at 0. Move only that one, or the
 * whole loop collapses.
 */
function resolveLoopWrap(
  stroke: PreparedCorridor,
  stops: Array<{ id: string, s: number, dist: number } | null>
): void {
  const total = stroke.cums[stroke.cums.length - 1]
  if (!(total > 0)) return
  const [startX, startY] = stroke.pts[0]
  const [endX, endY] = stroke.pts[stroke.pts.length - 1]
  // Only a closed stroke wraps.
  if (Math.hypot(endX - startX, endY - startY) > STROKE_JOINT_TOLERANCE_WORLD) return
  const first = stops[0]
  const last = stops[stops.length - 1]
  if (!first || !last || first === last || first.id !== last.id) return
  // One lap further along.
  if (last.s <= first.s) last.s = total
}

/** The edges as unbroken lines. Never bridge a break. */
function strokesOf(edges: readonly number[][]): Array<Array<[number, number]>> {
  const runs: Array<Array<[number, number]>> = []
  let current: Array<[number, number]> = []
  for (const [ax, ay, bx, by] of edges) {
    if (current.length === 0) current.push([ax, ay])
    else {
      const [px, py] = current[current.length - 1]
      if (Math.hypot(ax - px, ay - py) > STROKE_JOINT_TOLERANCE_WORLD) {
        runs.push(current)
        current = [[ax, ay]]
      }
    }
    current.push([bx, by])
  }
  if (current.length > 0) runs.push(current)
  return runs
}

/**
 * The line's path between two stations, or null to fall back to matching. Null whenever it would be
 * a guess.
 */
export function sliceLinePath(
  prepared: PreparedLinePaths | null | undefined,
  lineKey: string | undefined,
  fromId: string,
  toId: string
): Array<[number, number]> | null {
  if (!prepared || !lineKey) return null
  const segments = prepared.segments.get(lineKey)
  if (!segments) return null

  const best = pickSegment(segments, fromId, toId)
  if (!best) return null
  const path = extractSubPolyline(best.segment.stroke, best.from.s, best.to.s)
  // Both stops are in the same spot.
  if (path.length < 2) return null
  return path
}

/**
 * The segment that carries this pair. Neighbours in its markers win, then the shortest ride.
 * Branches share stations with the trunk.
 */
function pickSegment(
  segments: readonly PreparedSegment[],
  fromId: string,
  toId: string
): { segment: PreparedSegment, from: { s: number }, to: { s: number } } | null {
  let best: { segment: PreparedSegment, from: { s: number }, to: { s: number }, span: number, adjacent: boolean } | null = null
  for (const segment of segments) {
    const { stops } = segment
    for (let i = 0; i < stops.length; i++) {
      const from = stops[i]
      if (!from || from.id !== fromId || from.dist > TRACED_PATH_MAX_OFFSET_WORLD) continue
      for (let j = 0; j < stops.length; j++) {
        if (i === j) continue
        const to = stops[j]
        if (!to || to.id !== toId || to.dist > TRACED_PATH_MAX_OFFSET_WORLD) continue
        const span = Math.abs(to.s - from.s)
        const adjacent = Math.abs(i - j) === 1
        // Neighbours beat a shorter distance.
        if (!best || (adjacent && !best.adjacent) || (adjacent === best.adjacent && span < best.span)) {
          best = { segment, from, to, span, adjacent }
        }
      }
    }
  }
  return best
}
