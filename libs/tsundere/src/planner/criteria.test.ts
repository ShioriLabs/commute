import { describe, expect, it } from 'vitest'
import { DEFAULT_RANK_WEIGHTS, WALK_LEG_COST_M, dominates, rankScore, weightsForWalking, type Criteria } from './criteria'

const criteria = (over: Partial<Criteria> = {}): Criteria => ({
  boardings: 1,
  rideDistanceM: 5000,
  walkDistanceM: 200,
  concourseWalkM: 0,
  walks: 0,
  waitS: 300,
  fare: 3500,
  ...over
})

describe('dominates', () => {
  it('is false for a journey identical to another', () => {
    // Equal on everything means nothing is strictly better, so neither wins.
    expect(dominates(criteria(), criteria())).toBe(false)
  })

  it('is true when better on one axis and no worse on the rest', () => {
    const better = criteria({ boardings: 0 })
    expect(dominates(better, criteria())).toBe(true)
    expect(dominates(criteria(), better)).toBe(false)
  })

  it('is false when a journey trades one axis against another', () => {
    // Fewer boardings vs much more walking is a real tradeoff; keep both.
    const oneSeat = criteria({ boardings: 1, walkDistanceM: 900 })
    const shortWalk = criteria({ boardings: 2, walkDistanceM: 100 })
    expect(dominates(oneSeat, shortWalk)).toBe(false)
    expect(dominates(shortWalk, oneSeat)).toBe(false)
  })

  /*
   * Without bucketing, two journeys differing by a metre are mutually
   * non-dominated, nothing is discarded, and bags grow until the search dies.
   */
  it('treats a one-metre difference as equal, not as a distinct journey', () => {
    const a = criteria({ rideDistanceM: 5000 })
    const b = criteria({ rideDistanceM: 5001 })
    expect(dominates(a, b)).toBe(false)
    expect(dominates(b, a)).toBe(false)
  })

  it('still separates journeys a bucket apart', () => {
    const near = criteria({ rideDistanceM: 5000 })
    const far = criteria({ rideDistanceM: 5200 })
    expect(dominates(near, far)).toBe(true)
  })

  /*
   * Rounding to a fixed grid separates journeys that straddle a boundary (e.g.
   * 5049 and 5051). Comparing with a relative tolerance ("no worse" means within
   * one bucket) keeps bags finite without lattice boundaries.
   *
   * In production, MRTJ-BLM -> KCI-CSK offered two detours via 6V that lost on
   * boardings (4 vs 3), riding (31.1km vs 23.8km), and waiting (14min vs 9min),
   * surviving only on 1120m vs 1190m of walking (70m apart, including a 500m
   * modelled concourse allowance). Across 120 sampled pairs, 10 journeys in 9
   * pairs survived this way, some by as little as 9m.
   */
  it('does not separate values that merely straddle a bucket boundary', () => {
    expect(dominates(criteria({ rideDistanceM: 5049 }), criteria({ rideDistanceM: 5051 }))).toBe(false)
    expect(dominates(criteria({ rideDistanceM: 5051 }), criteria({ rideDistanceM: 5049 }))).toBe(false)
  })

  /*
   * A journey must still beat another by more than one bucket to dominate it.
   */
  it('still separates journeys more than a bucket apart', () => {
    expect(dominates(criteria({ rideDistanceM: 5000 }), criteria({ rideDistanceM: 5300 }))).toBe(true)
  })

  it('buckets waiting by the minute', () => {
    expect(dominates(criteria({ waitS: 300 }), criteria({ waitS: 420 }))).toBe(true)
    expect(dominates(criteria({ waitS: 300 }), criteria({ waitS: 320 }))).toBe(false)
  })

  /*
   * Walking must be charged against the distance axis instead of compared
   * separately.
   *
   * Real case, Tambun -> Cisauk: the Sudirman -> BNI City rail edge is 464m
   * and the footpath is 300m. Comparing ride metres alone made "alight, walk,
   * re-board the same line" look better, keeping two journeys that cost more,
   * changed more, and walked further to save 164m aboard.
   */
  it('dominates a walking shortcut that saves less riding than it adds walking', () => {
    const direct = criteria({ boardings: 2, rideDistanceM: 55522, walkDistanceM: 0, waitS: 0, fare: 7000 })
    const detour = criteria({ boardings: 3, rideDistanceM: 55058, walkDistanceM: 300, waitS: 0, fare: 8000 })
    expect(dominates(direct, detour)).toBe(true)
    expect(dominates(detour, direct)).toBe(false)
  })

  /*
   * The other half of the same rule: a walk that buys a lot of riding is still a
   * genuine choice. Guards against "fixing" the case above by making walking so
   * expensive that shortcuts stop being offered at all.
   */
  it('leaves a walk that saves far more riding than it costs non-dominated', () => {
    const longWayRound = criteria({ boardings: 1, rideDistanceM: 9000, walkDistanceM: 0 })
    const shortcut = criteria({ boardings: 1, rideDistanceM: 3000, walkDistanceM: 600, walks: 1 })
    expect(dominates(longWayRound, shortcut)).toBe(false)
    expect(dominates(shortcut, longWayRound)).toBe(false)
  })

  /*
   * Measured transfer distances are gate to gate and omit platform -> gate and
   * gate -> platform walking, so the engine adds a concourse allowance per walk
   * transfer. `concourseWalkM` is compared in dominance; `walkDistanceM` is
   * displayed.
   */
  it('counts the in-station allowance against a journey', () => {
    const measuredOnly = criteria({ walkDistanceM: 400, concourseWalkM: 0 })
    const withConcourse = criteria({ walkDistanceM: 400, concourseWalkM: 250 })
    expect(dominates(measuredOnly, withConcourse)).toBe(true)
    expect(dominates(withConcourse, measuredOnly)).toBe(false)
  })

  /*
   * Alighting early to walk to the next line, against riding on to where it can
   * be boarded without a walk. By the metre alone the shortcut costs 5800 to
   * the ride's 6000 and survives; the walk's own cost is what makes it a loss.
   * The shape behind 2026-10-18's change, when newly measured transfers started
   * winning over riding one or two more stops.
   */
  it('dominates alighting early to walk when riding on costs no more', () => {
    const rideOn = criteria({ boardings: 2, rideDistanceM: 6000, walkDistanceM: 0, walks: 0 })
    const walkAcross = criteria({ boardings: 2, rideDistanceM: 4700, walkDistanceM: 300, concourseWalkM: 250, walks: 1 })
    expect(dominates(rideOn, walkAcross)).toBe(true)
    expect(dominates(walkAcross, rideOn)).toBe(false)
  })

  describe('unknown fares', () => {
    /*
     * A null fare means unknown on this axis (neither 0 nor Infinity). Zero
     * would let an unpriceable journey dominate a priced one; Infinity would
     * discard it.
     */
    it('ignores the fare axis when either side is unknown', () => {
      const unpriced = criteria({ fare: null })
      const priced = criteria({ fare: 10000 })
      // Equal on all four known axes, so neither dominates.
      expect(dominates(unpriced, priced)).toBe(false)
      expect(dominates(priced, unpriced)).toBe(false)
    })

    it('still compares the other axes when a fare is unknown', () => {
      const cheapLooking = criteria({ fare: null, boardings: 0 })
      expect(dominates(cheapLooking, criteria({ fare: 10000 }))).toBe(true)
    })

    it('compares fares when both are known', () => {
      expect(dominates(criteria({ fare: 3500 }), criteria({ fare: 10000 }))).toBe(true)
    })
  })
})

describe('rankScore', () => {
  it('prefers fewer boardings when everything else matches', () => {
    expect(rankScore(criteria({ boardings: 1 }))).toBeLessThan(rankScore(criteria({ boardings: 2 })))
  })

  it('charges walking more per metre than riding', () => {
    const walked = criteria({ rideDistanceM: 0, walkDistanceM: 1000 })
    const ridden = criteria({ rideDistanceM: 1000, walkDistanceM: 0 })
    expect(rankScore(walked)).toBeGreaterThan(rankScore(ridden))
  })

  it('charges each walk a fixed cost on top of its metres', () => {
    const once = criteria({ walks: 1 })
    const twice = criteria({ walks: 2 })
    expect(rankScore(twice) - rankScore(once)).toBe(WALK_LEG_COST_M)
  })

  it('treats an unknown fare as zero rather than throwing', () => {
    // Fare weight is 0 by default, so this is really asserting the null-guard.
    expect(() => rankScore(criteria({ fare: null }))).not.toThrow()
  })

  it('honours caller-supplied weights', () => {
    const walkHater = { ...DEFAULT_RANK_WEIGHTS, walkDistanceM: 100 }
    const base = criteria({ walkDistanceM: 500 })
    expect(rankScore(base, walkHater)).toBeGreaterThan(rankScore(base))
  })
})

describe('walking preference', () => {
  const longWalk = criteria({ boardings: 1, walkDistanceM: 800, rideDistanceM: 4000 })
  const extraBoarding = criteria({ boardings: 2, walkDistanceM: 100, rideDistanceM: 4500 })

  it('defaults to the same weights as AVERAGE', () => {
    expect(weightsForWalking('AVERAGE')).toEqual(DEFAULT_RANK_WEIGHTS)
  })

  /*
   * Both journeys remain non-dominated so both are found; walking preference
   * only changes which one ranks first.
   */
  it('flips which journey ranks first as walking gets less welcome', () => {
    const brisk = weightsForWalking('BRISK')
    expect(rankScore(longWalk, brisk)).toBeLessThan(rankScore(extraBoarding, brisk))

    const slow = weightsForWalking('SLOW')
    expect(rankScore(longWalk, slow)).toBeGreaterThan(rankScore(extraBoarding, slow))
  })

  it('charges more for walking at every step from BRISK to SLOWEST', () => {
    const scores = (['BRISK', 'AVERAGE', 'SLOW', 'SLOWEST'] as const)
      .map(p => rankScore(longWalk, weightsForWalking(p)))
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i]!).toBeGreaterThan(scores[i - 1]!)
    }
  })

  // SLOWEST must stay finite so a walk-only route remains rankable.
  it('leaves SLOWEST finite so a walk-only route is still rankable', () => {
    expect(Number.isFinite(rankScore(longWalk, weightsForWalking('SLOWEST')))).toBe(true)
  })

  // A cost per walk, not per metre, so how fast the rider walks does not move it.
  it('charges every walk the same fixed cost at every speed', () => {
    for (const level of ['BRISK', 'AVERAGE', 'SLOW', 'SLOWEST'] as const) {
      expect(weightsForWalking(level).walks).toBe(WALK_LEG_COST_M)
    }
  })

  it('leaves the other axes alone', () => {
    const slow = weightsForWalking('SLOW')
    expect(slow.rideDistanceM).toBe(DEFAULT_RANK_WEIGHTS.rideDistanceM)
    expect(slow.boardings).toBe(DEFAULT_RANK_WEIGHTS.boardings)
    expect(slow.waitS).toBe(DEFAULT_RANK_WEIGHTS.waitS)
  })
})
