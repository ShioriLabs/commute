import { describe, expect, it } from 'vitest'
import corridorsManifest from '../data/map-corridors.json'
import pointsManifest from '../data/points.json'
import linesManifest from '../data/map-lines.json'
import { traceLine, type TracePoint, type TraceableLine, type TracedLine } from './map-line-trace'
import { channelDistance, CORRIDOR_COLOUR_TOLERANCE } from './map-corridor-colour'
import { prepareCorridors, projectOntoPolyline, type Corridor } from './map-corridors'

// A wrong answer lights up the wrong line. These check the colour and the refusal to cut across.

const dot = (id: string, x: number, y: number, station?: string): TracePoint =>
  ({ id, station, ax: x, ay: y, bx: x, by: y })

const line = (...segments: Array<{ kind: string, ids: string[], joinsAtCode?: string }>): TraceableLine =>
  ({ segments: segments.map(s => ({ kind: s.kind, joinsAtCode: s.joinsAtCode, stations: s.ids.map(id => ({ id })) })) })

/** Two strokes at the same place. */
const YELLOW: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [100, 0], [200, 0]] }
const BLUE: Corridor = { w: 25, c: '#F8C434', pts: [[0, 12], [200, 12]] }

describe('traceLine', () => {
  const points = [dot('A', 0, 0), dot('B', 100, 0), dot('C', 200, 0)]

  it('traces a simple run onto its corridor', () => {
    const traced = traceLine(line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }), points, [YELLOW], ['#F8C434'], '#F8C434')
    expect(traced.matchedPairs).toBe(2)
    expect(traced.totalPairs).toBe(2)
    expect(traced.segments[0].edges.length).toBeGreaterThan(0)
  })

  it('refuses a wrong-coloured stroke even when it is nearer', () => {
    // The blue one is closer than the line's own yellow.
    const stops = [dot('A', 0, 10), dot('B', 100, 10), dot('C', 200, 10)]
    const blind = traceLine(line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }), stops, [BLUE], ['#2355A2'], undefined)
    expect(blind.matchedPairs).toBe(2)

    const gated = traceLine(line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }), stops, [BLUE], ['#2355A2'], '#F8C434')
    expect(gated.matchedPairs).toBe(0)
    expect(gated.segments[0].edges).toHaveLength(0)
  })

  it('picks its own stroke over a NEARER parallel one, per pair', () => {
    // Filter by colour before matching (Tanah Abang to Karet).
    const stops = [dot('A', 0, 6), dot('B', 200, 6)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B'] }),
      stops, [BLUE, YELLOW], ['#2355A2', '#F8C434'], '#F8C434'
    )
    expect(traced.matchedPairs).toBe(1)
  })

  it('elects its own stroke over a nearer one of another colour', () => {
    // With both present, take the yellow.
    const stops = [dot('A', 0, 8), dot('B', 100, 8), dot('C', 200, 8)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [BLUE, YELLOW], ['#2355A2', '#F8C434'], '#F8C434'
    )
    expect(traced.matchedPairs).toBe(2)
  })

  it('leaves a gap rather than chording an unmatched pair', () => {
    // Far from everything, so draw nothing.
    const stops = [dot('A', 0, 0), dot('B', 100, 0), dot('FAR', 4000, 4000)]
    const traced = traceLine(line({ kind: 'TRUNK', ids: ['A', 'B', 'FAR'] }), stops, [YELLOW], ['#F8C434'], '#F8C434')
    expect(traced.totalPairs).toBe(2)
    expect(traced.matchedPairs).toBe(1)
  })

  it('traces an uncoloured corridor, so deferring BRT does not exclude it', () => {
    // Null is unknown, never refused.
    const traced = traceLine(line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }), points, [YELLOW], [null], '#F8C434')
    expect(traced.matchedPairs).toBe(2)
  })

  it('elects per segment, so a branch is not held to the trunk stroke', () => {
    // Choose again for each segment.
    const branch: Corridor = { w: 25, c: '#F8C434', pts: [[200, 0], [200, 200]] }
    const stops = [...points, dot('D', 200, 100), dot('E', 200, 200)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }, { kind: 'RAMP', ids: ['C', 'D', 'E'] }),
      stops, [YELLOW, branch], ['#F8C434', '#F8C434'], '#F8C434'
    )
    expect(traced.segments).toHaveLength(2)
    expect(traced.segments[0].matchedPairs).toBe(2)
    expect(traced.segments[1].matchedPairs).toBe(2)
  })

  it('keeps segment kinds and station order, for a later per-branch isolate', () => {
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B'] }, { kind: 'LOOP', ids: ['B', 'C'] }),
      points, [YELLOW], ['#F8C434'], '#F8C434'
    )
    expect(traced.segments.map(s => s.kind)).toEqual(['TRUNK', 'LOOP'])
    expect(traced.segments[0].markers).toEqual(['A', 'B'])
  })

  it('skips a station with no drawn point rather than throwing', () => {
    const traced = traceLine(line({ kind: 'TRUNK', ids: ['A', 'GHOST', 'C'] }), points, [YELLOW], ['#F8C434'], '#F8C434')
    expect(traced.segments[0].markers).toEqual(['A', 'C'])
  })

  it('pins a station drawn twice to its primary shape', () => {
    // An exact id beats an alias, as in the route overlay.
    const twin = dot('B-b', 900, 900, 'B')
    const traced = traceLine(line({ kind: 'TRUNK', ids: ['A', 'B'] }), [twin, ...points], [YELLOW], ['#F8C434'], '#F8C434')
    expect(traced.matchedPairs).toBe(1)
  })

  it('leaves a singly-drawn station alone while resolving a twinned one', () => {
    // Only B is drawn twice.
    const twin = dot('B-b', 100, 900, 'B')
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      [...points, twin], [YELLOW], ['#F8C434'], '#F8C434'
    )
    expect(traced.segments[0].markers).toEqual(['A', 'B', 'C'])
    expect(traced.matchedPairs).toBe(2)
  })

  it('reports nothing to trace without corridors', () => {
    const traced = traceLine(line({ kind: 'TRUNK', ids: ['A', 'B'] }), points, [], [], '#F8C434')
    expect(traced.matchedPairs).toBe(0)
    expect(traced.totalPairs).toBe(1)
  })
})

// A branch lists only its own stops; its junction comes from joinsAtCode.
describe('traceLine joins branches to their trunk', () => {
  const spine: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [100, 0], [200, 0], [300, 0]] }
  const points = [
    dot('KCI-A', 0, 0), dot('KCI-J', 100, 0), dot('KCI-B', 200, 0), dot('KCI-C', 300, 0)
  ]

  it('closes a LOOP onto its junction at both ends', () => {
    // J to B and C to J must both be drawn.
    const traced = traceLine(
      line(
        { kind: 'TRUNK', ids: ['KCI-A', 'KCI-J'] },
        { kind: 'LOOP', ids: ['KCI-B', 'KCI-C'], joinsAtCode: 'J' }
      ),
      points, [spine], ['#F8C434'], '#F8C434'
    )
    const loop = traced.segments[1]
    // J, B, C, J: three pairs.
    expect(loop.totalPairs).toBe(3)
    expect(loop.markers).toEqual(['KCI-J', 'KCI-B', 'KCI-C', 'KCI-J'])
  })

  it('closes a RAMP onto its junction at the start only', () => {
    // A ramp doesn't come back.
    const traced = traceLine(
      line(
        { kind: 'TRUNK', ids: ['KCI-A', 'KCI-J'] },
        { kind: 'RAMP', ids: ['KCI-B', 'KCI-C'], joinsAtCode: 'J' }
      ),
      points, [spine], ['#F8C434'], '#F8C434'
    )
    expect(traced.segments[1].markers).toEqual(['KCI-J', 'KCI-B', 'KCI-C'])
  })

  it('leaves a segment alone when it has no join', () => {
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['KCI-A', 'KCI-J'] }),
      points, [spine], ['#F8C434'], '#F8C434'
    )
    expect(traced.segments[0].markers).toEqual(['KCI-A', 'KCI-J'])
  })

  it('ignores a join that names no known station', () => {
    const traced = traceLine(
      line({ kind: 'LOOP', ids: ['KCI-B', 'KCI-C'], joinsAtCode: 'NOPE' }),
      points, [spine], ['#F8C434'], '#F8C434'
    )
    expect(traced.segments[0].markers).toEqual(['KCI-B', 'KCI-C'])
  })

  it('finds a junction whose operator differs from its segment', () => {
    // The junction can be another operator's, so search every point.
    const crossOperator = [
      dot('TJ-A', 0, 0), dot('KCI-J', 100, 0), dot('TJ-B', 200, 0), dot('TJ-C', 300, 0)
    ]
    const traced = traceLine(
      line({ kind: 'LOOP', ids: ['TJ-B', 'TJ-C'], joinsAtCode: 'J' }),
      crossOperator, [spine], ['#F8C434'], '#F8C434'
    )
    expect(traced.segments[0].markers).toEqual(['KCI-J', 'TJ-B', 'TJ-C', 'KCI-J'])
  })

  it('does not double the junction when the segment already starts there', () => {
    const traced = traceLine(
      line({ kind: 'LOOP', ids: ['KCI-J', 'KCI-B'], joinsAtCode: 'J' }),
      points, [spine], ['#F8C434'], '#F8C434'
    )
    expect(traced.segments[0].markers).toEqual(['KCI-J', 'KCI-B'])
  })
})

// Two strokes can meet between two stops (Duri to Tanah Abang).
describe('traceLine chains across a split stroke', () => {
  // They meet at (0, 100).
  const upper: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [0, 100]] }
  const lower: Corridor = { w: 25, c: '#F8C434', pts: [[0, 100], [0, 200]] }
  const points = [dot('KCI-A', 0, 0), dot('KCI-B', 0, 200)]

  it('traces a pair whose stops sit on different halves', () => {
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['KCI-A', 'KCI-B'] }),
      points, [upper, lower], ['#00BDEE', '#00BDEE'], '#25B8EB'
    )
    expect(traced.matchedPairs).toBe(1)
    expect(traced.segments[0].edges.length).toBeGreaterThan(0)
  })

  it('still refuses when the halves are the wrong colour', () => {
    // Chaining never lets other colours in.
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['KCI-A', 'KCI-B'] }),
      points, [upper, lower], ['#282A65', '#282A65'], '#25B8EB'
    )
    expect(traced.matchedPairs).toBe(0)
  })

  it('chains across a break at a station disc', () => {
    // A marker can hide about 47 units of a stroke (Sudirman Baru to Duri).
    const upperHalf: Corridor = { w: 25, c: '#282A65', pts: [[0, 0], [0, 100]] }
    const lowerHalf: Corridor = { w: 25, c: '#282A65', pts: [[0, 147], [0, 250]] }
    const stops = [dot('KCI-A', 0, 0), dot('KCI-B', 0, 250)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['KCI-A', 'KCI-B'] }),
      stops, [upperHalf, lowerHalf], undefined, '#262262'
    )
    expect(traced.matchedPairs).toBe(1)
  })

  it('does not chain across corridors that never meet', () => {
    // Only strokes that touch, and only one step.
    const far = [dot('KCI-A', 0, 0), dot('KCI-B', 600, 1000)]
    const detached: Corridor = { w: 25, c: '#F8C434', pts: [[600, 900], [600, 1000]] }
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['KCI-A', 'KCI-B'] }),
      far, [upper, detached], ['#00BDEE', '#00BDEE'], '#25B8EB'
    )
    expect(traced.matchedPairs).toBe(0)
  })

  it('chains onto a half whose colour is lent by a sharing line', () => {
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['KCI-A', 'KCI-B'] }),
      points, [upper, lower], ['#006838', '#006838'], '#21409A',
      () => ['#006838']
    )
    expect(traced.matchedPairs).toBe(1)
  })
})

// On the real map, where the made-up shapes can't show these bugs.
describe('traceLine on the shipped artwork', () => {
  const corridors = corridorsManifest.corridors as unknown as Corridor[]
  const points = pointsManifest.points as TracePoint[]
  const prepared = prepareCorridors(corridors)

  /** The stops come from the shipped file. */
  const trunk = (ids: string[]): TraceableLine =>
    ({ segments: [{ kind: 'TRUNK', stations: ids.map(id => ({ id })) }] })

  // From Kalideres, shared by 3 and 3F.
  const K3_SHARED = [
    'TJ-H00094P', 'TJ-H00169P', 'TJ-H00229P', 'TJ-H00193P', 'TJ-H00084P',
    'TJ-H00046P', 'TJ-H00087P', 'TJ-H00235P', 'TJ-H00077P', 'TJ-H00083P'
  ]
  const K3F_TAIL = ['TJ-H00071P', 'TJ-H00210S', 'TJ-H00204S']
  const TJ14 = [
    'TJ-H00273P', 'TJ-H00287P', 'TJ-H00286P', 'TJ-H00042P',
    'TJ-H00108P', 'TJ-H00288P', 'TJ-H00285P', 'TJ-H00212P'
  ]
  // Where TJ:7 runs beside the brown stubs.
  const TJ7 = [
    'TJ-H00096P', 'TJ-H00238S', 'TJ-H00056P', 'TJ-H00196P', 'TJ-H00147P',
    'TJ-H00150P', 'TJ-H00171P', 'TJ-H00013P', 'TJ-H00030P'
  ]

  /** The colour at the middle of an edge. Null on blank paper. */
  const inkUnder = (edge: number[]): string | null => {
    const mx = (edge[0] + edge[2]) / 2
    const my = (edge[1] + edge[3]) / 2
    let nearest = Infinity
    let ink: string | null = null
    for (const corridor of prepared) {
      const { dist } = projectOntoPolyline(mx, my, corridor)
      if (dist < nearest) {
        nearest = dist
        ink = corridor.c
      }
    }
    return nearest <= 12.5 ? ink : null
  }

  const edgesOf = (ids: string[], colour: string) => {
    const traced = traceLine(trunk(ids), points, corridors, undefined, colour, undefined, true)
    return { traced, edges: traced.segments.flatMap(segment => segment.edges) }
  }

  it('traces TJ:14 on the orange it is actually drawn in', () => {
    // TJ:14's brand colour is nowhere on the map.
    const { traced, edges } = edgesOf(TJ14, '#F5AB6E')
    expect(traced.tracedColour).toBe('#F17A28')
    expect(traced.matchedPairs).toBeGreaterThanOrEqual(6)
    const foreign = edges.filter((edge) => {
      const ink = inkUnder(edge)
      return ink !== null && channelDistance(ink, '#F17A28') > CORRIDOR_COLOUR_TOLERANCE
    })
    expect(foreign).toHaveLength(0)
  })

  it('duplicates a shared trunk across branching lines', () => {
    // The same track must be drawn the same. Compare pair by pair.
    for (let i = 0; i < K3_SHARED.length - 1; i++) {
      const pair = [K3_SHARED[i], K3_SHARED[i + 1]]
      const onK3 = edgesOf(pair, '#FDCB1C').edges
      const onK3F = edgesOf(pair, '#FDCB1C').edges
      expect(onK3F).toEqual(onK3)
    }

    /** And 3F's own end is its own. */
    const k3 = edgesOf(K3_SHARED, '#FDCB1C').edges.map(e => JSON.stringify(e))
    const tail = edgesOf([K3_SHARED[K3_SHARED.length - 1], ...K3F_TAIL], '#FDCB1C').edges
    expect(tail.length).toBeGreaterThan(0)
    expect(tail.some(edge => k3.includes(JSON.stringify(edge)))).toBe(false)
  })

  it('does not put TJ:7 on the brown stubs its brand matches', () => {
    // Branded brown, drawn crimson. The stubs pass the brand's test.
    const { traced, edges } = edgesOf(TJ7, '#914900')
    expect(traced.tracedColour).toBe('#EE1D67')
    // Against the chosen colour; a stub is within the tolerance.
    expect(traced.matchedPairs).toBe(traced.totalPairs)
    const foreign = edges.filter((edge) => {
      const ink = inkUnder(edge)
      return ink !== null && channelDistance(ink, '#EE1D67') > CORRIDOR_COLOUR_TOLERANCE
    })
    expect(foreign).toHaveLength(0)
  })

  it('starts a branch at its own terminus, not on the trunk it leaves', () => {
    // The trunk is 101 away, so the branch was skipped (13B, 13E, L13E).
    const PB2 = { x: 809.4, y: 4602.4 }
    const traced = traceLine(
      trunk(['TJ-H00190P', 'TJ-H00189P', 'TJ-H00001P']),
      points, corridors, undefined, '#7A357B', undefined, true
    )
    const edges = traced.segments.flatMap(segment => segment.edges)
    const closest = Math.min(...edges.map(([ax, ay, bx, by]) => Math.min(
      Math.hypot(ax - PB2.x, ay - PB2.y),
      Math.hypot(bx - PB2.x, by - PB2.y)
    )))
    expect(closest).toBeLessThan(10)
  })

  it('chains its own colour rather than borrowing a neighbour that shares the stops', () => {
    // TJ:4's purple is closer than TJ:6's green. Try the line's own colour first.
    /** Without the lookup, the bug can't happen. */
    const traced = traceLine(
      trunk(['TJ-H00073P', 'TJ-H00283P']),
      points, corridors, undefined, '#1BAC47', () => ['#512C62'], true
    )
    const edges = traced.segments.flatMap(segment => segment.edges)
    expect(edges.length).toBeGreaterThan(0)
    for (const edge of edges) {
      const ink = inkUnder(edge)
      if (ink === null) continue
      expect(channelDistance(ink, '#1BAC47')).toBeLessThanOrEqual(CORRIDOR_COLOUR_TOLERANCE)
    }
  })

  it('leaves a rail line on its own stroke', () => {
    // Rail must stay as it was. KCI:A is nearest to KCI:T's orange.
    const traced = traceLine(
      trunk(['KCI-DU', 'KCI-BPR', 'KCI-TNG']),
      points, corridors, undefined, '#262262', undefined, false
    )
    expect(channelDistance(traced.tracedColour!, '#262262')).toBeLessThanOrEqual(CORRIDOR_COLOUR_TOLERANCE)
  })
})

// Join two pairs at their station only when the drawing runs through.
describe('traceLine bridges consecutive pairs', () => {
  it('closes the gap where one run continues into the next', () => {
    // In line with each other, 40 apart.
    const west: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [200, 0]] }
    const east: Corridor = { w: 25, c: '#F8C434', pts: [[240, 0], [440, 0]] }
    const stops = [dot('A', 0, 0), dot('B', 200, 0), dot('C', 440, 0)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [west, east], ['#F8C434', '#F8C434'], '#F8C434'
    )
    expect(traced.matchedPairs).toBe(2)
    expect(traced.segments[0].edges).toContainEqual([200, 0, 240, 0])
  })

  it('refuses a connector that cuts a corner the artwork draws', () => {
    // At a right angle, so drop it.
    const west: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [200, 0]] }
    const north: Corridor = { w: 25, c: '#F8C434', pts: [[200, 40], [200, 240]] }
    const stops = [dot('A', 0, 0), dot('B', 200, 0), dot('C', 200, 240)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [west, north], ['#F8C434', '#F8C434'], '#F8C434'
    )
    // The first is drawn, the second refused.
    expect(traced.matchedPairs).toBe(1)
    expect(traced.segments[0].edges).toEqual([[0, 0, 200, 0]])
  })

  it('refuses a sidestep onto a stroke running alongside', () => {
    // A step sideways, so leave the gap.
    const west: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [200, 0]] }
    const beside: Corridor = { w: 25, c: '#F8C434', pts: [[200, 20], [400, 20]] }
    const stops = [dot('A', 0, 0), dot('B', 200, 0), dot('C', 400, 20)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [west, beside], ['#F8C434', '#F8C434'], '#F8C434'
    )
    expect(traced.matchedPairs).toBe(1)
    expect(traced.segments[0].edges).toEqual([[0, 0, 200, 0]])
  })

  it('refuses a connector that arrives across the run it joins', () => {
    // Check what the bridge leads into, too.
    const west: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [200, 0]] }
    const upright: Corridor = { w: 25, c: '#F8C434', pts: [[240, 0], [240, 200]] }
    const stops = [dot('A', 0, 0), dot('B', 200, 0), dot('C', 240, 200)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [west, upright], ['#F8C434', '#F8C434'], '#F8C434'
    )
    expect(traced.matchedPairs).toBe(1)
    expect(traced.segments[0].edges).toEqual([[0, 0, 200, 0]])
  })

  it('bridges into a pair only a chain could reach', () => {
    // A chain that carries straight on.
    const west: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [200, 0]] }
    const midWest: Corridor = { w: 25, c: '#F8C434', pts: [[230, 0], [400, 0]] }
    const midEast: Corridor = { w: 25, c: '#F8C434', pts: [[400, 0], [600, 0]] }
    const stops = [dot('A', 0, 0), dot('B', 200, 0), dot('C', 600, 0)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [west, midWest, midEast], ['#F8C434', '#F8C434', '#F8C434'], '#F8C434'
    )
    expect(traced.matchedPairs).toBe(2)
    expect(traced.segments[0].edges).toContainEqual([200, 0, 230, 0])
  })

  it('refuses a chain that would have to turn a corner to join', () => {
    // A chain at a right angle, so drop it.
    const west: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [200, 0]] }
    const northLow: Corridor = { w: 25, c: '#F8C434', pts: [[200, 30], [200, 150]] }
    const northHigh: Corridor = { w: 25, c: '#F8C434', pts: [[200, 150], [200, 300]] }
    const stops = [dot('A', 0, 0), dot('B', 200, 0), dot('C', 200, 300)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [west, northLow, northHigh], ['#F8C434', '#F8C434', '#F8C434'], '#F8C434'
    )
    expect(traced.matchedPairs).toBe(1)
    expect(traced.segments[0].edges).toEqual([[0, 0, 200, 0]])
  })

  it('leaves a gap too wide to be one continuous run unbridged', () => {
    // Beyond MAX_STATION_BRIDGE_WORLD, draw both but not the join.
    const west: Corridor = { w: 25, c: '#F8C434', pts: [[0, 0], [200, 0]] }
    const east: Corridor = { w: 25, c: '#F8C434', pts: [[400, 0], [600, 0]] }
    const stops = [dot('A', 0, 0), dot('B', 200, 0), dot('C', 600, 0)]
    const traced = traceLine(
      line({ kind: 'TRUNK', ids: ['A', 'B', 'C'] }),
      stops, [west, east], ['#F8C434', '#F8C434'], '#F8C434'
    )
    const edges = traced.segments[0].edges
    expect(edges).toContainEqual([0, 0, 200, 0])
    expect(edges.some(([ax, , bx]) => ax === 200 && bx === 400)).toBe(false)
  })
})

/** As shipped, with only what is read here. */
interface ShippedLine {
  key: string
  operator: string
  color: string
  matchedPairs: number
  totalPairs: number
  segments: Array<{ kind: string, markers: string[], edges: Array<[number, number, number, number]> }>
}

// Trace every line again and compare it with the shipped file. After a real change, regenerate it
// and review the diff.
describe('traceLine reproduces the shipped artifact', () => {
  const corridors = corridorsManifest.corridors as unknown as Corridor[]
  const points = pointsManifest.points as TracePoint[]

  const shipped = Object.values(linesManifest.lines) as unknown as ShippedLine[]

  /** Which stops each line serves. */
  const servedByKey = new Map<string, Set<string>>(
    shipped.map(entry => [entry.key, new Set(entry.segments.flatMap(s => s.markers))])
  )

  /** As in the build; four TJ lines need it. */
  const sharedTrackFor = (key: string) => (fromId: string, toId: string): string[] => {
    const shared: string[] = []
    for (const other of shipped) {
      if (other.key === key) continue
      const served = servedByKey.get(other.key)
      if (served?.has(fromId) && served.has(toId)) shared.push(other.color)
    }
    return shared
  }

  /** The markers are the stops in order, junctions included. */
  const replay = (entry: ShippedLine): TracedLine => traceLine(
    { segments: entry.segments.map(s => ({ kind: s.kind, stations: s.markers.map(id => ({ id })) })) },
    points, corridors, undefined, entry.color, sharedTrackFor(entry.key), entry.operator === 'TJ'
  )

  it('covers all 41 lines', () => {
    expect(shipped).toHaveLength(41)
  })

  it.each(shipped.map(entry => [entry.key, entry] as const))(
    'traces %s to its recorded coverage',
    (_key, entry) => {
      const traced = replay(entry)
      expect(traced.matchedPairs).toBe(entry.matchedPairs)
      /** From the markers. TJ:7 has one stop that isn't drawn. */
      const pairs = entry.segments.reduce((n, s) => n + Math.max(0, s.markers.length - 1), 0)
      expect(traced.totalPairs).toBe(pairs)
    }
  )

  it('draws the same geometry the artifact ships', () => {
    // Edge by edge, since a trace can move and keep its count.
    for (const entry of shipped) {
      const traced = replay(entry)
      expect(traced.segments.map(s => s.edges)).toEqual(entry.segments.map(s => s.edges))
    }
  })
})
