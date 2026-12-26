/** The shapes kept clear when one line is shown. Traced at build time by scripts/build-map-lines.ts. */

import type { CutShape, Point } from './map-renderer'
import { isLabelPoint, pointCornerRadius, pointStationId } from './map-renderer'

export interface LineSegmentGeometry {
  kind: string
  edges: number[][]
  markers: string[]
}

export interface LineGeometry {
  key: string
  operator: string
  code: string
  name: string
  color: string
  /** The colour the line was traced with. Only for the data audit. */
  inkColor?: string
  r: number
  segments: LineSegmentGeometry[]
  bbox: number[]
  matchedPairs: number
  totalPairs: number
}

export interface LinesManifest {
  version: string
  pointsVersion: string
  lines: LineGeometry[]
}

/** The line, its markers and their names. An edge is a capsule, so cr equals r. */
export function lineCutShapes(
  line: LineGeometry,
  points: readonly Point[],
  labelPoints: readonly Point[]
): CutShape[] {
  const markerByStation = new Map<string, Point>()
  for (const p of points) {
    if (isLabelPoint(p)) continue
    const stationId = pointStationId(p)
    // An exact id beats an alias, then the first alias. The same rule everywhere.
    if (p.id === stationId || !markerByStation.has(stationId)) markerByStation.set(stationId, p)
  }
  const labelByStation = new Map<string, Point>()
  for (const p of labelPoints) {
    const stationId = pointStationId(p)
    if (!labelByStation.has(stationId)) labelByStation.set(stationId, p)
  }

  const shapes: CutShape[] = []
  const seen = new Set<string>()
  for (const segment of line.segments) {
    for (const edge of segment.edges) {
      const [ax, ay, bx, by] = edge
      shapes.push({ ax, ay, bx, by, r: line.r, cr: line.r })
    }
    for (const stationId of segment.markers) {
      // Branches share a station with the trunk.
      if (seen.has(stationId)) continue
      seen.add(stationId)
      const marker = markerByStation.get(stationId)
      if (marker) {
        shapes.push({
          ax: marker.ax, ay: marker.ay, bx: marker.bx, by: marker.by,
          r: marker.r, cr: pointCornerRadius(marker)
        })
      }
      const label = labelByStation.get(stationId)
      if (label) {
        shapes.push({
          ax: label.ax, ay: label.ay, bx: label.bx, by: label.by,
          r: label.r, cr: pointCornerRadius(label)
        })
      }
    }
  }
  return shapes
}

export function findLine(manifest: LinesManifest | undefined, key: string): LineGeometry | undefined {
  return manifest?.lines.find(l => l.key === key)
}

/** Lines near a point, nearest first. For taps on a stroke; several can share it. */
export function linesNear(
  manifest: LinesManifest | undefined,
  x: number,
  y: number,
  slopWorld: number
): string[] {
  if (!manifest) return []
  const hits: Array<{ key: string, dist: number }> = []
  for (const line of manifest.lines) {
    let best = Infinity
    for (const segment of line.segments) {
      for (const [ax, ay, bx, by] of segment.edges) {
        const d = pointToSegmentDistance(x, y, ax, ay, bx, by)
        if (d < best) best = d
      }
    }
    if (best <= line.r + slopWorld) hits.push({ key: line.key, dist: best })
  }
  hits.sort((a, b) => a.dist - b.dist)
  return hits.map(h => h.key)
}

function pointToSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

/** Start a fade from what is already drawn, or the map brightens for a moment. */
export function seedFadeFrom(...drawn: readonly (number | null | undefined)[]): number {
  let seed = 0
  for (const fade of drawn) {
    if (fade != null && fade > seed) seed = fade
  }
  return seed
}
