import { describe, expect, it } from 'vitest'
import corridorsManifest from '../data/map-corridors.json'
import {
  CORRIDOR_MATCH_MAX_DIST_WORLD,
  extractSubPolyline,
  matchCorridorPath,
  pickLegCorridor,
  polylineLength,
  prepareCorridor,
  prepareCorridors,
  projectOntoPolyline,
  type Corridor
} from './map-corridors'

// The matcher only has geometry to go on.

/** Any rail colour; these tests are about shape. */
const prep = (pts: Array<[number, number]>, w = 25, c = '#00BDEE') => prepareCorridor({ w, c, pts })

/** With a tolerance, since the points are computed. */
const expectPointsClose = (actual: Array<[number, number]>, expected: Array<[number, number]>) => {
  expect(actual).toHaveLength(expected.length)
  actual.forEach(([x, y], i) => {
    expect(x).toBeCloseTo(expected[i][0], 6)
    expect(y).toBeCloseTo(expected[i][1], 6)
  })
}

describe('projectOntoPolyline', () => {
  it('finds the perpendicular foot on a straight segment', () => {
    expect(projectOntoPolyline(50, 7, prep([[0, 0], [100, 0]]))).toEqual({ dist: 7, s: 50 })
  })

  it('clamps to the segment rather than its infinite line', () => {
    // Never project past the end.
    expect(projectOntoPolyline(140, 0, prep([[0, 0], [100, 0]]))).toEqual({ dist: 40, s: 100 })
  })

  it('accumulates arc length across vertices', () => {
    // `s` counts from the start of the line.
    const { dist, s } = projectOntoPolyline(103, 3, prep([[0, 0], [100, 0], [100, 100]]))
    expect(dist).toBeCloseTo(3, 6)
    expect(s).toBeCloseTo(103, 6)
  })

  it('survives a zero-length segment without NaN', () => {
    // Repeated points must not divide by zero.
    const { dist, s } = projectOntoPolyline(10, 5, prep([[0, 0], [0, 0], [50, 0]]))
    expect(Number.isFinite(dist)).toBe(true)
    expect(Number.isFinite(s)).toBe(true)
    expect(dist).toBeCloseTo(5, 6)
  })
})

describe('extractSubPolyline', () => {
  const lShape = prep([[0, 0], [100, 0], [100, 100]])

  it('interpolates both ends and keeps the vertices between', () => {
    expectPointsClose(extractSubPolyline(lShape, 50, 150), [[50, 0], [100, 0], [100, 50]])
  })

  it('returns the reverse array when travelling against the drawn direction', () => {
    // Always in travel order.
    const forward = extractSubPolyline(lShape, 50, 150)
    expectPointsClose(extractSubPolyline(lShape, 150, 50), [...forward].reverse())
  })

  it('handles a span inside a single segment', () => {
    expectPointsClose(extractSubPolyline(lShape, 20, 80), [[20, 0], [80, 0]])
  })

  it('returns nothing when both feet land on the same spot', () => {
    // Then the caller draws a straight line.
    expect(extractSubPolyline(lShape, 40, 40)).toEqual([])
  })
})

describe('polylineLength', () => {
  it('sums the segments', () => {
    expect(polylineLength([[0, 0], [3, 0], [3, 4]])).toBe(7)
  })
})

describe('matchCorridorPath', () => {
  it('follows the corridor between two stops on it', () => {
    const corridors = prepareCorridors([{ w: 25, c: '#00BDEE', pts: [[0, 0], [100, 0], [100, 100]] }])
    const path = matchCorridorPath(0, 0, 100, 100, corridors)?.path
    expectPointsClose(path!, [[0, 0], [100, 0], [100, 100]])
  })

  // The through line is closer than the branch, so only the other stop tells which is right. Both
  // ways share one pair.
  describe('the Jatinegara through-line trap', () => {
    const throughLine: Corridor = { w: 25, c: '#00BDEE', pts: [[-1000, 0], [1000, 0]] }
    const branch: Corridor = { w: 25, c: '#00BDEE', pts: [[0, 0], [0, -500], [400, -500]] }
    const corridors = prepareCorridors([throughLine, branch])
    // 1 unit from both.
    const junction = { x: 0, y: 1 }

    it('takes the branch when the partner stop is down the branch', () => {
      const path = matchCorridorPath(junction.x, junction.y, 0, -498, corridors)?.path ?? null
      expect(path).not.toBeNull()
      // Ends at the other stop, around the corner.
      expect(path![path!.length - 1][1]).toBeCloseTo(-498, 0)
      expect(path!.every(([x]) => Math.abs(x) < 1)).toBe(true)
    })

    it('takes the through line when the partner stop is along it', () => {
      const path = matchCorridorPath(junction.x, junction.y, 600, 0, corridors)?.path ?? null
      expect(path).not.toBeNull()
      expect(path![path!.length - 1][0]).toBeCloseTo(600, 0)
      // Never onto the branch.
      expect(path!.every(([, y]) => Math.abs(y) < 1)).toBe(true)
    })
  })

  // Close in space, but about 1590 apart along the line.
  describe('detour rejection', () => {
    const loop: Corridor = { w: 25, c: '#00BDEE', pts: [[0, 0], [0, 400], [400, 400], [400, 0], [10, 0]] }

    it('rejects the long way round and falls back to a chord', () => {
      expect(matchCorridorPath(0, 0, 10, 0, prepareCorridors([loop]))).toBeNull()
    })

    it('skips the detour and takes the next-best corridor', () => {
      // Slightly further away, so it is tried second.
      const shortcut: Corridor = { w: 15, c: '#00BDEE', pts: [[0, 1], [10, 1]] }
      const path = matchCorridorPath(0, 0, 10, 0, prepareCorridors([loop, shortcut]))?.path ?? null
      expect(path).not.toBeNull()
      expect(polylineLength(path!)).toBeLessThan(20)
    })
  })

  it('rejects a corridor that is near one stop but far from the other', () => {
    const corridors = prepareCorridors([{ w: 25, c: '#00BDEE', pts: [[0, 0], [1000, 0]] }])
    // From the constant, so it moves along.
    const beyond = CORRIDOR_MATCH_MAX_DIST_WORLD + 5
    expect(matchCorridorPath(100, 5, 200, beyond, corridors)).toBeNull()
  })

  it('accepts a stop sitting just inside the threshold', () => {
    // BRT strokes break at junctions.
    const corridors = prepareCorridors([{ w: 15, c: '#00BDEE', pts: [[0, 0], [1000, 0]] }])
    const inside = CORRIDOR_MATCH_MAX_DIST_WORLD - 5
    expect(matchCorridorPath(100, 0, 200, inside, corridors)).not.toBeNull()
  })

  // Two directions about 22 apart. Judged alone, stops jump between them.
  describe('sticking to one corridor across a leg', () => {
    // Two strokes, 22 apart, both close enough.
    const north: Corridor = { w: 15, c: '#00BDEE', pts: [[0, 0], [1000, 0]] }
    const south: Corridor = { w: 15, c: '#00BDEE', pts: [[0, 22], [1000, 22]] }
    const corridors = prepareCorridors([north, south])

    it('would otherwise hop between them as the nearest flips', () => {
      // A is nearer the north one, B the south one.
      expect(matchCorridorPath(100, 9, 200, 9, corridors)!.index).toBe(0)
      expect(matchCorridorPath(200, 13, 300, 13, corridors)!.index).toBe(1)
    })

    it('keeps the corridor the leg elected', () => {
      // The same pair keeps the leg's stroke.
      const match = matchCorridorPath(200, 13, 300, 13, corridors, { preferIndex: 0 })
      expect(match!.index).toBe(0)
      expect(match!.path.every(([, y]) => y === 0)).toBe(true)
    })

    it('still abandons a preferred corridor that no longer reaches the stops', () => {
      // Only a tiebreak; it never beats the distance limit.
      const branch: Corridor = { w: 15, c: '#00BDEE', pts: [[0, 400], [1000, 400]] }
      const branching = prepareCorridors([north, branch])
      const match = matchCorridorPath(100, 400, 300, 400, branching, { preferIndex: 0 })
      expect(match!.index).toBe(1)
    })
  })

  // The choice must depend on the stops, never on the direction.
  describe('pickLegCorridor', () => {
    // `own` covers 0 to 500, the other 300 to 1000 and is 1 closer.
    const own: Corridor = { w: 15, c: '#00BDEE', pts: [[0, 12], [500, 12]] }
    const neighbour: Corridor = { w: 15, c: '#00BDEE', pts: [[300, 0], [1000, 0]] }
    const corridors = prepareCorridors([own, neighbour])
    // Three stops only `own` serves, two nearer the other.
    const stops = [
      { x: 50, y: 12 }, { x: 150, y: 12 }, { x: 250, y: 12 },
      { x: 350, y: 5 }, { x: 450, y: 5 }
    ]

    it('elects the corridor serving the most stops, not the locally nearest', () => {
      expect(pickLegCorridor(stops, corridors)).toBe(0)
    })

    it('is direction-independent', () => {
      // The same the other way round.
      expect(pickLegCorridor([...stops].reverse(), corridors)).toBe(pickLegCorridor(stops, corridors))
    })

    it('breaks a serve-count tie by total distance', () => {
      // Both serve both, so the nearer wins.
      const pair = [{ x: 400, y: 5 }, { x: 480, y: 5 }]
      expect(pickLegCorridor(pair, corridors)).toBe(1)
    })

    it('returns undefined when no corridor reaches two stops', () => {
      // One stop is not enough.
      expect(pickLegCorridor([{ x: 50, y: 12 }, { x: 5000, y: 5000 }], corridors)).toBeUndefined()
      expect(pickLegCorridor([], corridors)).toBeUndefined()
    })
  })

  it('prefers the closest of two parallel corridors', () => {
    const corridors = prepareCorridors([
      { w: 25, c: '#00BDEE', pts: [[0, 30], [1000, 30]] },
      { w: 25, c: '#00BDEE', pts: [[0, 0], [1000, 0]] }
    ])
    const path = matchCorridorPath(100, 2, 300, 2, corridors)?.path ?? null
    expect(path!.every(([, y]) => y === 0)).toBe(true)
  })

  it('chords when there are no corridors at all', () => {
    expect(matchCorridorPath(0, 0, 100, 0, [])).toBeNull()
  })

  it('chords when both stops resolve to the same place', () => {
    const corridors = prepareCorridors([{ w: 25, c: '#00BDEE', pts: [[0, 0], [100, 0]] }])
    expect(matchCorridorPath(50, 0, 50, 0, corridors)).toBeNull()
  })
})

// Generated by scripts/build-map-skeleton.ts.
describe('the shipped map-corridors.json', () => {
  // Plain number[][], since the shape is what is tested.
  const { corridors } = corridorsManifest as { version: string, corridors: Array<{ w: number, pts: number[][] }> }

  it('carries both width classes in usable quantity', () => {
    expect(corridors.length).toBeGreaterThanOrEqual(32)
    expect(corridors.filter(c => c.w === 25).length).toBeGreaterThanOrEqual(12)
    expect(corridors.filter(c => c.w === 15).length).toBeGreaterThanOrEqual(20)
  })

  it('holds only drawable polylines inside the map viewBox', () => {
    for (const corridor of corridors) {
      expect(corridor.pts.length).toBeGreaterThanOrEqual(2)
      for (const [x, y] of corridor.pts) {
        expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x).toBeLessThanOrEqual(9514)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(6727)
      }
    }
  })
})
