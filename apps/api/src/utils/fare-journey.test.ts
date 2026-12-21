import { describe, expect, it, vi } from 'vitest'
import type { FareContext } from '@commute/constants'
import type { Criteria, RideLeg, RouteLeg, TransferLeg } from '@commute/tsundere'
import { assembleJourney, planJourney, stationNamer } from 'utils/fare-journey'

/*
 * The assembly pipeline, lifted out of routes/fares.ts.
 *
 * It was untestable while it lived inside the request handler, which is how a
 * 130-line block of corridor folding, interlining and headsign resolution ended
 * up with no coverage at all. The fixtures below are captured from real
 * production responses, so these double as the regression harness proving the
 * extraction changed nothing.
 */

const CONTEXT: FareContext = {
  paymentMethod: 'STORED_VALUE',
  departureAt: new Date('2026-08-03T12:00:00+07:00')
}

const criteria = (over: Partial<Criteria> = {}): Criteria => ({
  boardings: 1,
  rideDistanceM: 0,
  walkDistanceM: 0,
  concourseWalkM: 0,
  walks: 0,
  waitS: 0,
  fare: null,
  ...over
})

const ride = (operator: string, lineCode: string, stations: string[], distanceM: number): RideLeg => ({
  type: 'RIDE',
  lineCode,
  operator,
  fromStationId: `${operator}-${stations[0]}`,
  toStationId: `${operator}-${stations[stations.length - 1]}`,
  stationIds: stations.map(s => `${operator}-${s}`),
  distanceM
})

const walk = (from: string, to: string, distanceM: number): TransferLeg => ({
  type: 'TRANSFER',
  fromStationId: from,
  toStationId: to,
  distanceM,
  noTap: false
})

/** Names every id as `Name:<id>`, so a missing lookup is visible in assertions. */
const namerFor = (legs: RouteLeg[], extra: string[] = []) => {
  const ids = new Set([
    ...legs.flatMap(l => l.type === 'RIDE' ? l.stationIds : [l.fromStationId, l.toStationId]),
    ...extra
  ])
  return stationNamer([...ids].map(id => ({ id, name: `Name:${id}` })))
}

const build = (legs: RouteLeg[], over: Partial<Criteria> = {}, labels: Parameters<typeof planJourney>[2] = []) => {
  const plan = planJourney(legs, criteria(over), labels, CONTEXT)
  return { plan, journey: assembleJourney(plan, namerFor(plan.legs, plan.stationIds), CONTEXT) }
}

describe('planJourney', () => {
  it('reports every station it will need a name for, including headsign termini', () => {
    // The batched lookup in routes/fares.ts is built from exactly this list, so
    // an id missing here surfaces as a raw `KCI-BOO` leaking into the response
    // rather than as a crash — the failure mode that makes it worth pinning.
    const { plan } = build([ride('LRTJBDB', 'BK', ['DKA', 'SET', 'RAS'], 3000)])
    for (const id of ['LRTJBDB-DKA', 'LRTJBDB-SET', 'LRTJBDB-RAS']) {
      expect(plan.stationIds).toContain(id)
    }
    // Headsign termini are off-path but still rendered, so they must be fetched.
    expect(plan.stationIds.length).toBeGreaterThan(3)
  })

  it('deduplicates ids shared between legs', () => {
    const { plan } = build([
      ride('KCI', 'C', ['BOO', 'MRI'], 1000),
      ride('KCI', 'C', ['MRI', 'SUD'], 1000)
    ])
    expect(plan.stationIds.filter(id => id === 'KCI-MRI')).toHaveLength(1)
  })
})

describe('assembleJourney', () => {
  it('renders a plain ride leg with its full stop list', () => {
    const { journey } = build([ride('KCI', 'C', ['BOO', 'MRI', 'SUD'], 4000)])
    expect(journey.legs).toHaveLength(1)
    const leg = journey.legs[0]!
    expect(leg.type).toBe('RIDE')
    if (leg.type !== 'RIDE') return
    expect(leg.line).toBe('KCI:C')
    expect(leg.stationCount).toBe(3)
    expect(leg.stops.map(s => s.id)).toEqual(['KCI-BOO', 'KCI-MRI', 'KCI-SUD'])
    expect(leg.distanceM).toBe(4000)
  })

  it('renders an ordinary walk as a free transfer', () => {
    const { journey } = build([
      ride('KCI', 'C', ['BOO', 'SUD'], 4000),
      walk('KCI-SUD', 'MRTJ-DKA', 90),
      ride('MRTJ', 'M', ['DKA', 'LBB'], 8000)
    ], { boardings: 2, walkDistanceM: 90 })

    const transfer = journey.legs.find(l => l.type === 'TRANSFER')
    expect(transfer).toBeDefined()
    if (transfer?.type !== 'TRANSFER') return
    expect(transfer.distanceM).toBe(90)
    // Free walks carry neither field; only surcharged corridors do.
    expect(transfer.fare).toBeUndefined()
    expect(transfer.corridorLabel).toBeUndefined()
    expect(journey.transferCount).toBe(1)
  })

  /*
   * Interlining: the LRT Jabodebek DKA..CWG trunk is served by both the Bekasi
   * and Cibubur lines, so either train gets the rider there. Captured from
   * production's /fares/LRTJBDB-DKA/LRTJBDB-CWG.
   */
  describe('back-to-back walks', () => {
    const legs = () => [
      walk('TJ-X', 'KCI-BOO', 560),
      walk('KCI-BOO', 'KCI-MRI', 90),
      ride('KCI', 'C', ['MRI', 'SUD'], 4000)
    ]

    it('reads as one walk ending at the last destination, rounded up', () => {
      const { journey } = build(legs(), { walkDistanceM: 650 })
      const walks = journey.legs.filter(l => l.type === 'TRANSFER')
      expect(walks).toHaveLength(1)
      expect(walks[0]).toMatchObject({ from: { id: 'TJ-X' }, to: { id: 'KCI-MRI' }, distanceM: 700 })
    })

    it('counts it as one transfer', () => {
      const merged = build(legs(), { walkDistanceM: 650 }).journey
      const separate = build([walk('TJ-X', 'KCI-BOO', 560), ride('KCI', 'C', ['BOO', 'MRI'], 1000)], { walkDistanceM: 560 }).journey
      expect(merged.transferCount).toBe(separate.transferCount)
    })

    /*
     * Routes are compared on walking, here and again after retiming, so the
     * total stays raw: rounding only merged walks up could hand LEAST_WALKING
     * to the route that walks further.
     */
    it('keeps the walking total raw for comparing routes', () => {
      expect(build(legs(), { walkDistanceM: 650 }).journey.walkDistanceM).toBe(650)
      expect(build(legs()).plan.criteria).toBeDefined()
    })
  })

  it('exposes both service lines on an interlined trunk leg, primary first', () => {
    const { journey } = build([
      ride('LRTJBDB', 'BK', ['DKA', 'SET', 'RAS', 'KUA', 'PAN', 'CKK', 'CIL', 'CWG'], 8164)
    ])
    const leg = journey.legs[0]!
    if (leg.type !== 'RIDE') throw new Error('expected a ride leg')
    expect(leg.serviceLines?.map(l => l.line)).toEqual(['LRTJBDB:BK', 'LRTJBDB:CB'])
    expect(leg.line).toBe(leg.serviceLines![0]!.line)
    expect(journey.totalDistanceM).toBe(8164)
  })

  it('omits serviceLines on an ordinary single-line leg', () => {
    const { journey } = build([ride('KCI', 'C', ['BOO', 'MRI'], 1000)])
    const leg = journey.legs[0]!
    if (leg.type !== 'RIDE') throw new Error('expected a ride leg')
    expect(leg.serviceLines).toBeUndefined()
  })

  it('omits a headsign whose terminus is not in the database', () => {
    // A terminus the lookup cannot resolve would otherwise echo its raw id into
    // rider-facing text.
    const legs = [ride('LRTJBDB', 'BK', ['DKA', 'SET', 'RAS'], 3000)]
    const plan = planJourney(legs, criteria(), [], CONTEXT)
    // Deliberately resolve only the stops, never the headsign termini.
    const partial = stationNamer(legs[0]!.stationIds.map(id => ({ id, name: `Name:${id}` })))
    const journey = assembleJourney(plan, partial, CONTEXT)
    const leg = journey.legs[0]!
    if (leg.type !== 'RIDE') throw new Error('expected a ride leg')
    expect(leg.headsign).toBeNull()
  })

  /*
   * The Dukuh Atas corridor: MRT Dukuh Atas -> KCI Sudirman -> LRT Dukuh Atas is
   * two walks in the graph but one paid interchange to a rider, and it hides a
   * 140m walk inside the paid area that no edge accounts for. Captured from
   * /fares/MRTJ-BNH/LRTJBDB-CWG?paymentMethod=QRIS_TAP, which returns exactly
   * one 540m transfer at Rp 3.000.
   */
  describe('surcharged corridor folding', () => {
    const corridorLegs = () => [
      ride('MRTJ', 'M', ['BNH', 'DKA'], 2000),
      walk('MRTJ-DKA', 'KCI-SUD', 90),
      walk('KCI-SUD', 'LRTJBDB-DKA', 310),
      ride('LRTJBDB', 'BK', ['DKA', 'SET', 'RAS'], 3000)
    ]
    const qris: FareContext = { ...CONTEXT, paymentMethod: 'QRIS_TAP' }
    const assemble = () => {
      const plan = planJourney(corridorLegs(), criteria({ boardings: 2, walkDistanceM: 400 }), [], qris)
      return assembleJourney(plan, namerFor(plan.legs, plan.stationIds), qris)
    }

    it('folds the two walks into a single priced interchange', () => {
      const transfers = assemble().legs.filter(l => l.type === 'TRANSFER')
      expect(transfers).toHaveLength(1)
      const [transfer] = transfers
      if (transfer?.type !== 'TRANSFER') throw new Error('expected a transfer leg')
      expect(transfer.from.id).toBe('MRTJ-DKA')
      expect(transfer.to.id).toBe('LRTJBDB-DKA')
      expect(transfer.fare).toBe(3000)
      expect(transfer.corridorLabel).toBe('Transit berbayar via Peron Sudirman')
    })

    it('adds the internal peron walk no edge accounts for', () => {
      // 90 + 310 walked between stations, plus 140m inside the paid area.
      const transfer = assemble().legs.find(l => l.type === 'TRANSFER')
      if (transfer?.type !== 'TRANSFER') throw new Error('expected a transfer leg')
      expect(transfer.distanceM).toBe(540)
    })

    it('counts the folded pair as one interchange, not two', () => {
      expect(assemble().transferCount).toBe(1)
    })
  })

  /*
   * Platform badges, from the field-verified PLATFORM_CODES table.
   *
   * Worth pinning because the lookup fails SILENTLY: the key wants a bare
   * topology code for the next hop (`KRI`) while the leg carries full ids
   * (`KCI-KRI`), and a miss is indistinguishable from "no platform known" —
   * which is the correct answer at most stations. Without this test a broken
   * key would look exactly like normal operation.
   */
  describe('platform codes', () => {
    it('names the boarding platform, keyed on the direction of travel', () => {
      // Cakung eastbound to Bekasi leaves via KRI (peron 1/2); the same station
      // westbound leaves via KLDB (peron 3/4). Same station, same line.
      const east = build([ride('KCI', 'C', ['CUK', 'KRI', 'BKS'], 6000)]).journey.legs[0]!
      if (east.type !== 'RIDE') throw new Error('expected a ride leg')
      expect(east.platformCode).toBe('1/2')

      const west = build([ride('KCI', 'C', ['CUK', 'KLDB', 'JNG'], 6000)]).journey.legs[0]!
      if (west.type !== 'RIDE') throw new Error('expected a ride leg')
      expect(west.platformCode).toBe('3/4')
    })

    it('omits the field entirely where no verified platform exists', () => {
      // MRT has no entries at all. Absent, never null: the UI renders nothing
      // rather than a blank badge, and a guess would send a rider trackside.
      const leg = build([ride('MRTJ', 'M', ['DKA', 'LBB'], 8000)]).journey.legs[0]!
      if (leg.type !== 'RIDE') throw new Error('expected a ride leg')
      expect(leg.platformCode).toBeUndefined()
      expect('platformCode' in leg).toBe(false)
    })

    it('omits the field on a single-stop leg with no next hop', () => {
      const leg = build([ride('KCI', 'C', ['CUK'], 0)]).journey.legs[0]!
      if (leg.type !== 'RIDE') throw new Error('expected a ride leg')
      expect(leg.platformCode).toBeUndefined()
    })
  })

  describe('car positions', () => {
    const rideOf = (legs: RouteLeg[], i = 0) => {
      const leg = build(legs).journey.legs[i]!
      if (leg.type !== 'RIDE') throw new Error('expected a ride leg')
      return leg
    }

    it('keeps Setiabudi southbound windows raw, for the default exit', () => {
      const leg = rideOf([ride('LRTJBDB', 'BK', ['DKA', 'SET'], 1000)])
      expect(leg.carPositionFor).toBe('LRTJBDB-SET:A')
      expect(leg.carPositionWindows).toHaveLength(2)
      expect('carPosition' in leg).toBe(false)
    })

    it('omits everything northbound, which nobody has checked', () => {
      const leg = rideOf([ride('LRTJBDB', 'BK', ['RAS', 'SET'], 1000)])
      expect('carPositionFor' in leg).toBe(false)
      expect('carPositionWindows' in leg).toBe(false)
    })

    it('omits everything when the rider changes there instead of leaving', () => {
      const leg = rideOf([
        ride('LRTJBDB', 'BK', ['DKA', 'SET'], 1000),
        walk('LRTJBDB-SET', 'TJ-H00001', 200),
        ride('TJ', '1', ['H00001', 'H00002'], 1000)
      ])
      expect('carPositionFor' in leg).toBe(false)
    })

    it('falls back to the any-target entry on Lin Cikarang, Jatinegara to Kranji', () => {
      // Cakung has exits but no default exit, so only `*` can answer.
      const east = rideOf([ride('KCI', 'C', ['JNG', 'KLD', 'BUA', 'KLDB', 'CUK'], 6000)])
      expect(east.carPosition).toBe(2)
      expect('carPositionFor' in east).toBe(false)

      // A walk on keeps the middle hint and names where it is heading.
      const changing = rideOf([
        ride('KCI', 'C', ['BKS', 'KRI'], 3000),
        walk('KCI-KRI', 'TJ-H00001', 200),
        ride('TJ', '1', ['H00001', 'H00002'], 1000)
      ])
      expect(changing).toMatchObject({ carPosition: 2, carPositionFor: 'transfer:TJ-H00001' })
    })

    it('uses the door a pinned walk leaves Sudirman by, per direction', () => {
      const exitC = { id: 'KCI-SUD:C', ref: 'C', name: null, signs: null }
      const legOf = (stations: string[]) => {
        const legs = [ride('KCI', 'C', stations, 3000), walk('KCI-SUD', 'MRTJ-DKA', 300)]
        const plan = planJourney(legs, criteria(), [], CONTEXT)
        const leg = assembleJourney(plan, namerFor(plan.legs, plan.stationIds), CONTEXT, () => ({ fromExit: exitC })).legs[0]!
        if (leg.type !== 'RIDE') throw new Error('expected a ride leg')
        return leg
      }
      // SUDB-bound (from Manggarai): exit C is middle–back.
      expect(legOf(['MRI', 'SUD'])).toMatchObject({ carPosition: 6, carPositionFor: 'KCI-SUD:C' })
      // MRI-bound (from Sudirman Baru): exit C is front–middle.
      expect(legOf(['SUDB', 'SUD'])).toMatchObject({ carPosition: 3, carPositionFor: 'KCI-SUD:C' })
    })

    it('ends a Sudirman journey at exit B, the MRT side', () => {
      expect(rideOf([ride('KCI', 'C', ['MRI', 'SUD'], 3000)])).toMatchObject({ carPosition: 1, carPositionFor: 'KCI-SUD:B' })
      expect(rideOf([ride('KCI', 'C', ['SUDB', 'SUD'], 3000)])).toMatchObject({ carPosition: 6, carPositionFor: 'KCI-SUD:B' })
    })

    it('stops at the end of the stretch', () => {
      expect('carPosition' in rideOf([ride('KCI', 'C', ['KRI', 'BKS'], 3000)])).toBe(false)
    })

    it('omits everything on a single-stop leg', () => {
      expect('carPositionFor' in rideOf([ride('LRTJBDB', 'BK', ['SET'], 0)])).toBe(false)
    })
  })

  it('carries the engine criteria onto the journey', () => {
    const { journey } = build([ride('KCI', 'C', ['BOO', 'MRI'], 1000)], { boardings: 3, walkDistanceM: 460 })
    expect(journey.boardings).toBe(3)
    expect(journey.walkDistanceM).toBe(460)
  })

  /*
   * /fares/:from/:to runs this pipeline on a findRoute result, which has no
   * criteria vector at all — only the planner produces one. Both figures are
   * then counted off the legs, and must agree with what the planner would have
   * reported for the same journey.
   */
  describe('without an engine criteria vector', () => {
    const legs = [
      ride('KCI', 'C', ['BOO', 'SUD'], 4000),
      walk('KCI-SUD', 'MRTJ-DKA', 90),
      ride('MRTJ', 'M', ['DKA', 'LBB'], 8000)
    ]
    const assemble = () => {
      const plan = planJourney(legs, null, [], CONTEXT)
      return assembleJourney(plan, namerFor(plan.legs, plan.stationIds), CONTEXT)
    }

    it('counts one boarding per ride leg', () => {
      expect(assemble().boardings).toBe(2)
    })

    it('sums the transfer distances for walking', () => {
      expect(assemble().walkDistanceM).toBe(90)
    })

    it('agrees with the planner on the same journey', () => {
      // The planner increments boardings exactly when it boards a line, which
      // is one per RIDE leg once interlined legs have been merged.
      const planned = planJourney(legs, criteria({ boardings: 2, walkDistanceM: 90 }), [], CONTEXT)
      const fromCriteria = assembleJourney(planned, namerFor(planned.legs, planned.stationIds), CONTEXT)
      expect(assemble().boardings).toBe(fromCriteria.boardings)
      expect(assemble().walkDistanceM).toBe(fromCriteria.walkDistanceM)
    })
  })

  it('passes labels through unchanged, including none at all', () => {
    const { journey } = build([ride('KCI', 'C', ['BOO', 'MRI'], 1000)], {}, ['CHEAPEST', 'LEAST_WALKING'])
    expect(journey.labels).toEqual(['CHEAPEST', 'LEAST_WALKING'])

    // Empty is normal and correct: a journey that wins nothing outright has
    // nothing to badge, and inventing one would claim an untested property.
    const { journey: plain } = build([ride('KCI', 'C', ['BOO', 'MRI'], 1000)])
    expect(plain.labels).toEqual([])
  })
})

describe('stationNamer', () => {
  it('falls back to the raw id for an unknown station', () => {
    const { ref } = stationNamer([{ id: 'KCI-BOO', name: 'BOGOR' }])
    expect(ref('KCI-BOO').name).toBe('BOGOR')
    expect(ref('KCI-NOPE').name).toBe('KCI-NOPE')
  })

  it('reports whether an id resolved', () => {
    const { known } = stationNamer([{ id: 'KCI-BOO', name: 'BOGOR' }])
    expect(known('KCI-BOO')).toBe(true)
    expect(known('KCI-NOPE')).toBe(false)
    expect(known(null)).toBe(false)
  })

  // /fares is the public contract; coordinates are a /_internal/trips addition.
  it('leaves coordinates off by default', () => {
    const { ref } = stationNamer([{ id: 'KCI-SUD', name: 'Sudirman', latitude: -6.2026, longitude: 106.8233 }])
    expect(ref('KCI-SUD')).toEqual({ id: 'KCI-SUD', name: 'Sudirman' })
  })

  it('adds coordinates rounded to 5 decimals when asked', () => {
    const { ref } = stationNamer(
      [{ id: 'KCI-SUD', name: 'Sudirman', latitude: -6.20260049, longitude: 106.823349 }],
      { coordinates: true }
    )
    expect(ref('KCI-SUD')).toEqual({ id: 'KCI-SUD', name: 'Sudirman', latitude: -6.2026, longitude: 106.82335 })
  })

  it('omits coordinates the station row does not have', () => {
    const { ref } = stationNamer(
      [{ id: 'TJ-X', name: 'Halte X', latitude: null, longitude: null }],
      { coordinates: true }
    )
    expect(ref('TJ-X')).toEqual({ id: 'TJ-X', name: 'Halte X' })
    expect(ref('TJ-NOPE')).toEqual({ id: 'TJ-NOPE', name: 'TJ-NOPE' })
  })
})

describe('assembleJourney exits', () => {
  const exitsOf = (from: string, to: string) =>
    from === 'MRTJ-DKA' && to === 'KCI-SUD' ? { fromExit: { id: 'MRTJ-DKA:A', ref: 'A', name: null, signs: null } } : {}
  const legs = () => [ride('MRTJ', 'NS', ['LBB', 'DKA'], 3000), walk('MRTJ-DKA', 'KCI-SUD', 300), ride('KCI', 'C', ['SUD', 'BOO'], 5000)]

  it('puts a pinned door on the walk when a resolver is given', () => {
    const plan = planJourney(legs(), criteria(), [], CONTEXT)
    const journey = assembleJourney(plan, namerFor(plan.legs, plan.stationIds), CONTEXT, exitsOf)
    expect(journey.legs.find(l => l.type === 'TRANSFER')).toMatchObject({ fromExit: { ref: 'A' } })
  })

  it('leaves the body untouched without a resolver, as /fares does', () => {
    const plan = planJourney(legs(), criteria(), [], CONTEXT)
    const journey = assembleJourney(plan, namerFor(plan.legs, plan.stationIds), CONTEXT)
    expect(JSON.stringify(journey)).not.toContain('Exit')
  })

  it('gives a merged corridor anchor no doors, even when the resolver has some', () => {
    const qris: FareContext = { ...CONTEXT, paymentMethod: 'QRIS_TAP' }
    const everywhere = () => ({ fromExit: { id: 'X:a', ref: 'a', name: null, signs: null }, toExit: { id: 'Y:b', ref: 'b', name: null, signs: null } })
    const plan = planJourney([
      ride('MRTJ', 'M', ['BNH', 'DKA'], 2000),
      walk('MRTJ-DKA', 'KCI-SUD', 90),
      walk('KCI-SUD', 'LRTJBDB-DKA', 310),
      ride('LRTJBDB', 'BK', ['DKA', 'SET', 'RAS'], 3000)
    ], criteria({ boardings: 2, walkDistanceM: 400 }), [], qris)
    const transfer = assembleJourney(plan, namerFor(plan.legs, plan.stationIds), qris, everywhere).legs.find(l => l.type === 'TRANSFER')
    expect(transfer).toMatchObject({ corridorLabel: 'Transit berbayar via Peron Sudirman' })
    expect(transfer).not.toHaveProperty('fromExit')
    expect(transfer).not.toHaveProperty('toExit')
  })

  it('gives a plain surcharged walk no doors, even when the resolver has some', () => {
    // Ends on the walk, so it is priced on its own rather than folded into an anchor.
    const qris: FareContext = { ...CONTEXT, paymentMethod: 'QRIS_TAP' }
    const resolver = vi.fn(() => ({ fromExit: { id: 'X:a', ref: 'a', name: null, signs: null }, toExit: { id: 'Y:b', ref: 'b', name: null, signs: null } }))
    const plan = planJourney([
      ride('LRTJBDB', 'BK', ['RAS', 'SET', 'DKA'], 3000),
      walk('LRTJBDB-DKA', 'KCI-SUD', 310)
    ], criteria({ boardings: 1, walkDistanceM: 310 }), [], qris)
    const transfer = assembleJourney(plan, namerFor(plan.legs, plan.stationIds), qris, resolver).legs.find(l => l.type === 'TRANSFER')
    expect(transfer).toMatchObject({ fare: expect.any(Number) as number })
    expect(transfer).not.toHaveProperty('fromExit')
    expect(transfer).not.toHaveProperty('toExit')
  })

  it('still aims the car position at a charged walk\'s door', () => {
    const qris: FareContext = { ...CONTEXT, paymentMethod: 'QRIS_TAP' }
    const exitB = () => ({ fromExit: { id: 'LRTJBDB-DKA:B', ref: 'B', name: null, signs: null } })
    const plan = planJourney([
      ride('LRTJBDB', 'BK', ['RAS', 'SET', 'DKA'], 3000),
      walk('LRTJBDB-DKA', 'KCI-SUD', 310)
    ], criteria({ boardings: 1, walkDistanceM: 310 }), [], qris)
    const legs = assembleJourney(plan, namerFor(plan.legs, plan.stationIds), qris, exitB).legs
    expect(legs[0]).toMatchObject({ carPosition: 3, carPositionFor: 'LRTJBDB-DKA:B' })
    expect(legs[1]).not.toHaveProperty('fromExit')
  })
})
