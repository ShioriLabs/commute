import { describe, expect, it } from 'vitest'
import type { Point } from './map-renderer'
import type { LineGeometry, LinesManifest } from './map-line-isolate'
import { TRACED_PATH_MAX_OFFSET_WORLD, prepareLinePaths, sliceLinePath } from './map-line-path'

// Written as build-map-lines.ts does. Where a station sits on the line is worked out here.

/** Centred at (x, y). */
function pt(id: string, x: number, y: number, station?: string): Point {
  return { id, station, ax: x - 10, ay: y, bx: x + 10, by: y, r: 5 }
}

/** Points to [ax, ay, bx, by] edges. */
function edges(...pts: Array<[number, number]>): number[][] {
  const out: number[][] = []
  for (let i = 1; i < pts.length; i++) out.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]])
  return out
}

function line(
  key: string,
  segments: Array<{ kind: string, edges: number[][], markers: string[] }>
): LineGeometry {
  return {
    key,
    operator: key.split(':')[0],
    code: key.split(':')[1],
    name: key,
    color: '#FF0000',
    r: 5,
    segments,
    bbox: [0, 0, 0, 0],
    matchedPairs: 0,
    totalPairs: 0
  }
}

function manifest(...lines: LineGeometry[]): LinesManifest {
  return { version: 'test', pointsVersion: 'test', lines }
}

/** Four stops on a straight line. */
const TRUNK = line('KCI:C', [{
  kind: 'TRUNK',
  edges: edges([0, 0], [100, 0], [200, 0], [300, 0]),
  markers: ['A', 'B', 'C', 'D']
}])
const TRUNK_POINTS = [pt('A', 0, 0), pt('B', 100, 0), pt('C', 200, 0), pt('D', 300, 0)]

describe('sliceLinePath', () => {
  it('slices the traced stroke between two adjacent stops', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), TRUNK_POINTS)
    expect(sliceLinePath(prepared, 'KCI:C', 'B', 'C')).toEqual([[100, 0], [200, 0]])
  })

  it('keeps the stroke shape between stops that are not adjacent', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), TRUNK_POINTS)
    expect(sliceLinePath(prepared, 'KCI:C', 'A', 'D')).toEqual([[0, 0], [100, 0], [200, 0], [300, 0]])
  })

  // Each line is traced one way only.
  it('returns the path in travel order when the leg rides against the drawn direction', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), TRUNK_POINTS)
    expect(sliceLinePath(prepared, 'KCI:C', 'C', 'A')).toEqual([[200, 0], [100, 0], [0, 0]])
  })

  it('follows a corner instead of chording across it', () => {
    const cornered = line('KCI:C', [{
      kind: 'TRUNK',
      edges: edges([0, 0], [100, 0], [100, 100]),
      markers: ['A', 'B', 'C']
    }])
    const prepared = prepareLinePaths(manifest(cornered), [pt('A', 0, 0), pt('B', 100, 0), pt('C', 100, 100)])
    expect(sliceLinePath(prepared, 'KCI:C', 'A', 'C')).toEqual([[0, 0], [100, 0], [100, 100]])
  })

  it('has no path for a line the manifest does not carry', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), TRUNK_POINTS)
    expect(sliceLinePath(prepared, 'TJ:99', 'B', 'C')).toBeNull()
  })

  it('has no path for a stop the line does not serve', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), TRUNK_POINTS)
    expect(sliceLinePath(prepared, 'KCI:C', 'B', 'Z')).toBeNull()
  })

  it('has no path when the two stops resolve to the same spot on the stroke', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), TRUNK_POINTS)
    expect(sliceLinePath(prepared, 'KCI:C', 'B', 'B')).toBeNull()
  })

  // Refuse, so the corridor matcher takes over.
  it('refuses a stop sitting further off the stroke than the gate allows', () => {
    const off = TRACED_PATH_MAX_OFFSET_WORLD + 10
    const prepared = prepareLinePaths(manifest(TRUNK), [
      pt('A', 0, 0), pt('B', 100, 0), pt('C', 200, off), pt('D', 300, 0)
    ])
    expect(sliceLinePath(prepared, 'KCI:C', 'B', 'C')).toBeNull()
    // One bad stop costs only its own pairs.
    expect(sliceLinePath(prepared, 'KCI:C', 'A', 'B')).toEqual([[0, 0], [100, 0]])
  })

  it('accepts a stop sitting just inside the gate', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), [
      pt('A', 0, 0), pt('B', 100, 0), pt('C', 200, TRACED_PATH_MAX_OFFSET_WORLD - 1), pt('D', 300, 0)
    ])
    expect(sliceLinePath(prepared, 'KCI:C', 'B', 'C')).toEqual([[100, 0], [200, 0]])
  })

  it('resolves a station drawn under an alias to its own marker', () => {
    const prepared = prepareLinePaths(manifest(TRUNK), [
      pt('A', 0, 0), pt('B-alias', 100, 0, 'B'), pt('C', 200, 0), pt('D', 300, 0)
    ])
    expect(sliceLinePath(prepared, 'KCI:C', 'B', 'C')).toEqual([[100, 0], [200, 0]])
  })
})

describe('sliceLinePath across segments', () => {
  // A junction can be in several segments.
  const branched = line('TJ:9', [
    { kind: 'TRUNK', edges: edges([0, 0], [100, 0], [200, 0]), markers: ['A', 'B', 'J'] },
    { kind: 'RAMP', edges: edges([200, 0], [200, 100]), markers: ['J', 'R'] }
  ])
  const branchedPoints = [pt('A', 0, 0), pt('B', 100, 0), pt('J', 200, 0), pt('R', 200, 100)]

  it('rides the trunk for a trunk pair', () => {
    const prepared = prepareLinePaths(manifest(branched), branchedPoints)
    expect(sliceLinePath(prepared, 'TJ:9', 'B', 'J')).toEqual([[100, 0], [200, 0]])
  })

  it('rides the branch for a branch pair', () => {
    const prepared = prepareLinePaths(manifest(branched), branchedPoints)
    expect(sliceLinePath(prepared, 'TJ:9', 'J', 'R')).toEqual([[200, 0], [200, 100]])
  })

  // Only the trunk has both.
  it('prefers the segment where the pair is adjacent', () => {
    const prepared = prepareLinePaths(manifest(branched), branchedPoints)
    expect(sliceLinePath(prepared, 'TJ:9', 'A', 'J')).toEqual([[0, 0], [100, 0], [200, 0]])
  })
})

describe('sliceLinePath on a stroke drawn in pieces', () => {
  // Real breaks jump hundreds of units; never drop what follows (TJ:4).
  const broken = line('TJ:4', [{
    kind: 'TRUNK',
    // [0,0] to [100,0], a jump of 400, then [500,0] to [600,0].
    edges: [...edges([0, 0], [100, 0]), ...edges([500, 0], [600, 0])],
    markers: ['A', 'B', 'C', 'D']
  }])
  const brokenPoints = [pt('A', 0, 0), pt('B', 100, 0), pt('C', 500, 0), pt('D', 600, 0)]

  it('still slices pairs on the far side of the break', () => {
    const prepared = prepareLinePaths(manifest(broken), brokenPoints)
    expect(sliceLinePath(prepared, 'TJ:4', 'C', 'D')).toEqual([[500, 0], [600, 0]])
  })

  it('still slices pairs before the break', () => {
    const prepared = prepareLinePaths(manifest(broken), brokenPoints)
    expect(sliceLinePath(prepared, 'TJ:4', 'A', 'B')).toEqual([[0, 0], [100, 0]])
  })

  // Never draw across a gap.
  it('refuses a pair that would have to span the break', () => {
    const prepared = prepareLinePaths(manifest(broken), brokenPoints)
    expect(sliceLinePath(prepared, 'TJ:4', 'B', 'C')).toBeNull()
  })

  // Allow for rounding, or a whole line is lost (MRTJ).
  it('treats a float-noise joint as continuous, not as a break', () => {
    const noisy = line('MRTJ:M', [{
      kind: 'TRUNK',
      edges: [[0, 0, 100, 0], [100.029, 0, 200, 0]],
      markers: ['A', 'B', 'C']
    }])
    const prepared = prepareLinePaths(manifest(noisy), [pt('A', 0, 0), pt('B', 100, 0), pt('C', 200, 0)])
    expect(sliceLinePath(prepared, 'MRTJ:M', 'A', 'C')).not.toBeNull()
  })
})

describe('sliceLinePath on a loop', () => {
  // A LOOP lists its first station twice, so go by position.
  const loop = line('TJ:2', [{
    kind: 'LOOP',
    edges: edges([0, 0], [100, 0], [100, 100], [0, 100], [0, 0]),
    markers: ['A', 'B', 'C', 'D', 'A']
  }])
  const loopPoints = [pt('A', 0, 0), pt('B', 100, 0), pt('C', 100, 100), pt('D', 0, 100)]

  it('rides the loop forward from its first occurrence', () => {
    const prepared = prepareLinePaths(manifest(loop), loopPoints)
    expect(sliceLinePath(prepared, 'TJ:2', 'A', 'B')).toEqual([[0, 0], [100, 0]])
  })

  // The short way to the end, not all the way back.
  it('closes the loop through the repeated terminal rather than doubling back', () => {
    const prepared = prepareLinePaths(manifest(loop), loopPoints)
    expect(sliceLinePath(prepared, 'TJ:2', 'D', 'A')).toEqual([[0, 100], [0, 0]])
  })

  // Move only the last marker, or the whole ring collapses.
  it('leaves every stop between the ends on its own stretch of the ring', () => {
    const prepared = prepareLinePaths(manifest(loop), loopPoints)
    expect(sliceLinePath(prepared, 'TJ:2', 'B', 'C')).toEqual([[100, 0], [100, 100]])
    expect(sliceLinePath(prepared, 'TJ:2', 'C', 'D')).toEqual([[100, 100], [0, 100]])
  })
})
