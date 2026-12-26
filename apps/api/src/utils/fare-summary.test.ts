import { describe, expect, it } from 'vitest'
import type { FareContext } from '@commute/constants'
import { summarizeFares } from 'utils/fare-summary'
import type { RouteLeg } from '@commute/tsundere'

/** Default context; the day and method don't matter for most fares. */
const ctx: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-18T08:00:00+07:00') }

const ride = (operator: string, lineCode: string, from: string, to: string, distanceM: number): RouteLeg =>
  ({ type: 'RIDE', operator, lineCode, fromStationId: from, toStationId: to, stationIds: [from, to], distanceM })
const walk = (from: string, to: string, distanceM = 300, noTap = false): RouteLeg =>
  ({ type: 'TRANSFER', fromStationId: from, toStationId: to, distanceM, noTap })

describe('summarizeFares', () => {
  it('one fare for a same-operator trip across a line change', () => {
    const s = summarizeFares([ride('KCI', 'C', 'KCI-BKS', 'KCI-MRI', 20000), ride('KCI', 'B', 'KCI-MRI', 'KCI-JAKK', 10000)], ctx)
    expect(s.segments).toHaveLength(1)
    expect(s.segments[0]).toMatchObject({ operator: 'KCI', fromStationId: 'KCI-BKS', toStationId: 'KCI-JAKK', distanceM: 30000, fare: 4000 })
    expect(s.totalFare).toBe(4000)
  })

  it('a change onto KA Bandara at a shared station is a second paid journey', () => {
    const s = summarizeFares([ride('KCI', 'B', 'KCI-BOO', 'KCI-MRI', 44000), ride('KCI', 'A', 'KCI-MRI', 'KCI-BST', 36000)], ctx)
    expect(s.segments.map(x => x.fare)).toEqual([5000, 85000])
    expect(s.totalFare).toBe(90000)
    // No walk, so no transfer.
    expect(s.transferCount).toBe(0)
  })

  it('a change off KA Bandara ends its run too, and consecutive A rides stay one', () => {
    const s = summarizeFares([
      ride('KCI', 'A', 'KCI-BST', 'KCI-BPR', 10000),
      ride('KCI', 'A', 'KCI-BPR', 'KCI-RW', 3000),
      ride('KCI', 'T', 'KCI-RW', 'KCI-DU', 12000)
    ], ctx)
    expect(s.segments).toHaveLength(2)
    expect(s.segments.map(x => x.fare)).toEqual([40000, 3000])
  })

  it('a walk transfer starts a new fare even within one operator', () => {
    const s = summarizeFares([ride('KCI', 'C', 'KCI-A', 'KCI-B', 10000), walk('KCI-B', 'KCI-C'), ride('KCI', 'T', 'KCI-C', 'KCI-D', 10000)], ctx)
    expect(s.segments).toHaveLength(2)
    expect(s.totalFare).toBe(6000)
    expect(s.transferCount).toBe(1)
  })

  it('cross-operator trip sums both operators, walk distance counted in total distance only', () => {
    const s = summarizeFares([ride('KCI', 'C', 'KCI-BKS', 'KCI-SUDB', 22000), walk('KCI-SUDB', 'MRTJ-DKA', 400), ride('MRTJ', 'M', 'MRTJ-DKA', 'MRTJ-BHI', 800)], ctx)
    expect(s.segments.map(x => x.operator)).toEqual(['KCI', 'MRTJ'])
    expect(s.segments.map(x => x.fare)).toEqual([3000, 3000])
    expect(s.totalFare).toBe(6000)
    expect(s.totalDistanceM).toBe(23200)
  })

  it('a noTap walk does not start a new fare — same-operator legs price as one run', () => {
    // A gateless underpass between two TJ rides is one flat fare.
    const s = summarizeFares([ride('TJ', '9', 'TJ-H00100P', 'TJ-H00113P', 2000), walk('TJ-H00113P', 'TJ-H00115P', 304, true), ride('TJ', '6', 'TJ-H00115P', 'TJ-H00120P', 2000)], ctx)
    expect(s.segments).toHaveLength(1)
    expect(s.totalFare).toBe(3500)
    expect(s.transferCount).toBe(1)
  })

  it('null segment fare nulls the total', () => {
    const s = summarizeFares([ride('MRTJ', 'M', 'MRTJ-ZZ', 'MRTJ-QQ', 1000)], ctx)
    expect(s.segments[0]!.fare).toBeNull()
    expect(s.totalFare).toBeNull()
  })
})

describe('summarizeFares legSegments', () => {
  it('names the segment each ride is paid in, across walks and gates', () => {
    const s = summarizeFares([
      ride('KCI', 'C', 'KCI-BKS', 'KCI-MRI', 20000),
      ride('KCI', 'B', 'KCI-MRI', 'KCI-CW', 5000),
      ride('KCI', 'A', 'KCI-CW', 'KCI-BST', 30000),
      walk('KCI-BST', 'KCI-X'),
      ride('KCI', 'C', 'KCI-X', 'KCI-Y', 5000)
    ], ctx)
    expect(s.legSegments).toEqual([0, 0, 1, null, 2])
    expect(s.segments).toHaveLength(3)
  })
})

describe('summarizeFares: TransJakarta from 2 January 2027', () => {
  const next: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2027-01-04T08:00:00+07:00') }
  const twoBuses = [ride('TJ', '1', 'TJ-H1', 'TJ-H2', 5000), walk('TJ-H2', 'TJ-H3', 400), ride('TJ', '2', 'TJ-H3', 'TJ-H4', 5000)]

  it('charges the first tap only', () => {
    const s = summarizeFares(twoBuses, next)
    expect(s.segments.map(x => x.fare)).toEqual([5000, 0])
    expect(s.totalFare).toBe(5000)
  })

  it('tops up later taps by distance once another operator joins', () => {
    const s = summarizeFares([
      ride('TJ', '1', 'TJ-H1', 'TJ-H2', 5000),
      walk('TJ-H2', 'MRTJ-DKA', 400),
      ride('MRTJ', 'M', 'MRTJ-DKA', 'MRTJ-BHI', 800),
      walk('MRTJ-BHI', 'TJ-H3', 400),
      ride('TJ', '2', 'TJ-H3', 'TJ-H4', 5000)
    ], next)
    // 5.8 km is 4000, already paid; 10.8 km is 5250.
    expect(s.segments.map(x => x.fare)).toEqual([5000, 0, 250])
    expect(s.totalFare).toBe(5250)
  })

  /** The JakLingko trial of 26 December 2026. */
  const trial = [
    ride('TJ', '1', 'TJ-H1', 'TJ-H2', 1000),
    walk('TJ-H2', 'TJ-B1', 100),
    ride('TJ', '4C', 'TJ-B1', 'TJ-B2', 8000),
    walk('TJ-B2', 'LRTJ-RWM', 300),
    ride('LRTJ', 'S', 'LRTJ-RWM', 'LRTJ-MGI', 5000),
    walk('LRTJ-MGI', 'MRTJ-STB', 2700),
    ride('MRTJ', 'M', 'MRTJ-STB', 'MRTJ-SSM', 5000)
  ]

  it('matches every tap of the JakLingko trial', () => {
    const s = summarizeFares(trial, next)
    expect(s.segments.map(x => x.fare)).toEqual([5000, 0, 1000, 1250])
    expect(s.segments.map(x => x.fareLabel)).toEqual([undefined, undefined, 'Tarif integrasi', 'Tarif integrasi'])
    expect(s.totalFare).toBe(7250)
  })

  it('keeps QRIS Tap on separate fares', () => {
    expect(summarizeFares(trial, { ...next, paymentMethod: 'QRIS_TAP' }).totalFare).toBe(16000)
  })

  it('refunds nothing when the dear ride comes first', () => {
    const s = summarizeFares([
      ride('MRTJ', 'M', 'MRTJ-LBB', 'MRTJ-SSM', 9000),
      walk('MRTJ-SSM', 'TJ-H1', 400),
      ride('TJ', '13', 'TJ-H1', 'TJ-H2', 7000)
    ], next)
    expect(s.segments.map(x => x.fare)).toEqual([9000, 0])
  })

  it('never charges a tap above the separate fares, nor the journey above 10000', () => {
    const mrtThenBus = (busM: number) => summarizeFares([
      ride('MRTJ', 'M', 'MRTJ-BHI', 'MRTJ-DKA', 800),
      walk('MRTJ-DKA', 'TJ-H1', 400),
      ride('TJ', '1', 'TJ-H1', 'TJ-H2', busM)
    ], next).totalFare
    expect(mrtThenBus(40000)).toBe(8000)
    expect(summarizeFares([
      ride('LRTJ', 'S', 'LRTJ-A', 'LRTJ-B', 12000),
      walk('LRTJ-B', 'TJ-H1', 400),
      ride('TJ', '1', 'TJ-H1', 'TJ-H2', 30000),
      walk('TJ-H2', 'MRTJ-DKA', 400),
      ride('MRTJ', 'M', 'MRTJ-DKA', 'MRTJ-BHI', 800)
    ], next).totalFare).toBe(10000)
  })

  it('leaves KRL out of it', () => {
    const s = summarizeFares([
      ride('KCI', 'C', 'KCI-BKS', 'KCI-SUDB', 22000),
      walk('KCI-SUDB', 'TJ-H1', 400),
      ride('TJ', '1', 'TJ-H1', 'TJ-H2', 5000)
    ], next)
    expect(s.segments.map(x => x.fare)).toEqual([3000, 5000])
  })

  it('still charges every tap before then', () => {
    expect(summarizeFares(twoBuses, ctx).totalFare).toBe(7000)
  })
})

describe('summarizeFares: promo days', () => {
  it('labels only the segments the promo covers', () => {
    const s = summarizeFares([
      ride('KCI', 'C', 'KCI-BKS', 'KCI-SUDB', 22000),
      walk('KCI-SUDB', 'MRTJ-DKA', 400),
      ride('MRTJ', 'M', 'MRTJ-DKA', 'MRTJ-BHI', 800)
    ], { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-12-31T12:00:00+07:00') })
    expect(s.segments.map(x => [x.fare, x.fareLabel])).toEqual([[3000, undefined], [1, 'Tarif khusus Natal dan Tahun Baru']])
    expect(s.totalFare).toBe(3001)
  })
})

describe('summarizeFares: JakLingko integrated fare', () => {
  const jaklingko: FareContext = { paymentMethod: 'JAKLINGKO', departureAt: ctx.departureAt }

  /** MRT 14000, TJ 3500, TJ 3500: 21000 separately. */
  const integratedJourney = (busM = 5000): RouteLeg[] => [
    ride('MRTJ', 'M', 'MRTJ-LBB', 'MRTJ-BHI', 15700),
    walk('MRTJ-BHI', 'TJ-H1', 400),
    ride('TJ', '1', 'TJ-H1', 'TJ-H2', busM),
    walk('TJ-H2', 'TJ-H3', 400),
    ride('TJ', '2', 'TJ-H3', 'TJ-H4', busM)
  ]

  it('caps the integrated part at 10000', () => {
    const s = summarizeFares(integratedJourney(10000), jaklingko)
    expect(s.segments.reduce((sum, x) => sum + (x.fare ?? 0), 0)).toBe(21000) // segments keep their own fares
    expect(s.totalFare).toBe(10000) // 35.7 km is 11500 before the cap
  })

  it('adds up the distance of every integrated ride', () => {
    expect(summarizeFares(integratedJourney(), jaklingko).totalFare).toBe(9000) // 25.7 km, so 26
  })

  it('does not cap the same journey under stored value', () => {
    const s = summarizeFares(integratedJourney(), ctx)
    expect(s.totalFare).toBe(21000)
  })

  it('charges non-integrated legs (KCI) in full on top of the integrated part', () => {
    // MRT and TJ are 20.7 km, so 21; KCI's 6000 is on top.
    const s = summarizeFares([
      ride('KCI', 'C', 'KCI-BOO', 'KCI-SUDB', 54800),
      walk('KCI-SUDB', 'MRTJ-LBB', 400),
      ride('MRTJ', 'M', 'MRTJ-LBB', 'MRTJ-BHI', 15700),
      walk('MRTJ-BHI', 'TJ-H1', 400),
      ride('TJ', '1', 'TJ-H1', 'TJ-H2', 5000)
    ], jaklingko)
    expect(s.totalFare).toBe(6000 + 7750)
  })

  it('does NOT cap a KCI-only journey even split by a walk (KCI not integrated)', () => {
    const s = summarizeFares([
      ride('KCI', 'C', 'KCI-BOO', 'KCI-JAKK', 54800),
      walk('KCI-JAKK', 'KCI-KPB'),
      ride('KCI', 'T', 'KCI-KPB', 'KCI-TNT', 54800)
    ], jaklingko)
    expect(s.totalFare).toBe(12000) // 6000 + 6000, uncapped
  })

  it('does NOT cap a KCI + LRTJBDB journey (neither is integrated)', () => {
    // Neither operator is in JakLingko, so no cap.
    const s = summarizeFares([
      ride('KCI', 'C', 'KCI-BKS', 'KCI-SUDB', 22000),
      walk('KCI-SUDB', 'LRTJBDB-DKA', 400),
      ride('LRTJBDB', 'BK', 'LRTJBDB-DKA', 'LRTJBDB-JTM', 90000)
    ], jaklingko)
    expect(s.totalFare).toBe(13000) // 3000 + 10000, uncapped
  })

  it('does NOT cap a single participating-operator journey (MRT LBB→BHI)', () => {
    // One operator only, so no integrated fare.
    const s = summarizeFares([ride('MRTJ', 'M', 'MRTJ-LBB', 'MRTJ-BHI', 15700)], jaklingko)
    expect(s.totalFare).toBe(14000)
  })

  it('prices the integrated part by distance', () => {
    // 5.8 km, so 6: 2500 + 250 * 6.
    const s = summarizeFares([
      ride('MRTJ', 'M', 'MRTJ-BHI', 'MRTJ-DKA', 800),
      walk('MRTJ-DKA', 'TJ-H1', 400),
      ride('TJ', '1', 'TJ-H1', 'TJ-H2', 5000)
    ], jaklingko)
    expect(s.totalFare).toBe(4000)
  })

  it('matches the official example', () => {
    // MRT Lebak Bulus to ASEAN, 9 km, then TJ CSW to Puri Beta, 7 km.
    const legs = [
      ride('MRTJ', 'M', 'MRTJ-LBB', 'MRTJ-SSM', 9000),
      walk('MRTJ-SSM', 'TJ-H1', 400),
      ride('TJ', '13', 'TJ-H1', 'TJ-H2', 7000)
    ]
    expect(summarizeFares(legs, jaklingko).totalFare).toBe(6500)
  })

  it('never charges more than the separate fares', () => {
    // 3000 + 3500 beats 2500 + 250 * 31, capped at 10000.
    const s = summarizeFares([
      ride('MRTJ', 'M', 'MRTJ-BHI', 'MRTJ-DKA', 800),
      walk('MRTJ-DKA', 'TJ-H1', 400),
      ride('TJ', '1', 'TJ-H1', 'TJ-H2', 30000)
    ], jaklingko)
    expect(s.totalFare).toBe(6500)
  })

  it('preserves null under JakLingko (cap never fabricates a number)', () => {
    const s = summarizeFares([
      ride('NUL', 'X', 'NUL-A', 'NUL-B', 1000),
      walk('NUL-B', 'MRTJ-DKA', 400),
      ride('MRTJ', 'M', 'MRTJ-DKA', 'MRTJ-BHI', 800)
    ], jaklingko)
    expect(s.totalFare).toBeNull()
  })
})

describe('summarizeFares — Dukuh Atas priced corridor', () => {
  /** MRT 3000, free walk, paid corridor, LRT 5000. */
  const corridorJourney = (): RouteLeg[] => [
    ride('MRTJ', 'M', 'MRTJ-BHI', 'MRTJ-DKA', 800),
    walk('MRTJ-DKA', 'KCI-SUD', 90), // free
    walk('KCI-SUD', 'LRTJBDB-DKA', 310), // paid corridor
    ride('LRTJBDB', 'BK', 'LRTJBDB-DKA', 'LRTJBDB-SET', 900)
  ]

  it('adds Rp1 for card taps on top of the ride fares', () => {
    const s = summarizeFares(corridorJourney(), { paymentMethod: 'STORED_VALUE', departureAt: ctx.departureAt })
    expect(s.surchargedTransfers).toHaveLength(1)
    expect(s.surchargedTransfers[0]).toMatchObject({ fromStationId: 'KCI-SUD', toStationId: 'LRTJBDB-DKA', fare: 1, label: 'Transit berbayar via Peron Sudirman' })
    expect(s.totalFare).toBe(3000 + 5000 + 1) // MRT + LRT + corridor
    expect(s.transferCount).toBe(2) // both walks still count as transfers
  })

  it('adds Rp3000 for QRIS Tap instead of Rp1', () => {
    const s = summarizeFares(corridorJourney(), { paymentMethod: 'QRIS_TAP', departureAt: ctx.departureAt })
    expect(s.surchargedTransfers[0]!.fare).toBe(3000)
    expect(s.totalFare).toBe(3000 + 5000 + 3000)
  })

  it('leaves ordinary free-walk journeys with no priced transfers', () => {
    const s = summarizeFares([ride('KCI', 'C', 'KCI-A', 'KCI-B', 10000), walk('KCI-B', 'KCI-C'), ride('KCI', 'T', 'KCI-C', 'KCI-D', 10000)], ctx)
    expect(s.surchargedTransfers).toHaveLength(0)
    expect(s.totalFare).toBe(6000) // as with the free walk above
  })

  it('drops the surcharge when the rider transits KCI-SUD by KCI train (Kranji → LRT shape)', () => {
    // Already inside Sudirman's gates, so no surcharge. KCI 3000, LRT 5700.
    const s = summarizeFares([
      ride('KCI', 'C', 'KCI-KRI', 'KCI-SUD', 17500),
      walk('KCI-SUD', 'LRTJBDB-DKA', 310), // no surcharge after a KCI ride
      ride('LRTJBDB', 'BK', 'LRTJBDB-DKA', 'LRTJBDB-RAS', 900)
    ], { paymentMethod: 'STORED_VALUE', departureAt: ctx.departureAt })
    expect(s.surchargedTransfers).toHaveLength(0)
    expect(s.totalFare).toBe(3000 + 5700) // no corridor fee
    expect(s.transferCount).toBe(1)
  })
})
