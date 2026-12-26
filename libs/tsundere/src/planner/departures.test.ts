import { describe, expect, it } from 'vitest'
import type { RouteLeg } from '../router'
import { journeyArrivalS, resolveDepartures, clockOf, estimateJourney, transferSeconds } from './departures'
import { buildTripIndex, type TripPattern } from './trips'

const at = (h: number, m = 0) => h * 3600 + m * 60
const ALL_DAYS = 0b111
const WD = 0b100

const ride = (lineCode: string, stationIds: string[]): RouteLeg => ({
  type: 'RIDE',
  lineCode,
  operator: stationIds[0]!.split('-')[0]!,
  fromStationId: stationIds[0]!,
  toStationId: stationIds[stationIds.length - 1]!,
  stationIds,
  distanceM: 1000 * (stationIds.length - 1)
})

const walk = (from: string, to: string, distanceM = 240): RouteLeg => ({
  type: 'TRANSFER', fromStationId: from, toStationId: to, distanceM, noTap: false
})

/** Three stops, two trips an hour apart, with real per-stop arrivals. */
const mrt: TripPattern = {
  lineCode: 'M',
  stationIds: ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA'],
  trips: [
    { id: 'm6', dayMask: ALL_DAYS, departuresS: [at(6), at(6, 10), at(6, 20)], arrivalsS: [at(6), at(6, 9), at(6, 19)] },
    { id: 'm7', dayMask: ALL_DAYS, departuresS: [at(7), at(7, 10), at(7, 20)], arrivalsS: [at(7), at(7, 9), at(7, 19)] }
  ]
}

const index = (...patterns: TripPattern[]) => buildTripIndex(patterns)

describe('resolveDepartures', () => {
  // LRT Dukuh Atas to Sudirman, then towards Manggarai from platform 2 (crossing.ts). The 310 m
  // transfer is 4:19 at AVERAGE. Be at the approach 2:31 before departure to cross, or 3:29 for the
  // concourse.
  describe('across the level crossing at Sudirman', () => {
    const lrt = (arriveS: number): TripPattern => ({
      lineCode: 'BK',
      stationIds: ['LRTJBDB-SET', 'LRTJBDB-DKA'],
      trips: [{ id: 'lrt', dayMask: ALL_DAYS, departuresS: [arriveS - 180, arriveS] }]
    })
    const towardsManggarai: TripPattern = {
      lineCode: 'C',
      stationIds: ['KCI-SUD', 'KCI-MRI'],
      trips: [
        { id: 'k1000', dayMask: ALL_DAYS, departuresS: [at(10), at(10, 4)] },
        { id: 'k1010', dayMask: ALL_DAYS, departuresS: [at(10, 10), at(10, 14)] }
      ]
    }
    const legs = [
      ride('BK', ['LRTJBDB-SET', 'LRTJBDB-DKA']),
      walk('LRTJBDB-DKA', 'KCI-SUD', 310),
      ride('C', ['KCI-SUD', 'KCI-MRI'])
    ]
    const timeFrom = (arriveS: number, ...more: TripPattern[]) =>
      resolveDepartures(legs, index(lrt(arriveS), towardsManggarai, ...more), { departureS: at(9), dayMask: ALL_DAYS, upcomingPerLeg: 2 })[2]

    it('crosses when nothing is due', () => {
      const timing = timeFrom(at(9, 50))
      expect(timing?.tripId).toBe('k1000')
      expect(timing?.crossing).toEqual({ via: 'CROSSING', walkS: 21 })
    })

    // At the approach 9:59:19, but the 10:00 shut the crossing at 9:57:30.
    it('misses a train whose own closure has already shut the crossing', () => {
      const timing = timeFrom(at(9, 55))
      expect(timing?.tripId).toBe('k1010')
    })

    // KA Bandara passes at about 9:57:36, and its closure runs into the 10:00's.
    it('goes round by the concourse when a passing train shuts it early', () => {
      const bandara: TripPattern = {
        lineCode: 'A',
        stationIds: ['KCI-MRI', 'KCI-SUDB'],
        trips: [{ id: 'a954', dayMask: ALL_DAYS, departuresS: [at(9, 54), at(9, 58)] }]
      }
      expect(timeFrom(at(9, 51), bandara)?.crossing).toEqual({ via: 'CROSSING', walkS: 21 })
      const timing = timeFrom(at(9, 52), bandara)
      expect(timing?.tripId).toBe('k1000')
      expect(timing?.crossing).toEqual({ via: 'CONCOURSE', walkS: 209 })
    })

    it('publishes the latest arrival each train still connects from, and holds to it', () => {
      const connectBy = timeFrom(at(9, 50))?.upcoming?.map(departure => departure.connectByS)
      expect(connectBy).toEqual([at(9, 53) + 10, at(10, 3) + 10])
      expect(timeFrom(at(9, 53) + 10)?.tripId).toBe('k1000')
      expect(timeFrom(at(9, 53) + 11)?.tripId).toBe('k1010')
    })

    // At the approach 9:59:19, before the 10:00 leaves. Only the crossing is in the way.
    it('still lists the train the crossing shuts out, as an earlier one', () => {
      const timing = resolveDepartures(legs, index(lrt(at(9, 55)), towardsManggarai), {
        departureS: at(9), dayMask: ALL_DAYS, earlierWithinS: 5 * 60
      })[2]
      expect(timing?.tripId).toBe('k1010')
      expect(timing?.earlier?.map(departure => [departure.tripId, departure.connectByS])).toEqual([['k1000', at(9, 53) + 10]])
    })

    it('leaves a train from the near platform alone', () => {
      const towardsBniCity: TripPattern = {
        lineCode: 'C',
        stationIds: ['KCI-SUD', 'KCI-SUDB'],
        trips: [{ id: 'k1000w', dayMask: ALL_DAYS, departuresS: [at(10), at(10, 1)] }]
      }
      const timing = resolveDepartures(
        [legs[0]!, legs[1]!, ride('C', ['KCI-SUD', 'KCI-SUDB'])],
        index(lrt(at(9, 55)), towardsBniCity),
        { departureS: at(9), dayMask: ALL_DAYS }
      )[2]
      expect(timing?.tripId).toBe('k1000w')
      expect(timing?.crossing).toBeUndefined()
    })
  })

  // Timed on 2 Nov: 8:18, door to platform. The edge's 310 m says 4:19.
  describe('a change measured longer than its distance', () => {
    const krl: TripPattern = {
      lineCode: 'C',
      stationIds: ['KCI-MRI', 'KCI-SUD'],
      trips: [{ id: 'k954', dayMask: ALL_DAYS, departuresS: [at(9, 50), at(9, 54)] }]
    }
    const lrt: TripPattern = {
      lineCode: 'BK',
      stationIds: ['LRTJBDB-DKA', 'LRTJBDB-SET'],
      trips: [
        { id: 'l959', dayMask: ALL_DAYS, departuresS: [at(9, 59), at(10, 2)] },
        { id: 'l1006', dayMask: ALL_DAYS, departuresS: [at(10, 6), at(10, 9)] }
      ]
    }
    const change = [
      ride('C', ['KCI-MRI', 'KCI-SUD']),
      walk('KCI-SUD', 'LRTJBDB-DKA', 310),
      ride('BK', ['LRTJBDB-DKA', 'LRTJBDB-SET'])
    ]

    it('takes the train the walk can really reach', () => {
      const timings = resolveDepartures(change, index(krl, lrt), { departureS: at(9, 45), dayMask: ALL_DAYS })
      expect(timings[2]?.tripId).toBe('l1006')
      expect(timings[2]?.changeBeforeS).toBe(8 * 60)
    })

    it('still walks it at the pace the rider chose', () => {
      const allowance = (walking: 'BRISK' | 'SLOW') => resolveDepartures(
        change, index(krl, lrt), { departureS: at(9, 45), dayMask: ALL_DAYS, walking }
      )[2]?.changeBeforeS
      expect(allowance('BRISK')).toBe(384)
      expect(allowance('SLOW')).toBe(640)
    })

    // Towards BNI City, from exit C's own platform: no crossing.
    it('leaves the other way as the distance has it, which nobody has measured', () => {
      const back: TripPattern = {
        lineCode: 'C',
        stationIds: ['KCI-SUD', 'KCI-SUDB'],
        trips: [{ id: 'k1000', dayMask: ALL_DAYS, departuresS: [at(10), at(10, 1)] }]
      }
      const arrive: TripPattern = {
        lineCode: 'BK',
        stationIds: ['LRTJBDB-SET', 'LRTJBDB-DKA'],
        trips: [{ id: 'l952', dayMask: ALL_DAYS, departuresS: [at(9, 52), at(9, 55)] }]
      }
      const timings = resolveDepartures(
        [ride('BK', ['LRTJBDB-SET', 'LRTJBDB-DKA']), walk('LRTJBDB-DKA', 'KCI-SUD', 310), ride('C', ['KCI-SUD', 'KCI-SUDB'])],
        index(arrive, back),
        { departureS: at(9, 50), dayMask: ALL_DAYS }
      )
      expect(timings[2]?.tripId).toBe('k1000')
    })
  })

  it('boards the first trip at or after the rider sets off', () => {
    const [timing] = resolveDepartures(
      [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])], index(mrt), { departureS: at(5, 30), dayMask: ALL_DAYS }
    )
    expect(timing?.tripId).toBe('m6')
    expect(timing?.departureS).toBe(at(6))
  })

  it('takes the later trip when the earlier one has gone', () => {
    const [timing] = resolveDepartures(
      [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])], index(mrt), { departureS: at(6, 30), dayMask: ALL_DAYS }
    )
    expect(timing?.tripId).toBe('m7')
  })

  // The recorded arrival at FTM (06:09), not the departure (06:10).
  it('reports a real per-stop arrival where the feed has one', () => {
    const [timing] = resolveDepartures(
      [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])], index(mrt), { departureS: at(5), dayMask: ALL_DAYS }
    )
    expect(timing?.arrivalS).toBe(at(6, 9))
  })

  // KCI has no arrivals. Use the departure, never an invented dwell.
  it('falls back to the departure when no arrival was recorded', () => {
    const kci: TripPattern = {
      lineCode: 'B',
      stationIds: ['KCI-BOO', 'KCI-CLT'],
      trips: [{ id: 'b1', dayMask: ALL_DAYS, departuresS: [at(6), at(6, 12)] }]
    }
    const [timing] = resolveDepartures(
      [ride('B', ['KCI-BOO', 'KCI-CLT'])], index(kci), { departureS: at(5), dayMask: ALL_DAYS }
    )
    expect(timing?.arrivalS).toBe(at(6, 12))
  })

  describe('timing every stop', () => {
    // Boards mid-pattern: FTM is index 1 of the pattern, 0 of the leg.
    it('lines the stop times up with the leg, ends matching its own', () => {
      const [timing] = resolveDepartures(
        [ride('M', ['MRTJ-FTM', 'MRTJ-BLA'])], index(mrt), { departureS: at(5), dayMask: ALL_DAYS }
      )
      expect(timing?.stopsS).toEqual([at(6, 10), at(6, 19)])
      expect(timing?.stopsS[0]).toBe(timing?.departureS)
      expect(timing?.stopsS.at(-1)).toBe(timing?.arrivalS)
    })

    it('takes a recorded arrival at a stop between the ends', () => {
      const [timing] = resolveDepartures(
        [ride('M', ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA'])], index(mrt), { departureS: at(5), dayMask: ALL_DAYS }
      )
      expect(timing?.stopsS).toEqual([at(6), at(6, 9), at(6, 19)])
    })

    // No arrivals (KCI), so the departures stand.
    it('falls back to departures where no arrival was recorded', () => {
      const kci: TripPattern = {
        lineCode: 'B',
        stationIds: ['KCI-BOO', 'KCI-CLT', 'KCI-BJD'],
        trips: [{ id: 'b1', dayMask: ALL_DAYS, departuresS: [at(6), at(6, 12), at(6, 20)] }]
      }
      const [timing] = resolveDepartures(
        [ride('B', ['KCI-BOO', 'KCI-CLT', 'KCI-BJD'])], index(kci), { departureS: at(5), dayMask: ALL_DAYS }
      )
      expect(timing?.stopsS).toEqual([at(6), at(6, 12), at(6, 20)])
    })
  })

  it('carries the clock across a transfer at walking pace', () => {
    const feeder: TripPattern = {
      lineCode: 'C',
      stationIds: ['KCI-X', 'KCI-Y'],
      trips: [
        // Can't be made: alights 06:19, and the 240m walk ends 06:22.
        { id: 'c-early', dayMask: ALL_DAYS, departuresS: [at(6, 20), at(6, 30)] },
        { id: 'c-late', dayMask: ALL_DAYS, departuresS: [at(6, 40), at(6, 50)] }
      ]
    }
    // One trip covers all of LBB, FTM and BLA.
    const legs = [
      ride('M', ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA']),
      walk('MRTJ-BLA', 'KCI-X'),
      ride('C', ['KCI-X', 'KCI-Y'])
    ]
    const timings = resolveDepartures(legs, index(mrt, feeder), { departureS: at(5), dayMask: ALL_DAYS })

    expect(timings[0]?.arrivalS).toBe(at(6, 19))
    expect(timings[1]).toBeNull() // a walk is not a boarding
    expect(timings[2]?.tripId).toBe('c-late')
  })

  // A change at one station has no transfer leg, but still takes time.
  describe('charging for the change', () => {
    // Two lines at one station: RIDE then RIDE, with nothing between.
    const connecting: TripPattern = {
      lineCode: 'C',
      stationIds: ['MRTJ-FTM', 'KCI-Y'],
      trips: [
        // Leaves the second the M train arrives, 06:09.
        { id: 'c-same-second', dayMask: ALL_DAYS, departuresS: [at(6, 9), at(6, 15)] },
        { id: 'c-catchable', dayMask: ALL_DAYS, departuresS: [at(6, 25), at(6, 35)] }
      ]
    }

    it('will not board a train leaving the second the rider steps off', () => {
      const legs = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM']), ride('C', ['MRTJ-FTM', 'KCI-Y'])]
      const timings = resolveDepartures(legs, index(mrt, connecting), { departureS: at(5), dayMask: ALL_DAYS })

      expect(timings[0]?.arrivalS).toBe(at(6, 9))
      expect(timings[1]?.tripId).toBe('c-catchable')
    })

    // The first boarding is not a change.
    // KA Bandara at Manggarai is behind its own gates: charge 250m, not 100m.
    it('charges the gate line on a change onto a separately gated line', () => {
      const gated: TripPattern = {
        lineCode: 'G',
        stationIds: ['MRTJ-FTM', 'KCI-Y'],
        trips: [
          // Makes it with the paid-zone change (84s), not the gated one (209s).
          { id: 'g-close', dayMask: ALL_DAYS, departuresS: [at(6, 11), at(6, 20)] },
          { id: 'g-later', dayMask: ALL_DAYS, departuresS: [at(6, 30), at(6, 40)] }
        ]
      }
      const legs = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM']), ride('G', ['MRTJ-FTM', 'KCI-Y'])]
      const plain = resolveDepartures(legs, index(mrt, gated), { departureS: at(5), dayMask: ALL_DAYS })
      const gatedTimings = resolveDepartures(legs, index(mrt, gated), { departureS: at(5), dayMask: ALL_DAYS, gatedLines: new Set(['G']) })

      expect(plain[1]?.tripId).toBe('g-close')
      expect(gatedTimings[1]?.tripId).toBe('g-later')
    })

    // So clients apply the engine's rule, not their own.
    it('publishes the change it charged into each later ride, and none into the first', () => {
      const legs = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM']), ride('C', ['MRTJ-FTM', 'KCI-Y'])]
      const timings = resolveDepartures(legs, index(mrt, connecting), { departureS: at(5), dayMask: ALL_DAYS })
      expect(timings[0]).not.toHaveProperty('changeBeforeS')
      // 100m at 1.2 m/s.
      expect(timings[1]?.changeBeforeS).toBe(84)
    })

    it('publishes the walk at the rider\'s own pace', () => {
      const legs = [
        ride('M', ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA']),
        walk('MRTJ-BLA', 'KCI-X'),
        ride('C', ['KCI-X', 'KCI-Y'])
      ]
      const trains: TripPattern = { lineCode: 'C', stationIds: ['KCI-X', 'KCI-Y'], trips: [{ id: 'c', dayMask: ALL_DAYS, departuresS: [at(7), at(7, 10)] }] }
      const brisk = resolveDepartures(legs, index(mrt, trains), { departureS: at(5), dayMask: ALL_DAYS, walking: 'BRISK' })
      const slow = resolveDepartures(legs, index(mrt, trains), { departureS: at(5), dayMask: ALL_DAYS, walking: 'SLOW' })
      expect(brisk[2]?.changeBeforeS).toBeLessThan(slow[2]!.changeBeforeS!)
      // From alighting, not from the next departure.
      expect(brisk[2]!.departureS - brisk[0]!.arrivalS).toBeGreaterThan(brisk[2]!.changeBeforeS!)
    })

    it('does not charge the first boarding', () => {
      const [timing] = resolveDepartures(
        [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])], index(mrt), { departureS: at(6), dayMask: ALL_DAYS }
      )
      expect(timing?.departureS).toBe(at(6))
    })

    // 0 means unmeasured, never "no walk".
    it('floors an unmeasured transfer rather than crossing it instantly', () => {
      const legs = [
        ride('M', ['MRTJ-LBB', 'MRTJ-FTM']),
        walk('MRTJ-FTM', 'MRTJ-FTM', 0),
        ride('C', ['MRTJ-FTM', 'KCI-Y'])
      ]
      const timings = resolveDepartures(legs, index(mrt, connecting), { departureS: at(5), dayMask: ALL_DAYS })
      expect(timings[2]?.tripId).toBe('c-catchable')
    })

    // Only the walking pace differs.
    it('lets a brisk rider make a connection a slow one misses', () => {
      const tight: TripPattern = {
        lineCode: 'C',
        stationIds: ['KCI-X', 'KCI-Y'],
        // From 06:19, the 240m walk ends 06:21:40 at BRISK and 06:23:27 at SLOW.
        trips: [
          { id: 'tight', dayMask: ALL_DAYS, departuresS: [at(6, 22), at(6, 30)] },
          { id: 'next', dayMask: ALL_DAYS, departuresS: [at(6, 45), at(6, 55)] }
        ]
      }
      const legs = [
        ride('M', ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA']),
        walk('MRTJ-BLA', 'KCI-X'),
        ride('C', ['KCI-X', 'KCI-Y'])
      ]
      const brisk = resolveDepartures(legs, index(mrt, tight), { departureS: at(5), dayMask: ALL_DAYS, walking: 'BRISK' })
      const slow = resolveDepartures(legs, index(mrt, tight), { departureS: at(5), dayMask: ALL_DAYS, walking: 'SLOW' })

      expect(brisk[2]?.tripId).toBe('tight')
      expect(slow[2]?.tripId).toBe('next')
    })

    // From 06:19, 250m ends 06:23:38 at SLOW and 06:24:58 at SLOWEST.
    it('lets a slow rider make a connection the slowest one misses', () => {
      const tight: TripPattern = {
        lineCode: 'C',
        stationIds: ['KCI-X', 'KCI-Y'],
        trips: [
          { id: 'tight', dayMask: ALL_DAYS, departuresS: [at(6, 24) + 30, at(6, 30)] },
          { id: 'next', dayMask: ALL_DAYS, departuresS: [at(6, 45), at(6, 55)] }
        ]
      }
      const legs = [
        ride('M', ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA']),
        walk('MRTJ-BLA', 'KCI-X'),
        ride('C', ['KCI-X', 'KCI-Y'])
      ]
      const slow = resolveDepartures(legs, index(mrt, tight), { departureS: at(5), dayMask: ALL_DAYS, walking: 'SLOW' })
      const slowest = resolveDepartures(legs, index(mrt, tight), { departureS: at(5), dayMask: ALL_DAYS, walking: 'SLOWEST' })

      expect(slow[2]?.tripId).toBe('tight')
      expect(slowest[2]?.tripId).toBe('next')
    })

    // The doors still have to open.
    it('never lets a change take less than a minute', () => {
      const justUnder: TripPattern = {
        lineCode: 'C',
        stationIds: ['MRTJ-FTM', 'KCI-Y'],
        trips: [
          // 30s after the arrival: too soon at any pace.
          { id: 'too-soon', dayMask: ALL_DAYS, departuresS: [at(6, 9) + 30, at(6, 20)] },
          { id: 'after-floor', dayMask: ALL_DAYS, departuresS: [at(6, 12), at(6, 22)] }
        ]
      }
      const legs = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM']), ride('C', ['MRTJ-FTM', 'KCI-Y'])]
      const timings = resolveDepartures(
        legs, index(mrt, justUnder), { departureS: at(5), dayMask: ALL_DAYS, walking: 'BRISK' }
      )
      expect(timings[1]?.tripId).toBe('after-floor')
    })
  })

  // Which train this is, as the feed signs it.
  describe('reporting the boarded train', () => {
    const signed: TripPattern = {
      lineCode: 'C',
      stationIds: ['KCI-CUK', 'KCI-JNG'],
      trips: [
        { id: 'kpb', dayMask: ALL_DAYS, headsign: 'Kampung Bandan', departuresS: [at(6), at(6, 20)] },
        { id: 'ak', dayMask: ALL_DAYS, headsign: 'Angke', departuresS: [at(7), at(7, 20)] }
      ]
    }

    it('carries the headsign of the trip it actually boarded', () => {
      const legs = [ride('C', ['KCI-CUK', 'KCI-JNG'])]
      expect(resolveDepartures(legs, index(signed), { departureS: at(5), dayMask: ALL_DAYS })[0]?.headsign)
        .toBe('Kampung Bandan')
      // An hour later it is another train, signed differently.
      expect(resolveDepartures(legs, index(signed), { departureS: at(6, 30), dayMask: ALL_DAYS })[0]?.headsign)
        .toBe('Angke')
    })

    it('omits the headsign where the feed does not sign the trip', () => {
      const [timing] = resolveDepartures(
        [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])], index(mrt), { departureS: at(5), dayMask: ALL_DAYS }
      )
      expect(timing?.headsign).toBeUndefined()
    })
  })

  // Setiabudi to Dukuh Atas: a Cibubur train works as well as a Bekasi one.
  describe('a trunk two lines share', () => {
    const trunk = ['LRTJBDB-SET', 'LRTJBDB-DKA']
    const bk: TripPattern = {
      lineCode: 'BK',
      stationIds: ['LRTJBDB-KUA', ...trunk],
      trips: [{ id: 'bk', dayMask: ALL_DAYS, departuresS: [at(18, 46), at(18, 49), at(18, 52)] }]
    }
    const cb: TripPattern = {
      lineCode: 'CB',
      stationIds: ['LRTJBDB-KUN', ...trunk],
      trips: [{ id: 'cb', dayMask: ALL_DAYS, departuresS: [at(18, 42), at(18, 45), at(18, 48)] }]
    }

    it('boards the other line when it leaves first, and says so', () => {
      const [timing] = resolveDepartures(
        [ride('BK', trunk)], index(bk, cb), { departureS: at(18, 40), dayMask: ALL_DAYS }
      )
      expect(timing?.tripId).toBe('cb')
      expect(timing?.lineCode).toBe('CB')
      expect(timing?.departureS).toBe(at(18, 45))
    })

    it('reports the leg\'s own line when that is the train caught', () => {
      const [timing] = resolveDepartures(
        [ride('BK', trunk)], index(bk, cb), { departureS: at(18, 46), dayMask: ALL_DAYS }
      )
      expect(timing?.lineCode).toBe('BK')
    })

    it('refuses the other line where it branches off before the alighting stop', () => {
      const leg = [ride('BK', ['LRTJBDB-KUA', ...trunk])]
      const [timing] = resolveDepartures(leg, index(bk, cb), { departureS: at(18, 40), dayMask: ALL_DAYS })
      expect(timing?.tripId).toBe('bk')
    })

    it('does not call a train the last when the other line runs later', () => {
      const [timing] = resolveDepartures(
        [ride('CB', trunk)], index(bk, cb), { departureS: at(18, 40), dayMask: ALL_DAYS }
      )
      expect(timing?.tripId).toBe('cb')
      expect(timing?.lastOfDay).toBeUndefined()
    })

    // It shares the track, not the fare.
    it('never swaps onto or off a separately gated line', () => {
      const gatedLines = new Set(['CB'])
      const onto = resolveDepartures(
        [ride('BK', trunk)], index(bk, cb), { departureS: at(18, 40), dayMask: ALL_DAYS, gatedLines }
      )
      expect(onto[0]?.tripId).toBe('bk')
      const off = resolveDepartures(
        [ride('CB', trunk)], index(bk, cb), { departureS: at(18, 46), dayMask: ALL_DAYS, gatedLines }
      )
      expect(off[0]).toBeNull()
    })
  })

  // The "all departures" list under a leg.
  describe('listing the trains after the caught one', () => {
    const every = (lineCode: string, stationIds: string[], times: number[], extra: Partial<TripPattern['trips'][number]> = {}): TripPattern => ({
      lineCode,
      stationIds,
      trips: times.map((t, i) => ({
        id: `${lineCode}${i}`,
        dayMask: ALL_DAYS,
        departuresS: stationIds.map((_, s) => t + s * 600),
        ...extra
      }))
    })
    const line = every('C', ['KCI-A', 'KCI-B'], [at(7), at(7, 10), at(7, 20), at(7, 30), at(7, 40)])
    const leg = [ride('C', ['KCI-A', 'KCI-B'])]

    it('lists nothing unless asked', () => {
      const [timing] = resolveDepartures(leg, index(line), { departureS: at(6), dayMask: ALL_DAYS })
      expect(timing?.upcoming).toBeUndefined()
    })

    it('starts with the train caught and lists the next ones in order', () => {
      const [timing] = resolveDepartures(leg, index(line), { departureS: at(7, 5), dayMask: ALL_DAYS, upcomingPerLeg: 3 })
      expect(timing?.upcoming?.map(d => d.tripId)).toEqual(['C1', 'C2', 'C3'])
      expect(timing?.upcoming?.[0]).toMatchObject({
        departureS: timing?.departureS,
        arrivalS: timing?.arrivalS,
        tripId: timing?.tripId,
        lineCode: 'C'
      })
      expect(timing?.upcoming?.[1]).toMatchObject({ departureS: at(7, 20), arrivalS: at(7, 30) })
    })

    it('stops at the end of the day rather than padding', () => {
      const [timing] = resolveDepartures(leg, index(line), { departureS: at(7, 35), dayMask: ALL_DAYS, upcomingPerLeg: 4 })
      expect(timing?.upcoming?.map(d => d.tripId)).toEqual(['C4'])
    })

    // The soonest few can all come from one pattern, so merge, never concatenate.
    it('merges the patterns that serve the leg, soonest first', () => {
      const full = every('C', ['KCI-A', 'KCI-B', 'KCI-Z'], [at(7), at(7, 30)])
      const shortRun = every('C', ['KCI-A', 'KCI-B'], [at(7, 10), at(7, 20)])
      const short = { ...shortRun, trips: shortRun.trips.map(trip => ({ ...trip, id: `short-${trip.id}` })) }
      const [timing] = resolveDepartures(leg, index(full, short), { departureS: at(6), dayMask: ALL_DAYS, upcomingPerLeg: 4 })
      expect(timing?.upcoming?.map(d => d.departureS)).toEqual([at(7), at(7, 10), at(7, 20), at(7, 30)])
    })

    // One vehicle on two patterns is one train.
    it('lists a train once when two patterns resolve to it', () => {
      const a = every('C', ['KCI-A', 'KCI-B'], [at(7), at(7, 10)])
      const b: TripPattern = { ...a, stationIds: ['KCI-A', 'KCI-B', 'KCI-Z'], trips: a.trips.map(trip => ({ ...trip, departuresS: [...trip.departuresS, trip.departuresS[1]! + 600] })) }
      const [timing] = resolveDepartures(leg, index(a, b), { departureS: at(6), dayMask: ALL_DAYS, upcomingPerLeg: 4 })
      expect(timing?.upcoming?.map(d => d.tripId)).toEqual(['C0', 'C1'])
    })

    it('includes the other line on a shared trunk, under its own line', () => {
      const trunk = ['LRTJBDB-SET', 'LRTJBDB-DKA']
      const bk = every('BK', trunk, [at(18, 49), at(18, 59)])
      const cb = every('CB', trunk, [at(18, 45), at(18, 55)])
      const [timing] = resolveDepartures([ride('BK', trunk)], index(bk, cb), { departureS: at(18, 40), dayMask: ALL_DAYS, upcomingPerLeg: 4 })
      expect(timing?.upcoming?.map(d => d.lineCode)).toEqual(['CB', 'BK', 'CB', 'BK'])
    })

    it('refuses a train that branches off before the alighting stop', () => {
      const branch = every('D', ['KCI-A', 'KCI-Q'], [at(7, 1)])
      const [timing] = resolveDepartures(leg, index(line, branch), { departureS: at(6), dayMask: ALL_DAYS, upcomingPerLeg: 3 })
      expect(timing?.upcoming?.map(d => d.tripId)).toEqual(['C0', 'C1', 'C2'])
    })

    it('respects the day mask', () => {
      const weekday = every('C', ['KCI-A', 'KCI-B'], [at(7, 5)], { dayMask: WD })
      const [timing] = resolveDepartures(leg, index(line, weekday), { departureS: at(7), dayMask: 0b010, upcomingPerLeg: 3 })
      expect(timing?.upcoming?.map(d => d.tripId)).toEqual(['C0', 'C1', 'C2'])
    })

    it('carries the headsign of each train', () => {
      const signed = every('C', ['KCI-A', 'KCI-B'], [at(7)], { headsign: 'Angke' })
      const [timing] = resolveDepartures(leg, index(signed), { departureS: at(6), dayMask: ALL_DAYS, upcomingPerLeg: 2 })
      expect(timing?.upcoming?.[0]?.headsign).toBe('Angke')
    })

    // Never list a train the rider can't reach.
    it('anchors a later leg on the clock the rider reaches its platform', () => {
      const feeder = every('M', ['MRTJ-X', 'KCI-A'], [at(6, 50)])
      const timings = resolveDepartures(
        [ride('M', ['MRTJ-X', 'KCI-A']), ride('C', ['KCI-A', 'KCI-B'])],
        index(feeder, line),
        // Alights 07:00, so the change rules out the 07:00.
        { departureS: at(6), dayMask: ALL_DAYS, upcomingPerLeg: 2 }
      )
      expect(timings[1]?.upcoming?.map(d => d.tripId)).toEqual(['C1', 'C2'])
    })

    // Every train listed on the leg before needs an onward train here.
    it('runs a later leg on until it covers the previous leg\'s last train', () => {
      const feeder = every('M', ['MRTJ-X', 'KCI-A'], [at(6, 40), at(6, 50), at(7), at(7, 10)])
      const onward = every('C', ['KCI-A', 'KCI-B'], [at(7), at(7, 5), at(7, 10), at(7, 15), at(7, 20), at(7, 25), at(7, 30), at(7, 35), at(7, 40), at(7, 45)])
      const timings = resolveDepartures(
        [ride('M', ['MRTJ-X', 'KCI-A']), ride('C', ['KCI-A', 'KCI-B'])],
        index(feeder, onward),
        { departureS: at(6, 30), dayMask: ALL_DAYS, upcomingPerLeg: 4 }
      )
      // M3 lands 07:20 and first makes the 07:25, so list four from there.
      expect(timings[0]?.upcoming?.at(-1)?.arrivalS).toBe(at(7, 20))
      expect(timings[1]?.upcoming?.map(d => d.tripId)).toEqual(['C0', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8'])
    })

    it('stops extending a later leg at the cap', () => {
      const feeder = every('M', ['MRTJ-X', 'KCI-A'], [at(6, 40), at(9)])
      const onward = every('C', ['KCI-A', 'KCI-B'], Array.from({ length: 30 }, (_, i) => at(7) + i * 300))
      const timings = resolveDepartures(
        [ride('M', ['MRTJ-X', 'KCI-A']), ride('C', ['KCI-A', 'KCI-B'])],
        index(feeder, onward),
        { departureS: at(6, 30), dayMask: ALL_DAYS, upcomingPerLeg: 2 }
      )
      expect(timings[1]?.upcoming).toHaveLength(8)
    })

    it('lists nothing on an untimed leg', () => {
      const [timing] = resolveDepartures([ride('9C', ['TJ-A', 'TJ-B'])], index(line), { departureS: at(6), dayMask: ALL_DAYS, upcomingPerLeg: 3 })
      expect(timing).toBeNull()
    })

    it('keeps times past midnight above DAY_S', () => {
      const late = every('B', ['KCI-JAKK', 'KCI-CLT'], [at(23, 40), at(23, 55)])
      const [timing] = resolveDepartures([ride('B', ['KCI-JAKK', 'KCI-CLT'])], index(late), { departureS: at(23, 30), dayMask: ALL_DAYS, upcomingPerLeg: 3 })
      expect(timing?.upcoming?.at(-1)?.arrivalS).toBe(at(24, 5))
    })
  })

  // OTW pressed at 09.32 while the 09.30 still has its doors open.
  describe('listing the trains due just before the caught one', () => {
    const every = (lineCode: string, stationIds: string[], times: number[]): TripPattern => ({
      lineCode,
      stationIds,
      trips: times.map((t, i) => ({ id: `${lineCode}${i}`, dayMask: ALL_DAYS, departuresS: stationIds.map((_, s) => t + s * 600) }))
    })
    const line = every('C', ['KCI-A', 'KCI-B'], [at(7), at(7, 10), at(7, 20)])
    const leg = [ride('C', ['KCI-A', 'KCI-B'])]

    it('lists nothing unless asked', () => {
      const [timing] = resolveDepartures(leg, index(line), { departureS: at(7, 12), dayMask: ALL_DAYS })
      expect(timing?.earlier).toBeUndefined()
    })

    it('lists the trains inside the window, never the caught one', () => {
      const [timing] = resolveDepartures(leg, index(line), { departureS: at(7, 12), dayMask: ALL_DAYS, earlierWithinS: 300 })
      expect(timing?.tripId).toBe('C2')
      expect(timing?.earlier?.map(d => d.tripId)).toEqual(['C1'])
      expect(timing?.earlier?.[0]).toMatchObject({ departureS: at(7, 10), arrivalS: at(7, 20), lineCode: 'C' })
    })

    it('leaves the field off when nothing is inside the window', () => {
      const [timing] = resolveDepartures(leg, index(line), { departureS: at(7, 16), dayMask: ALL_DAYS, earlierWithinS: 300 })
      expect(timing?.earlier).toBeUndefined()
    })

    it('never moves the train caught or the clock', () => {
      const legs = [ride('C', ['KCI-A', 'KCI-B']), walk('KCI-B', 'KCI-C'), ride('C', ['KCI-C', 'KCI-D'])]
      const onward = every('C', ['KCI-C', 'KCI-D'], [at(7, 30), at(7, 40)])
      const options = { departureS: at(7, 12), dayMask: ALL_DAYS, upcomingPerLeg: 3 }
      const plain = resolveDepartures(legs, index(line, onward), options)
      const withEarlier = resolveDepartures(legs, index(line, onward), { ...options, earlierWithinS: 300 })
      expect(withEarlier.map(t => t && { ...t, earlier: undefined })).toEqual(plain.map(t => t && { ...t, earlier: undefined }))
    })

    // The late feeder arrives earlier, so list the train it connects to.
    it('reaches a later leg back to what the earliest earlier train connects to', () => {
      const feeder = every('M', ['MRTJ-X', 'KCI-A'], [at(6, 45), at(6, 55)])
      const timings = resolveDepartures(
        [ride('M', ['MRTJ-X', 'KCI-A']), ride('C', ['KCI-A', 'KCI-B'])],
        index(feeder, line),
        // M0 lands 06.55; M1 lands 07.05 and makes the 07.10.
        { departureS: at(6, 48), dayMask: ALL_DAYS, earlierWithinS: 300 }
      )
      expect(timings[0]?.earlier?.map(d => d.tripId)).toEqual(['M0'])
      expect(timings[1]?.tripId).toBe('C1')
      expect(timings[1]?.earlier?.map(d => d.tripId)).toEqual(['C0'])
    })
  })

  it('respects the day mask', () => {
    const weekdayOnly: TripPattern = {
      ...mrt,
      trips: [{ id: 'wd', dayMask: WD, departuresS: [at(6), at(6, 10), at(6, 20)] }]
    }
    const legs = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])]
    expect(resolveDepartures(legs, index(weekdayOnly), { departureS: at(5), dayMask: WD })[0]).not.toBeNull()
    expect(resolveDepartures(legs, index(weekdayOnly), { departureS: at(5), dayMask: 0b010 })[0]).toBeNull()
  })

  // Never invent times for legs with none.
  describe('refusing to invent a time', () => {
    it('leaves a leg untimed when no single trip covers its whole run', () => {
      // Serves LBB and BLA, but not through FTM in one run.
      const gapped: TripPattern = {
        lineCode: 'M',
        stationIds: ['MRTJ-LBB', 'MRTJ-BLA'],
        trips: [{ id: 'skip', dayMask: ALL_DAYS, departuresS: [at(6), at(6, 20)] }]
      }
      const [timing] = resolveDepartures(
        [ride('M', ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA'])], index(gapped),
        { departureS: at(5), dayMask: ALL_DAYS }
      )
      expect(timing).toBeNull()
    })

    it('leaves a leg untimed when its line has no timetable at all', () => {
      const [timing] = resolveDepartures(
        [ride('9C', ['TJ-A', 'TJ-B'])], index(mrt), { departureS: at(6), dayMask: ALL_DAYS }
      )
      expect(timing).toBeNull()
    })

    // The arrival at the next leg is unknown, so leave it untimed.
    it('stops timing every leg after an untimed one', () => {
      const legs = [ride('9C', ['TJ-A', 'MRTJ-LBB']), ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])]
      const timings = resolveDepartures(legs, index(mrt), { departureS: at(5), dayMask: ALL_DAYS })

      expect(timings[0]).toBeNull()
      // M has a timetable, but its start is unknown.
      expect(timings[1]).toBeNull()
    })

    it('reports nothing at all when no timetable was loaded', () => {
      const timings = resolveDepartures(
        [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])], index(), { departureS: at(6), dayMask: ALL_DAYS }
      )
      expect(timings).toEqual([null])
    })
  })

  // Seconds run past DAY_S so they always increase. clockOf folds them back.
  describe('crossing midnight', () => {
    const overnight: TripPattern = {
      lineCode: 'B',
      stationIds: ['KCI-JAKK', 'KCI-CLT'],
      trips: [{ id: 'last', dayMask: ALL_DAYS, departuresS: [at(23, 48), at(24, 23)] }]
    }

    it('keeps the arrival past DAY_S rather than wrapping it', () => {
      const [timing] = resolveDepartures(
        [ride('B', ['KCI-JAKK', 'KCI-CLT'])], index(overnight),
        { departureS: at(23), dayMask: ALL_DAYS }
      )
      expect(timing?.arrivalS).toBe(at(24, 23))
      expect(timing!.arrivalS).toBeGreaterThan(timing!.departureS)
    })

    it('folds back to a wall clock only for display', () => {
      expect(clockOf(at(24, 23))).toBe(at(0, 23))
      expect(clockOf(at(6))).toBe(at(6))
    })
  })
})

describe('transferSeconds', () => {
  const leg = { fromStationId: 'A', toStationId: 'B', distanceM: 600, noTap: false }

  it('walks the distance at the rider\'s pace', () => {
    expect(transferSeconds(leg)).toBe(500)
    expect(transferSeconds(leg, 'BRISK')).toBe(400)
    expect(transferSeconds(leg, 'SLOWEST')).toBe(858)
  })

  it('never goes below the in-station allowance, which is shorter inside the paid zone', () => {
    const unmeasured = { ...leg, distanceM: 0 }
    expect(transferSeconds(unmeasured)).toBeGreaterThan(60)
    expect(transferSeconds({ ...unmeasured, noTap: true })).toBeLessThan(transferSeconds(unmeasured))
  })

  it('is the change resolveDepartures charges for the same walk', () => {
    const trips = buildTripIndex([
      { lineCode: 'X', stationIds: ['O', 'A'], trips: [{ id: 'x', dayMask: 7, departuresS: [0, 600] }] },
      { lineCode: 'Y', stationIds: ['B', 'D'], trips: [{ id: 'y', dayMask: 7, departuresS: [7200, 7800] }] }
    ])
    const legs: RouteLeg[] = [ride('X', ['O', 'A']), { type: 'TRANSFER', ...leg }, ride('Y', ['B', 'D'])]
    for (const walking of ['BRISK', 'AVERAGE', 'SLOW', 'SLOWEST'] as const) {
      expect(resolveDepartures(legs, trips, { departureS: 0, dayMask: 7, walking })[2]?.changeBeforeS).toBe(transferSeconds(leg, walking))
    }
  })
})

describe('journeyArrivalS', () => {
  const legs = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM']), walk('MRTJ-FTM', 'KCI-X'), ride('C', ['KCI-X', 'KCI-Y'])]

  it('reports the last ride leg\'s arrival when every ride is timed', () => {
    const timings = [
      { lineCode: 'M', departureS: at(6), arrivalS: at(6, 9), stopsS: [at(6), at(6, 9)], tripId: 'a' },
      null,
      { lineCode: 'C', departureS: at(6, 20), arrivalS: at(6, 40), stopsS: [at(6, 20), at(6, 40)], tripId: 'b' }
    ]
    expect(journeyArrivalS(legs, timings)).toBe(at(6, 40))
  })

  // Never skip an untimed leg in the total.
  it('reports nothing when any ride leg is untimed', () => {
    const timings = [{ lineCode: 'M', departureS: at(6), arrivalS: at(6, 9), stopsS: [at(6), at(6, 9)], tripId: 'a' }, null, null]
    expect(journeyArrivalS(legs, timings)).toBeNull()
  })
})

// Whether this is the last train tonight that makes the leg.
describe('last train of the day', () => {
  const leg = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA'])]

  it('flags the last trip and not the one before it', () => {
    const [early] = resolveDepartures(leg, index(mrt), { departureS: at(5), dayMask: ALL_DAYS })
    const [late] = resolveDepartures(leg, index(mrt), { departureS: at(6, 30), dayMask: ALL_DAYS })
    expect(early?.lastOfDay).toBeUndefined()
    expect(late?.lastOfDay).toBe(true)
  })

  // 00.13 is stored as 780, but is still later tonight than 23.50.
  it('counts a trip that starts after midnight as later tonight', () => {
    const night: TripPattern = {
      lineCode: 'M',
      stationIds: ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA'],
      trips: [
        { id: 'n1', dayMask: ALL_DAYS, departuresS: [at(0, 13), at(0, 23), at(0, 33)] },
        { id: 'n0', dayMask: ALL_DAYS, departuresS: [at(23, 50), at(24), at(24, 10)] }
      ]
    }
    const [timing] = resolveDepartures(leg, index(night), { departureS: at(23, 45), dayMask: ALL_DAYS })
    expect(timing?.tripId).toBe('n0')
    expect(timing?.lastOfDay).toBeUndefined()
  })

  // It turns short before the rider's stop.
  it('ignores a later trip that does not go far enough', () => {
    const shortTurn: TripPattern = {
      lineCode: 'M',
      stationIds: ['MRTJ-LBB', 'MRTJ-FTM'],
      trips: [{ id: 's8', dayMask: ALL_DAYS, departuresS: [at(8), at(8, 10)] }]
    }
    const [timing] = resolveDepartures(leg, index(mrt, shortTurn), { departureS: at(6, 30), dayMask: ALL_DAYS })
    expect(timing?.tripId).toBe('m7')
    expect(timing?.lastOfDay).toBe(true)
  })

  // Only count trips on the requested days.
  it('ignores a later trip that does not run that day', () => {
    const weekdayLate: TripPattern = {
      lineCode: 'M',
      stationIds: ['MRTJ-LBB', 'MRTJ-FTM', 'MRTJ-BLA'],
      trips: [{ id: 'w9', dayMask: WD, departuresS: [at(9), at(9, 10), at(9, 20)] }]
    }
    const [timing] = resolveDepartures(leg, index(mrt, weekdayLate), { departureS: at(6, 30), dayMask: 0b001 })
    expect(timing?.lastOfDay).toBe(true)
  })
})

describe('estimateJourney', () => {
  const bus = (stationIds: string[]) => ride('1', stationIds)
  const tj = ['TJ-A', 'TJ-B', 'TJ-C']
  /** A 5 min wait and a 20 min ride for any TJ leg, null for the rest. */
  const estimateUntimed = (leg: Extract<RouteLeg, { type: 'RIDE' }>) =>
    (leg.operator === 'TJ' ? { waitS: 300, rideS: 1200 } : null)

  it('estimates a leg no trip covers: the wait, then the ride', () => {
    const estimate = estimateJourney([bus(tj)], index(mrt), { departureS: at(8), dayMask: ALL_DAYS, estimateUntimed })
    expect(estimate).toEqual({ arrivalS: at(8, 25), rideS: [1200] })
  })

  it('keeps the clock going into the train after the bus', () => {
    // Off the bus at 05:45, walk to LBB, catch the 06:00.
    const legs = [bus(tj), walk('TJ-C', 'MRTJ-LBB'), ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])]
    const estimate = estimateJourney(legs, index(mrt), { departureS: at(5, 20), dayMask: ALL_DAYS, estimateUntimed })
    expect(estimate?.arrivalS).toBe(at(6, 9))
    expect(estimate?.rideS).toEqual([1200, null, null])
  })

  it('gives up when the estimated clock misses the last train', () => {
    const legs = [bus(tj), walk('TJ-C', 'MRTJ-LBB'), ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])]
    expect(estimateJourney(legs, index(mrt), { departureS: at(6, 50), dayMask: ALL_DAYS, estimateUntimed })).toBeNull()
  })

  it('gives up when the hook cannot estimate a leg', () => {
    const legs = [bus(tj)]
    expect(estimateJourney(legs, index(mrt), { departureS: at(8), dayMask: ALL_DAYS, estimateUntimed: () => null })).toBeNull()
  })

  it('returns nothing for a journey the timetable already times', () => {
    const legs = [ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])]
    expect(estimateJourney(legs, index(mrt), { departureS: at(5), dayMask: ALL_DAYS, estimateUntimed })).toBeNull()
  })

  it('never estimates through resolveDepartures without the hook', () => {
    const timings = resolveDepartures([bus(tj), ride('M', ['MRTJ-LBB', 'MRTJ-FTM'])], index(mrt), { departureS: at(5), dayMask: ALL_DAYS })
    expect(timings).toEqual([null, null])
  })

  it('charges the change between two estimated rides', () => {
    const legs = [bus(tj), ride('2', ['TJ-C', 'TJ-D'])]
    const estimate = estimateJourney(legs, index(), { departureS: at(8), dayMask: ALL_DAYS, estimateUntimed })
    // 25 min, a change at the same halte, then 25 min more.
    expect(estimate!.arrivalS).toBeGreaterThan(at(8, 50))
  })
})

describe('resolveDepartures changing platforms across the station', () => {
  const at2 = (h: number, m = 0) => h * 3600 + m * 60
  const towardsSenen: TripPattern = {
    lineCode: 'C',
    stationIds: ['KCI-KLD', 'KCI-JNG', 'KCI-POK'],
    trips: [{ id: '6019', dayMask: ALL_DAYS, departuresS: [at2(8, 29), at2(8, 33), at2(8, 36)] }]
  }
  const towardsManggaraiThrough: TripPattern = {
    lineCode: 'C',
    stationIds: ['KCI-KLD', 'KCI-JNG', 'KCI-MTR'],
    trips: [{ id: '5051', dayMask: ALL_DAYS, departuresS: [at2(8, 29), at2(8, 33), at2(8, 36)] }]
  }
  const fromJatinegara: TripPattern = {
    lineCode: 'C',
    stationIds: ['KCI-JNG', 'KCI-MTR', 'KCI-MRI'],
    trips: [
      { id: '5053', dayMask: ALL_DAYS, departuresS: [at2(8, 35), at2(8, 38), at2(8, 42)] },
      { id: '5529', dayMask: ALL_DAYS, departuresS: [at2(8, 41), at2(8, 44), at2(8, 48)] }
    ]
  }
  const legs = [ride('C', ['KCI-KLD', 'KCI-JNG']), ride('C', ['KCI-JNG', 'KCI-MTR', 'KCI-MRI'])]
  const platforms = new Map([['KCI-JNG:C:KCI-MTR', '2'], ['KCI-JNG:C:KCI-POK', '5']])
  const options = { departureS: at2(8, 25), dayMask: ALL_DAYS, platforms }

  it('charges the walk across Jatinegara from the Senen platform to the Manggarai one', () => {
    const timings = resolveDepartures(legs, index(towardsSenen, fromJatinegara), options)
    expect(timings[0]?.tripId).toBe('6019')
    expect(timings[1]?.tripId).toBe('5529')
  })

  it('keeps the short change on one platform', () => {
    const timings = resolveDepartures(legs, index(towardsManggaraiThrough, fromJatinegara), options)
    expect(timings[0]?.tripId).toBe('5051')
    expect(timings[1]?.tripId).toBe('5053')
  })
})

describe('resolveDepartures with platforms keyed by where a train came from', () => {
  const at3 = (h: number, m = 0) => h * 3600 + m * 60
  const platforms = new Map([
    ['KCI-JNG:C:KCI-MTR', '2'],
    ['KCI-JNG:C:KCI-POK', '5'],
    ['KCI-JNG:C:KCI-KLD<KCI-MTR', '1'],
    ['KCI-JNG:C:KCI-KLD<KCI-POK', '6']
  ])
  const options = { departureS: at3(8, 25), dayMask: ALL_DAYS, platforms }
  const eastFrom = (prev: string): TripPattern => ({
    lineCode: 'C',
    stationIds: [prev, 'KCI-JNG', 'KCI-KLD'],
    trips: [{ id: `east-${prev}`, dayMask: ALL_DAYS, departuresS: [at3(8, 29), at3(8, 33), at3(8, 36)] }]
  })
  const onwards = (next: string): TripPattern => ({
    lineCode: 'C',
    stationIds: ['KCI-JNG', next],
    trips: [
      { id: 'soon', dayMask: ALL_DAYS, departuresS: [at3(8, 35), at3(8, 38)] },
      { id: 'later', dayMask: ALL_DAYS, departuresS: [at3(8, 41), at3(8, 44)] }
    ]
  })

  it('charges the walk from the Senen side (6) to the Manggarai platform (2)', () => {
    const legs = [ride('C', ['KCI-POK', 'KCI-JNG']), ride('C', ['KCI-JNG', 'KCI-MTR'])]
    const timings = resolveDepartures(legs, index(eastFrom('KCI-POK'), onwards('KCI-MTR')), options)
    expect(timings[1]?.tripId).toBe('later')
  })

  it('charges the walk from the Manggarai side (1) to the Senen platform (5)', () => {
    const legs = [ride('C', ['KCI-MTR', 'KCI-JNG']), ride('C', ['KCI-JNG', 'KCI-POK'])]
    const timings = resolveDepartures(legs, index(eastFrom('KCI-MTR'), onwards('KCI-POK')), options)
    expect(timings[1]?.tripId).toBe('later')
  })
})

describe('resolveDepartures between floors at Manggarai', () => {
  const at4 = (h: number, m = 0) => h * 3600 + m * 60
  const options = { departureS: at4(8, 25), dayMask: ALL_DAYS }
  const intoManggarai = (lineCode: string, prev: string): TripPattern => ({
    lineCode,
    stationIds: [prev, 'KCI-MRI'],
    trips: [{ id: `in-${lineCode}`, dayMask: ALL_DAYS, departuresS: [at4(8, 29), at4(8, 33)] }]
  })
  const outOfManggarai = (lineCode: string, next: string): TripPattern => ({
    lineCode,
    stationIds: ['KCI-MRI', next],
    trips: [
      { id: 'soon', dayMask: ALL_DAYS, departuresS: [at4(8, 35), at4(8, 38)] },
      { id: 'later', dayMask: ALL_DAYS, departuresS: [at4(8, 41), at4(8, 44)] }
    ]
  })

  it('charges two flights from C on floor 1 to B on floor 3', () => {
    const legs = [ride('C', ['KCI-MTR', 'KCI-MRI']), ride('B', ['KCI-MRI', 'KCI-TEB'])]
    const timings = resolveDepartures(legs, index(intoManggarai('C', 'KCI-MTR'), outOfManggarai('B', 'KCI-TEB')), options)
    expect(timings[1]?.tripId).toBe('later')
  })

  it('keeps the short change between two C trains', () => {
    const legs = [ride('C', ['KCI-MTR', 'KCI-MRI']), ride('C', ['KCI-MRI', 'KCI-SUD'])]
    const timings = resolveDepartures(legs, index(intoManggarai('C', 'KCI-MTR'), outOfManggarai('C', 'KCI-SUD')), options)
    expect(timings[1]?.tripId).toBe('soon')
  })
})

describe('trains that run on under a new number', () => {
  // RJW to KPB as 6011, on as 6012 a minute later. 5038 leaves KPB later.
  const inbound: TripPattern = {
    lineCode: 'C',
    stationIds: ['KCI-KMO', 'KCI-RJW', 'KCI-KPB'],
    trips: [{ id: '6011', dayMask: ALL_DAYS, departuresS: [at(7, 12), at(7, 15), at(7, 18)], headsign: 'Kampung Bandan' }]
  }
  const onward: TripPattern = {
    lineCode: 'C',
    stationIds: ['KCI-KPB', 'KCI-AK', 'KCI-DU'],
    trips: [
      { id: '6012', dayMask: ALL_DAYS, departuresS: [at(7, 19), at(7, 23), at(7, 27)], headsign: 'Cikarang' },
      { id: '5038', dayMask: ALL_DAYS, departuresS: [at(7, 30), at(7, 34), at(7, 38)], headsign: 'Cikarang' }
    ]
  }
  const leg = ride('C', ['KCI-RJW', 'KCI-KPB', 'KCI-AK', 'KCI-DU'])
  const continuation = [{ fromTripId: '6011', stationId: 'KCI-KPB', toTripId: '6012' }]

  it('rides through as one train, with no change time', () => {
    const [timing] = resolveDepartures([leg], buildTripIndex([inbound, onward], continuation), { departureS: at(7), dayMask: ALL_DAYS, upcomingPerLeg: 2 })
    expect(timing).toMatchObject({
      tripId: '6011',
      headsign: 'Cikarang',
      continuesAs: { stationId: 'KCI-KPB', tripId: '6012' },
      departureS: at(7, 15),
      arrivalS: at(7, 27)
    })
    expect(timing?.stopsS).toEqual([at(7, 15), at(7, 18), at(7, 23), at(7, 27)])
    expect(timing?.upcoming?.[0]?.tripId).toBe('6011')
  })

  it('leaves the leg untimed without the continuation', () => {
    const [timing] = resolveDepartures([leg], buildTripIndex([inbound, onward]), { departureS: at(7), dayMask: ALL_DAYS })
    expect(timing).toBeNull()
  })

  it('still boards the plain trains on legs that do not cross the hand-over', () => {
    const [timing] = resolveDepartures([ride('C', ['KCI-KPB', 'KCI-AK'])], buildTripIndex([inbound, onward], continuation), { departureS: at(7), dayMask: ALL_DAYS })
    expect(timing?.tripId).toBe('6012')
    expect(timing?.continuesAs).toBeUndefined()
  })
})
