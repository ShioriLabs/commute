import { describe, expect, it } from 'vitest'
import { buildGraph, findRoute } from '../router'
import { plan, type Journey } from './plan'

const edge = (lineCode: string, from: string, to: string, distance = 1000) => ([
  { lineCode, fromStationId: from, toStationId: to, distance },
  { lineCode, fromStationId: to, toStationId: from, distance }
])

/** Line X: A-B-C-D. Line Y: C-E. Walk: D <-> P (300m). Line Z: P-Q. */
const edges = [
  ...edge('X', 'KCI-A', 'KCI-B'),
  ...edge('X', 'KCI-B', 'KCI-C'),
  ...edge('X', 'KCI-C', 'KCI-D'),
  ...edge('Y', 'KCI-C', 'KCI-E'),
  ...edge('Z', 'MRTJ-P', 'MRTJ-Q')
]
const transfers = [{ fromStationId: 'KCI-D', toStationId: 'MRTJ-P', distance: 300 }]
const graph = buildGraph(edges, transfers)

describe('plan', () => {
  it('returns nothing for an unknown stop', () => {
    expect(plan(graph, 'KCI-A', 'KCI-NOPE')).toEqual([])
    expect(plan(graph, 'KCI-NOPE', 'KCI-A')).toEqual([])
  })

  it('finds a one-line journey and counts one boarding', () => {
    const [best] = plan(graph, 'KCI-A', 'KCI-D')
    expect(best).toBeDefined()
    expect(best!.legs).toHaveLength(1)
    expect(best!.criteria.boardings).toBe(1)
    expect(best!.criteria.rideDistanceM).toBe(3000)
    expect(best!.criteria.walkDistanceM).toBe(0)
  })

  it('merges consecutive same-line hops into one leg', () => {
    const [best] = plan(graph, 'KCI-A', 'KCI-D')
    const leg = best!.legs[0]!
    expect(leg.type).toBe('RIDE')
    // Every stop, not only the ends; mergeInterlinedLegs needs them.
    expect(leg.type === 'RIDE' && leg.stationIds).toEqual(['KCI-A', 'KCI-B', 'KCI-C', 'KCI-D'])
  })

  it('splits a leg where the line changes and charges a second boarding', () => {
    const [best] = plan(graph, 'KCI-A', 'KCI-E')
    expect(best!.legs.map(l => l.type)).toEqual(['RIDE', 'RIDE'])
    expect(best!.criteria.boardings).toBe(2)
  })

  it('routes across a walk transfer, counting it as walking not riding', () => {
    const [best] = plan(graph, 'KCI-A', 'MRTJ-Q')
    expect(best!.legs.map(l => l.type)).toEqual(['RIDE', 'TRANSFER', 'RIDE'])
    expect(best!.criteria.walkDistanceM).toBe(300)
    expect(best!.criteria.rideDistanceM).toBe(4000)
  })

  it('agrees with findRoute on the primary route for simple journeys', () => {
    for (const [from, to] of [['KCI-A', 'KCI-D'], ['KCI-A', 'MRTJ-Q'], ['KCI-A', 'KCI-E']]) {
      const [best] = plan(graph, from!, to!)
      expect(best!.legs).toEqual(findRoute(graph, from!, to!))
    }
  })

  describe('wait model', () => {
    it('charges half the headway per boarding', () => {
      const headwaysS = new Map([['X', 600]])
      const [best] = plan(graph, 'KCI-A', 'KCI-D', { headwaysS })
      expect(best!.criteria.waitS).toBe(300)
    })

    it('charges each boarding separately', () => {
      const headwaysS = new Map([['X', 600], ['Y', 1200]])
      const [best] = plan(graph, 'KCI-A', 'KCI-E', { headwaysS })
      // 300 for boarding X, 600 for boarding Y.
      expect(best!.criteria.waitS).toBe(900)
    })

    it('falls back for a line with no headway data', () => {
      const [best] = plan(graph, 'KCI-A', 'KCI-D', { headwaysS: new Map(), defaultHeadwayS: 1000 })
      expect(best!.criteria.waitS).toBe(500)
    })

    // A walk boards nothing, so it waits for nothing.
    it('does not charge waiting for a transfer', () => {
      const headwaysS = new Map([['X', 600], ['Z', 600]])
      const [best] = plan(graph, 'KCI-A', 'MRTJ-Q', { headwaysS })
      expect(best!.criteria.waitS).toBe(600) // two boardings, not three
    })
  })

  describe('fare hook', () => {
    it('leaves fare null when no scorer is supplied', () => {
      expect(plan(graph, 'KCI-A', 'KCI-D')[0]!.criteria.fare).toBeNull()
    })

    it('prices each journey with the scorer', () => {
      const [best] = plan(graph, 'KCI-A', 'KCI-D', { scoreFare: () => 3500 })
      expect(best!.criteria.fare).toBe(3500)
    })

    it('hands the scorer complete legs, not partial ones', () => {
      const seen: number[] = []
      plan(graph, 'KCI-A', 'MRTJ-Q', {
        scoreFare: (legs) => {
          seen.push(legs.length)
          // Must reach the destination.
          expect(legs[legs.length - 1]!.toStationId).toBe('MRTJ-Q')
          return 1000
        }
      })
      expect(seen.length).toBeGreaterThan(0)
    })

    it('keeps a journey whose fare is unknown', () => {
      const [best] = plan(graph, 'KCI-A', 'KCI-D', { scoreFare: () => null })
      expect(best).toBeDefined()
      expect(best!.criteria.fare).toBeNull()
    })
  })

  describe('bounds', () => {
    it('respects maxResults', () => {
      expect(plan(graph, 'KCI-A', 'MRTJ-Q', { maxResults: 1 }).length).toBeLessThanOrEqual(1)
    })

    it('finds nothing when the journey needs more boardings than allowed', () => {
      // Needs two boardings, so one round can't reach it.
      expect(plan(graph, 'KCI-A', 'MRTJ-Q', { maxRounds: 1 })).toEqual([])
    })

    // A full bag can accept, evict and re-accept labels forever (Pisangan to Warung Jati at bag
    // size 4). A small graph can't reproduce that, so only check that a dense one finishes. See
    // MAX_SAME_ROUND_REVISITS.
    it('terminates on a dense graph where bags stay saturated', () => {
      const stops = ['A', 'B', 'C', 'D', 'E', 'F']
      const dense = buildGraph(
        stops.flatMap((from, i) =>
          stops.flatMap((to, j) =>
            // Parallel lines of slightly different lengths, to keep bags full.
            (i >= j ? [] : [0, 1, 2].flatMap(k => edge(`L${i}${j}K${k}`, from, to, 500 + i * 130 + j * 70 + k * 40)))
          )
        ),
        []
      )
      const started = performance.now()
      const journeys = plan(dense, 'A', 'F', { maxBagSize: 4 })
      // Only catches a hang; the real cost is far lower.
      expect(performance.now() - started).toBeLessThan(2000)
      expect(journeys.length).toBeGreaterThan(0)
    })

    it('terminates on a graph with a cycle', () => {
      const cyclic = buildGraph([
        ...edge('X', 'A', 'B'),
        ...edge('X', 'B', 'C'),
        ...edge('X', 'C', 'A')
      ], [])
      expect(() => plan(cyclic, 'A', 'C')).not.toThrow()
      expect(plan(cyclic, 'A', 'C').length).toBeGreaterThan(0)
    })
  })

  describe('deduplication', () => {
    // Otherwise TJ 13 / 13E / L13E return one journey five times.
    it('collapses journeys that differ only by which line served the ride', () => {
      const twins = buildGraph([
        ...edge('P', 'S1', 'S2'),
        ...edge('Q', 'S1', 'S2'),
        ...edge('R', 'S1', 'S2')
      ], [])
      const journeys = plan(twins, 'S1', 'S2')
      expect(journeys).toHaveLength(1)
    })

    // Q runs beside P for S1 to S3, a little cheaper, then stops. Changing at S2 or S3 is the same
    // trip to a rider, so return only the one-seat ride. Ragunan to Pasar Santa once returned
    // three.
    it('collapses journeys that differ only in where the ride was split', () => {
      const shadowed = buildGraph([
        ...edge('P', 'S1', 'S2', 1000),
        ...edge('P', 'S2', 'S3', 1000),
        ...edge('P', 'S3', 'S4', 1000),
        ...edge('Q', 'S1', 'S2', 900),
        ...edge('Q', 'S2', 'S3', 900)
      ], [])

      const journeys = plan(shadowed, 'S1', 'S4')

      expect(journeys).toHaveLength(1)
      expect(journeys[0]!.criteria.boardings).toBe(1)
      expect(journeys[0]!.criteria.rideDistanceM).toBe(3000)
      expect(journeys[0]!.legs).toEqual([{
        type: 'RIDE',
        lineCode: 'P',
        operator: 'S1',
        fromStationId: 'S1',
        toStationId: 'S4',
        stationIds: ['S1', 'S2', 'S3', 'S4'],
        distanceM: 3000
      }])
    })

    // The same stops, but one is walked, so it is another journey.
    it('keeps a journey that walks a stretch another one rides', () => {
      const walkable = buildGraph(
        [...edge('P', 'S1', 'S2', 1000), ...edge('P', 'S2', 'S3', 4000)],
        [{ fromStationId: 'S2', toStationId: 'S3', distance: 400 }]
      )

      const journeys = plan(walkable, 'S1', 'S3')

      expect(journeys.map(j => j.legs.map(l => l.type))).toEqual([
        ['RIDE', 'TRANSFER'],
        ['RIDE']
      ])
    })
  })

  describe('labels', () => {
    // Riders act on these, so a wrong one matters.
    it('leaves a lone journey unlabelled', () => {
      // Nothing to compare with.
      const journeys = plan(graph, 'KCI-A', 'KCI-B')
      expect(journeys).toHaveLength(1)
      expect(journeys[0]!.labels).toEqual([])
    })

    // Direct with a 500m walk, or two boardings and no walk. Neither dominates.
    const forked = buildGraph([
      ...edge('D', 'F-ORIG', 'F-NEAR'),
      ...edge('I', 'F-ORIG', 'F-MID'),
      ...edge('J', 'F-MID', 'F-DEST')
    ], [
      { fromStationId: 'F-NEAR', toStationId: 'F-DEST', distance: 500 }
    ])

    it('labels the option that uniquely needs fewest boardings', () => {
      const journeys = plan(forked, 'F-ORIG', 'F-DEST')
      expect(journeys.length).toBeGreaterThan(1)
      const labelled = journeys.filter(j => j.labels.includes('FEWEST_CHANGES'))
      expect(labelled).toHaveLength(1)
      const fewest = Math.min(...journeys.map(j => j.criteria.boardings))
      expect(labelled[0]!.criteria.boardings).toBe(fewest)
    })

    it('labels the option that uniquely walks least', () => {
      const journeys = plan(forked, 'F-ORIG', 'F-DEST')
      const labelled = journeys.filter(j => j.labels.includes('LEAST_WALKING'))
      expect(labelled).toHaveLength(1)
      expect(labelled[0]!.criteria.walkDistanceM).toBe(0)
    })

    it('withholds CHEAPEST when two journeys share the lowest fare', () => {
      /** Neither is the cheapest. */
      const journeys = plan(forked, 'F-ORIG', 'F-DEST', { scoreFare: () => 5000 })
      expect(journeys.length).toBeGreaterThan(1)
      expect(journeys.filter(j => j.labels.includes('CHEAPEST'))).toHaveLength(0)
    })

    it('never labels CHEAPEST on a journey with an unknown fare', () => {
      const journeys = plan(forked, 'F-ORIG', 'F-DEST', { scoreFare: () => null })
      expect(journeys.every(j => !j.labels.includes('CHEAPEST'))).toBe(true)
    })

    it('labels the cheaper option when fares genuinely differ', () => {
      const journeys = plan(forked, 'F-ORIG', 'F-DEST', {
        // The walking option costs more.
        scoreFare: legs => (legs.some(l => l.type === 'TRANSFER') ? 9000 : 3000)
      })
      const labelled = journeys.filter(j => j.labels.includes('CHEAPEST'))
      expect(labelled).toHaveLength(1)
      expect(labelled[0]!.criteria.fare).toBe(3000)
    })

    it('ignores walking differences too small to bucket', () => {
      // 20m is no difference to a rider, or to dominance.
      const near = buildGraph([
        ...edge('P', 'S1', 'S2'),
        ...edge('Q', 'S1', 'S3')
      ], [
        { fromStationId: 'S2', toStationId: 'DEST', distance: 100 },
        { fromStationId: 'S3', toStationId: 'DEST', distance: 120 }
      ])
      const journeys = plan(near, 'S1', 'DEST')
      expect(journeys.filter(j => j.labels.includes('LEAST_WALKING'))).toHaveLength(0)
    })
  })
})

// X: A-B-C-D. Y: F-E-D. B to F is a 300m walk. Staying on X and changing at D is 4000m; walking
// from B is 2700m plus the walk, cheaper by the metre. WALK_LEG_COST_M must put riding first.
describe('walking to a line the vehicle reaches anyway', () => {
  const shortcutGraph = buildGraph(
    [
      ...edge('X', 'KCI-A', 'KCI-B'),
      ...edge('X', 'KCI-B', 'KCI-C'),
      ...edge('X', 'KCI-C', 'KCI-D'),
      ...edge('Y', 'KCI-F', 'KCI-E', 1700),
      ...edge('Y', 'KCI-E', 'KCI-D')
    ],
    [
      { fromStationId: 'KCI-B', toStationId: 'KCI-F', distance: 300 },
      { fromStationId: 'KCI-F', toStationId: 'KCI-B', distance: 300 }
    ]
  )

  it('rides on rather than getting off early to walk', () => {
    const [best] = plan(shortcutGraph, 'KCI-A', 'KCI-E')
    expect(best!.legs.map(l => l.type)).toEqual(['RIDE', 'RIDE'])
    expect(best!.criteria.walks).toBe(0)
  })
})

describe('defaults', () => {
  // The default bag size is a latency budget. See DEFAULTS before changing it.
  it('returns only journeys that exist, never padding to maxResults', () => {
    // Return what exists; never throw or pad.
    const journeys = plan(graph, 'KCI-A', 'MRTJ-Q', { maxResults: 5 })
    expect(journeys.length).toBeLessThanOrEqual(5)
    expect(journeys.length).toBeGreaterThan(0)
  })

  it('still finds a journey needing three boardings', () => {
    // Why maxRounds stays at 4.
    const chain = buildGraph([
      ...edge('L1', 'S0', 'S1'),
      ...edge('L2', 'S1', 'S2'),
      ...edge('L3', 'S2', 'S3')
    ], [])
    const [best] = plan(chain, 'S0', 'S3')
    expect(best).toBeDefined()
    expect(best!.criteria.boardings).toBe(3)
  })
})

/**
 * KCI's Cikarang line: a stick into J, and a loop from J back to J (S-J, then J-A-B-C-D-E-F-G-J),
 * all one line code. A train coming off the loop leaves down the stick, so G to J to A means
 * changing at J.
 */
const lollipop = (serviceBreaks: Parameters<typeof buildGraph>[2] = []) => buildGraph(
  [
    ...edge('L', 'KCI-S', 'KCI-J'),
    ...edge('L', 'KCI-J', 'KCI-A'),
    ...edge('L', 'KCI-A', 'KCI-B'),
    ...edge('L', 'KCI-B', 'KCI-C'),
    ...edge('L', 'KCI-C', 'KCI-D'),
    ...edge('L', 'KCI-D', 'KCI-E'),
    ...edge('L', 'KCI-E', 'KCI-F'),
    ...edge('L', 'KCI-F', 'KCI-G'),
    ...edge('L', 'KCI-G', 'KCI-J')
  ],
  [],
  serviceBreaks
)

/** Riding on past the point where the loop closes. */
const THROUGH_CLOSURE = [
  { lineCode: 'L', viaStationId: 'KCI-J', fromStationId: 'KCI-G', toStationId: 'KCI-A' },
  { lineCode: 'L', viaStationId: 'KCI-J', fromStationId: 'KCI-A', toStationId: 'KCI-G' }
]

describe('service breaks', () => {
  it('without them, rides straight through the loop closure as one boarding', () => {
    // Without breaks, the 3000m way through J counts as one boarding and hides the real one-seat
    // ride (5000m).
    const journeys = plan(lollipop(), 'KCI-G', 'KCI-B')
    expect(journeys).toHaveLength(1)
    expect(journeys[0]!.criteria.boardings).toBe(1)
    expect(journeys[0]!.criteria.rideDistanceM).toBe(3000)
  })

  it('charges a boarding for riding through the closure, and keeps both options', () => {
    const journeys = plan(lollipop(THROUGH_CLOSURE), 'KCI-G', 'KCI-B')
    expect(journeys).toHaveLength(2)

    /** The short way still exists, with a change at J. Never ban it. */
    const short = journeys.find(j => j.criteria.rideDistanceM === 3000)!
    expect(short.criteria.boardings).toBe(2)
    expect(short.legs.map(l => l.type)).toEqual(['RIDE', 'RIDE'])

    /** The one-seat ride, the long way round, is now offered. */
    const oneSeat = journeys.find(j => j.criteria.rideDistanceM === 5000)!
    expect(oneSeat.criteria.boardings).toBe(1)
    expect(oneSeat.labels).toContain('FEWEST_CHANGES')
  })

  it('leaves the stick-to-loop turn alone', () => {
    // Stick to loop is one train. Only loop to loop through J is a change.
    const journeys = plan(lollipop(THROUGH_CLOSURE), 'KCI-S', 'KCI-B')
    expect(journeys[0]!.criteria.boardings).toBe(1)
    expect(journeys[0]!.legs).toHaveLength(1)
  })

  it('splits the leg where the break falls', () => {
    // Pick by shape, not position; the long way ranks first here.
    const journeys = plan(lollipop(THROUGH_CLOSURE), 'KCI-G', 'KCI-A')
    const journey = journeys.find(j => j.criteria.rideDistanceM === 2000)
    expect(journey).toBeDefined()
    const legs = journey!.legs.filter(l => l.type === 'RIDE')
    expect(legs).toHaveLength(2)
    expect(legs[0]!.type === 'RIDE' && legs[0]!.stationIds).toEqual(['KCI-G', 'KCI-J'])
    expect(legs[1]!.type === 'RIDE' && legs[1]!.stationIds).toEqual(['KCI-J', 'KCI-A'])
  })
})

// KCI-PSE is served northbound only (GST to PSE to KMO); southbound trains run KMO to GST past it.
// The directed edges carry that. The service breaks catch the U-turns, PSE-KMO-GST and KMO-GST-PSE,
// which share a line code but need two trains.
describe('one-way stops', () => {
  const ride = (from: string, to: string, distance: number) => ({ lineCode: 'C', fromStationId: from, toStationId: to, distance })
  const oneWay = (serviceBreaks: Parameters<typeof buildGraph>[2] = []) => buildGraph([
    ...edge('C', 'KCI-JNG', 'KCI-GST'),
    ride('KCI-GST', 'KCI-PSE', 1452),
    ride('KCI-PSE', 'KCI-KMO', 1478),
    ride('KCI-KMO', 'KCI-GST', 2930),
    ...edge('C', 'KCI-KMO', 'KCI-KPB')
  ], [], serviceBreaks)
  const U_TURNS = [
    { lineCode: 'C', viaStationId: 'KCI-KMO', fromStationId: 'KCI-PSE', toStationId: 'KCI-GST' },
    { lineCode: 'C', viaStationId: 'KCI-GST', fromStationId: 'KCI-KMO', toStationId: 'KCI-PSE' }
  ]
  const rides = (journey: Journey) => journey.legs.flatMap(l => l.type === 'RIDE' ? [l.stationIds] : [])

  it('alights at the stop from the direction that serves it', () => {
    // Arriving from GST must work.
    const [best] = plan(oneWay(U_TURNS), 'KCI-JNG', 'KCI-PSE')
    expect(rides(best!)).toEqual([['KCI-JNG', 'KCI-GST', 'KCI-PSE']])
    expect(best!.criteria.boardings).toBe(1)
  })

  it('never boards at the stop in the direction that runs through it', () => {
    const journeys = plan(oneWay(U_TURNS), 'KCI-PSE', 'KCI-JNG')
    expect(journeys.length).toBeGreaterThan(0)
    for (const journey of journeys) expect(rides(journey)[0]!.slice(0, 2)).toEqual(['KCI-PSE', 'KCI-KMO'])
  })

  it('never alights at the stop off a train that runs through it', () => {
    const journeys = plan(oneWay(U_TURNS), 'KCI-KPB', 'KCI-PSE')
    expect(journeys.length).toBeGreaterThan(0)
    for (const journey of journeys) expect(rides(journey).at(-1)!.slice(-2)).toEqual(['KCI-GST', 'KCI-PSE'])
  })

  it('charges the U-turn a boarding and splits the ride there', () => {
    const [best] = plan(oneWay(U_TURNS), 'KCI-KPB', 'KCI-PSE')
    expect(rides(best!)).toEqual([['KCI-KPB', 'KCI-KMO', 'KCI-GST'], ['KCI-GST', 'KCI-PSE']])
    expect(best!.criteria.boardings).toBe(2)
  })

  it('would read the U-turn as one train without the breaks', () => {
    // Without the breaks, the U-turn counts as one ride.
    const [best] = plan(oneWay(), 'KCI-KPB', 'KCI-PSE')
    expect(best!.criteria.boardings).toBe(1)
  })
})
