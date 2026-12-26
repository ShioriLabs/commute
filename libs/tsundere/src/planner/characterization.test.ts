import { describe, expect, it } from 'vitest'
import { buildGraph, type RouteLeg } from '../router'
import { Bag } from './bag'
import { dominates, rankScore, type Criteria } from './criteria'
import { plan } from './plan'

// Golden master: records what the engine does today, bugs included, to catch changes from a pure
// speed-up. After an intended change, get criteria.test.ts, bag.test.ts and plan.test.ts to agree
// first, then re-record.

/** Deterministic random numbers, so the corpus never changes. */
function lcg(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

/** 240 criteria vectors in the ranges the real network produces, some with no fare. */
function corpus(): Criteria[] {
  const rnd = lcg(20260807)
  const out: Criteria[] = []
  for (let i = 0; i < 240; i++) {
    const boardings = Math.floor(rnd() * 5)
    const rideDistanceM = Math.floor(rnd() * 60000)
    const walkDistanceM = Math.floor(rnd() * 1500)
    const transfers = Math.floor(rnd() * 3)
    out.push({
      boardings,
      rideDistanceM,
      walkDistanceM,
      concourseWalkM: transfers * 250,
      // One walk per transfer. Derived, not drawn, so the later values stay the same.
      walks: transfers,
      waitS: Math.floor(rnd() * 1800),
      fare: rnd() < 0.15 ? null : Math.floor(rnd() * 20000)
    })
  }
  return out
}

const SAMPLES = corpus()

describe('dominance, over the whole corpus', () => {
  // All 57,600 ordered pairs. The checksum catches a swap the count would miss.
  it('produces the same verdicts', () => {
    let trueCount = 0
    let checksum = 0
    for (let i = 0; i < SAMPLES.length; i++) {
      for (let j = 0; j < SAMPLES.length; j++) {
        if (dominates(SAMPLES[i]!, SAMPLES[j]!)) {
          trueCount++
          checksum = (Math.imul(checksum, 31) + Math.imul(i, 211) + j) >>> 0
        }
      }
    }
    // Last re-recorded 2026-10-18, for WALK_LEG_COST_M.
    expect({ trueCount, checksum }).toEqual({ trueCount: 3279, checksum: 827965652 })
  })

  // True whatever the engine's semantics.
  it('never lets a journey dominate itself', () => {
    for (const c of SAMPLES) expect(dominates(c, c)).toBe(false)
  })

  it('never lets two journeys dominate each other', () => {
    for (let i = 0; i < SAMPLES.length; i++) {
      for (let j = i + 1; j < SAMPLES.length; j++) {
        const both = dominates(SAMPLES[i]!, SAMPLES[j]!) && dominates(SAMPLES[j]!, SAMPLES[i]!)
        expect(both).toBe(false)
      }
    }
  })

  it('scores the corpus identically', () => {
    const total = SAMPLES.reduce((sum, c) => sum + rankScore(c), 0)
    // Last re-recorded 2026-10-18, for WALK_LEG_COST_M.
    expect(Math.round(total)).toBe(10169111)
  })
})

describe('bag, fed the whole corpus', () => {
  /** Exercise compaction and eviction, which depend on insert order. */
  const fingerprint = (maxSize: number) => {
    const bag = new Bag<number>({ maxSize })
    let kept = 0
    SAMPLES.forEach((criteria, index) => {
      if (bag.insert({ criteria, incomingLine: `L${index % 3}`, trace: index })) kept++
    })
    return {
      kept,
      size: bag.size,
      traces: bag.labels().map(l => l.trace).join(',')
    }
  }

  // Last re-recorded 2026-10-18, for WALK_LEG_COST_M. With three lines, maxSize 1 always falls back
  // to evicting the worst.
  it('keeps the same labels at maxSize 4', () => {
    expect(fingerprint(4)).toEqual({ kept: 24, size: 4, traces: '137,198,202,214' })
  })

  it('keeps the same labels at maxSize 1', () => {
    expect(fingerprint(1)).toEqual({ kept: 10, size: 1, traces: '202' })
  })

  it('keeps the same labels at maxSize 8', () => {
    expect(fingerprint(8)).toEqual({ kept: 42, size: 8, traces: '29,40,137,152,174,198,202,214' })
  })
})

/**
 * Two parallel routes from A to E, a third by a branch, and three walks, one noTap. Enough to fill
 * bags and return several journeys.
 */
const edge = (lineCode: string, from: string, to: string, distance: number) => ([
  { lineCode, fromStationId: from, toStationId: to, distance },
  { lineCode, fromStationId: to, toStationId: from, distance }
])

const NETWORK = buildGraph(
  [
    ...edge('X', 'KCI-A', 'KCI-B', 1200),
    ...edge('X', 'KCI-B', 'KCI-C', 900),
    ...edge('X', 'KCI-C', 'KCI-D', 1100),
    ...edge('X', 'KCI-D', 'KCI-E', 1400),
    ...edge('Y', 'KCI-A', 'MRTJ-F', 1800),
    ...edge('Y', 'MRTJ-F', 'MRTJ-G', 2100),
    ...edge('Y', 'MRTJ-G', 'KCI-E', 1600),
    ...edge('Z', 'KCI-C', 'LRTJ-H', 800),
    ...edge('Z', 'LRTJ-H', 'KCI-E', 700),
    ...edge('W', 'MRTJ-F', 'LRTJ-H', 2400)
  ],
  [
    { fromStationId: 'KCI-B', toStationId: 'MRTJ-F', distance: 250 },
    { fromStationId: 'MRTJ-G', toStationId: 'LRTJ-H', distance: 180, noTap: 1 },
    { fromStationId: 'KCI-D', toStationId: 'LRTJ-H', distance: 420 }
  ]
)

const HEADWAYS = new Map([['X', 600], ['Y', 900], ['Z', 1500], ['W', 300]])

/** Deterministic and per leg, to exercise the fare axis and CHEAPEST. */
const scoreFare = (legs: readonly RouteLeg[]): number =>
  3000 + 1500 * legs.filter(l => l.type === 'RIDE').length
  + Math.round(legs.reduce((sum, l) => sum + l.distanceM, 0) / 100)

const describeJourneys = (from: string, to: string) =>
  plan(NETWORK, from, to, { headwaysS: HEADWAYS, scoreFare })
    .map(j => [
      j.legs.map(l => (l.type === 'RIDE' ? `R:${l.lineCode}:${l.stationIds.join('>')}` : `W:${l.fromStationId}>${l.toStationId}`)).join('|'),
      `b${j.criteria.boardings}`,
      `r${j.criteria.rideDistanceM}`,
      `w${j.criteria.walkDistanceM}`,
      `c${j.criteria.concourseWalkM}`,
      `t${Math.round(j.criteria.waitS)}`,
      `f${j.criteria.fare}`,
      j.labels.join('+') || '-'
    ].join(' '))

describe('planner output on a branching network', () => {
  it('returns the same journeys for A -> E', () => {
    expect(describeJourneys('KCI-A', 'KCI-E')).toEqual([
      'R:X:KCI-A>KCI-B>KCI-C>KCI-D>KCI-E b1 r4600 w0 c0 t300 f4546 FEWEST_CHANGES+SHORTEST_WAIT+CHEAPEST',
      'R:X:KCI-A>KCI-B>KCI-C|R:Z:KCI-C>LRTJ-H>KCI-E b2 r3600 w0 c0 t1050 f6036 -'
    ])
  })

  it('returns the same journeys for A -> G', () => {
    expect(describeJourneys('KCI-A', 'MRTJ-G')).toEqual([
      // Last re-recorded 2026-10-18, for WALK_LEG_COST_M.
      'R:Y:KCI-A>MRTJ-F>MRTJ-G b1 r3900 w0 c0 t450 f4539 LEAST_WALKING',
      'R:X:KCI-A>KCI-B>KCI-C>KCI-D|W:KCI-D>LRTJ-H|W:LRTJ-H>MRTJ-G b1 r3200 w600 c350 t300 f4538 SHORTEST_WAIT+CHEAPEST'
    ])
  })

  it('returns the same journeys for E -> A', () => {
    expect(describeJourneys('KCI-E', 'KCI-A')).toEqual([
      'R:X:KCI-E>KCI-D>KCI-C>KCI-B>KCI-A b1 r4600 w0 c0 t300 f4546 FEWEST_CHANGES+SHORTEST_WAIT+CHEAPEST',
      'R:Z:KCI-E>LRTJ-H>KCI-C|R:X:KCI-C>KCI-B>KCI-A b2 r3600 w0 c0 t1050 f6036 -'
    ])
  })

  it('returns the same journeys for F -> E', () => {
    expect(describeJourneys('MRTJ-F', 'KCI-E')).toEqual([
      'W:MRTJ-F>KCI-B|R:X:KCI-B>KCI-C>KCI-D>KCI-E b1 r3400 w250 c250 t300 f4537 SHORTEST_WAIT',
      'R:Y:MRTJ-F>MRTJ-G>KCI-E b1 r3700 w0 c0 t450 f4537 -',
      'R:W:MRTJ-F>LRTJ-H|R:Z:LRTJ-H>KCI-E b2 r3100 w0 c0 t900 f6031 -'
    ])
  })

  it('returns the same journeys across every ordered pair', () => {
    const stops = ['KCI-A', 'KCI-B', 'KCI-C', 'KCI-D', 'KCI-E', 'MRTJ-F', 'MRTJ-G', 'LRTJ-H']
    let journeys = 0
    let checksum = 0
    for (const from of stops) {
      for (const to of stops) {
        if (from === to) continue
        for (const line of describeJourneys(from, to)) {
          journeys++
          for (let i = 0; i < line.length; i++) {
            checksum = (Math.imul(checksum, 31) + line.charCodeAt(i)) >>> 0
          }
        }
      }
    }
    // Last re-recorded 2026-10-18, for WALK_LEG_COST_M. The count can move either way, so read the
    // journeys before re-recording.
    expect({ journeys, checksum }).toEqual({ journeys: 124, checksum: 997181446 })
  })
})
