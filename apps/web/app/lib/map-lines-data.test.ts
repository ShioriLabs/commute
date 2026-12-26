import { describe, expect, it } from 'vitest'
import corridorsManifest from '../data/map-corridors.json'
import linesManifest from '../data/map-lines.json'
import pointsManifest from '../data/points.json'
import { channelDistance, CORRIDOR_COLOUR_TOLERANCE } from './map-corridor-colour'
import { isBrtCorridor, prepareCorridors, projectOntoPolyline, type Corridor } from './map-corridors'

// The shipped map-lines.json. A wrong line gives no error, so check it here.

interface ShippedSegment {
  kind: string
  edges: number[][]
  markers: string[]
}

interface ShippedLine {
  key: string
  operator: string
  code: string
  color: string
  r: number
  segments: ShippedSegment[]
  bbox: number[]
  matchedPairs: number
  totalPairs: number
}

const manifest = linesManifest as {
  version: string
  pointsVersion: string
  lines: ShippedLine[]
}

describe('the shipped map-lines.json', () => {
  const { lines } = manifest

  it('covers the rail network and the BRT trunk', () => {
    // Now 41 lines; rail alone would be 10.
    expect(lines.length).toBeGreaterThanOrEqual(32)
    const operators = new Set(lines.map(l => l.operator))
    expect(operators.has('KCI')).toBe(true)
    expect(operators.has('MRTJ')).toBe(true)
    expect(operators.has('TJ')).toBe(true)
  })

  it('was baked from the geometry that ships beside it', () => {
    // Both must come from the same edition.
    expect(manifest.version).toBe((corridorsManifest as { version: string }).version)
    expect(manifest.pointsVersion).toBe((pointsManifest as { version: string }).version)
  })

  it('holds drawable geometry inside the map viewBox', () => {
    for (const line of lines) {
      expect(line.segments.length).toBeGreaterThan(0)
      for (const segment of line.segments) {
        // Drop empty segments in the build.
        expect(segment.edges.length).toBeGreaterThan(0)
        for (const edge of segment.edges) {
          expect(edge).toHaveLength(4)
          for (const v of edge) expect(Number.isFinite(v)).toBe(true)
          expect(Math.min(edge[0], edge[2])).toBeGreaterThanOrEqual(0)
          expect(Math.max(edge[0], edge[2])).toBeLessThanOrEqual(9514)
          expect(Math.min(edge[1], edge[3])).toBeGreaterThanOrEqual(0)
          expect(Math.max(edge[1], edge[3])).toBeLessThanOrEqual(6727)
        }
      }
    }
  })

  /** The brand's, unless `inkColor` says otherwise. */
  const drawnColour = (line: { color: string, inkColor?: string }): string =>
    line.inkColor ?? line.color

  it('keeps every line on its own stroke', () => {
    // Check the colour actually drawn under each edge, by length. Now 0.92%. The pair count can't
    // see a wrong stroke.
    const corridors = prepareCorridors(
      (corridorsManifest as unknown as { corridors: Corridor[] }).corridors
    )
    let onColour = 0
    let offColour = 0
    for (const line of lines) {
      const isBrt = line.operator === 'TJ'
      for (const segment of line.segments) {
        for (const [ax, ay, bx, by] of segment.edges) {
          const mx = (ax + bx) / 2
          const my = (ay + by) / 2
          let nearest = Infinity
          let ink: string | null = null
          for (const corridor of corridors) {
            // Never judge rail against BRT.
            if (isBrtCorridor(corridor) !== isBrt) continue
            const { dist } = projectOntoPolyline(mx, my, corridor)
            if (dist < nearest) {
              nearest = dist
              ink = corridor.c
            }
          }
          // Beyond half a stroke is blank paper.
          if (!ink || nearest > 12.5) continue
          const length = Math.hypot(bx - ax, by - ay)
          if (channelDistance(ink, drawnColour(line)) > CORRIDOR_COLOUR_TOLERANCE) offColour += length
          else onColour += length
        }
      }
    }
    expect(offColour / (onColour + offColour)).toBeLessThan(0.02)
  })

  it('draws each line as a continuous run, not a string of disconnected pieces', () => {
    // A gap between pairs means they are on different strokes. The colour check misses similar hues
    // (TJ:6V). Only for lines with every pair traced.
    const MAX_GAP_WORLD = 92
    const offenders: string[] = []
    for (const line of lines) {
      if (line.matchedPairs < line.totalPairs) continue
      for (const segment of line.segments) {
        let worst = 0
        for (let i = 1; i < segment.edges.length; i++) {
          const [, , px, py] = segment.edges[i - 1]
          const [qx, qy] = segment.edges[i]
          worst = Math.max(worst, Math.hypot(qx - px, qy - py))
        }
        if (worst > MAX_GAP_WORLD) offenders.push(`${line.key} ${Math.round(worst)}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('leaves a gap only where the sheet draws no stroke to follow', () => {
    // A gap is fine only over blank paper. Name the lines whose data doesn't fit the map.
    // TJ:4 and 4D: the feed joins stations the map doesn't.
    const KNOWN_DATA_MISMATCH = new Set(['TJ:4', 'TJ:4D'])
    const MAX_GAP_WORLD = 92
    const INK_REACH_WORLD = 60

    const brt = prepareCorridors(
      (corridorsManifest as unknown as { corridors: Corridor[] }).corridors
    ).filter(c => isBrtCorridor(c))

    const offenders: string[] = []
    for (const line of lines) {
      if (KNOWN_DATA_MISMATCH.has(line.key)) continue
      for (const segment of line.segments) {
        for (let i = 1; i < segment.edges.length; i++) {
          const [, , px, py] = segment.edges[i - 1]
          const [qx, qy] = segment.edges[i]
          const gap = Math.hypot(qx - px, qy - py)
          if (gap <= MAX_GAP_WORLD) continue
          // Check the middle of the gap.
          const mx = (px + qx) / 2
          const my = (py + qy) / 2
          let nearest = Infinity
          for (const c of brt) nearest = Math.min(nearest, projectOntoPolyline(mx, my, c).dist)
          if (nearest <= INK_REACH_WORLD) {
            offenders.push(`${line.key} ${Math.round(gap)}u over ink at ${Math.round(nearest)}u`)
          }
        }
      }
    }
    expect(offenders).toEqual([])
  })

  it('turns through curves, never a mitre or a sidestep', () => {
    // Corners on the map are always round, so a sharp turn is a mistake. Skip gaps.
    const MIN_LEG_WORLD = 25
    const MAX_TURN_DEG = 60
    const bearing = (ax: number, ay: number, bx: number, by: number): number => {
      const angle = Math.atan2(by - ay, bx - ax) * 180 / Math.PI
      return ((angle % 180) + 180) % 180
    }
    const turn = (p: number, q: number): number => {
      const d = Math.abs(p - q) % 180
      return d > 90 ? 180 - d : d
    }
    const corners: string[] = []
    for (const line of lines) {
      for (const segment of line.segments) {
        const edges = segment.edges
        for (let i = 0; i < edges.length - 1; i++) {
          const [ax, ay, axEnd, ayEnd] = edges[i]
          const [bx, by, bxEnd, byEnd] = edges[i + 1]
          if (Math.hypot(bx - axEnd, by - ayEnd) > 1) continue
          const lenA = Math.hypot(axEnd - ax, ayEnd - ay)
          const lenB = Math.hypot(bxEnd - bx, byEnd - by)
          if (lenA < MIN_LEG_WORLD || lenB < MIN_LEG_WORLD) continue
          const angle = turn(bearing(ax, ay, axEnd, ayEnd), bearing(bx, by, bxEnd, byEnd))
          if (angle >= MAX_TURN_DEG) corners.push(`${line.key} ${Math.round(angle)}deg`)
        }
      }
    }
    expect(corners).toEqual([])
  })

  it('only lets a line leave its brand colour where the sheet demands it', () => {
    // Lines drawn in another colour than their brand. Check the map when this changes.
    const EXPECTED_REDRAWN: Record<string, string> = {
      // TJ:14 is one step inside CORRIDOR_COLOUR_TOLERANCE, so watch it.
      // TJ:7 and 7F are fixed at the source, in apps/api/src/operators/tj/lines.ts.
    }
    const redrawn = lines.filter(line =>
      channelDistance(drawnColour(line), line.color) > CORRIDOR_COLOUR_TOLERANCE
    )
    expect(Object.fromEntries(redrawn.map(l => [l.key, drawnColour(l)]))).toEqual(EXPECTED_REDRAWN)
  })

  it('traces nearly every pair, and says so when it does not', () => {
    /** Now 636 of 655. */
    const matched = lines.reduce((n, l) => n + l.matchedPairs, 0)
    const total = lines.reduce((n, l) => n + l.totalPairs, 0)
    expect(matched / total).toBeGreaterThan(0.93)
    // Never more matches than pairs.
    for (const line of lines) {
      expect(line.matchedPairs).toBeLessThanOrEqual(line.totalPairs)
    }
  })

  it('resolves every marker to a drawn point', () => {
    const known = new Set(
      (pointsManifest as { points: Array<{ id: string, station?: string }> }).points
        .map(p => p.station ?? p.id)
    )
    for (const line of lines) {
      for (const segment of line.segments) {
        for (const id of segment.markers) expect(known.has(id)).toBe(true)
      }
    }
  })

  it('carries a bbox that contains its own edges', () => {
    // The camera uses this.
    for (const line of lines) {
      const [minX, minY, maxX, maxY] = line.bbox
      expect(maxX).toBeGreaterThan(minX)
      expect(maxY).toBeGreaterThan(minY)
      for (const segment of line.segments) {
        for (const [ax, ay, bx, by] of segment.edges) {
          expect(Math.min(ax, bx)).toBeGreaterThanOrEqual(minX - 0.5)
          expect(Math.max(ax, bx)).toBeLessThanOrEqual(maxX + 0.5)
          expect(Math.min(ay, by)).toBeGreaterThanOrEqual(minY - 0.5)
          expect(Math.max(ay, by)).toBeLessThanOrEqual(maxY + 0.5)
        }
      }
    }
  })

  it('stays small enough to ship to every rider', () => {
    // Now 16 KB.
    expect(JSON.stringify(manifest).length).toBeLessThan(256 * 1024)
  })

  it('keeps the cutout within what one selection can hold', () => {
    // The renderer has a limit and drops the rest.
    for (const line of lines) {
      const edges = line.segments.reduce((n, s) => n + s.edges.length, 0)
      const markers = line.segments.reduce((n, s) => n + s.markers.length, 0)
      expect(edges + markers * 2).toBeLessThan(400)
    }
  })
})
