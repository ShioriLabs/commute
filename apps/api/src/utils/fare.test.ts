import { describe, expect, it } from 'vitest'
import type { FareContext } from '@commute/constants'
import { calculateSegmentFare, calculateTransferFare, departureSlot, fareTimeBucket, isCutiBersama, LRTJBDB_FARE_CAP_OFFPEAK, LRTJBDB_FARE_CAP_PEAK, resolveCorridorMerges, secondsSinceLocalMidnight, serviceDay, wibIsoString } from 'utils/fare'
import type { RouteLeg } from '@commute/tsundere'

const ctx: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-18T08:00:00+07:00') }
/** The LRTJBDB cap depends on the time. */
const peakCtx: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T08:00:00+07:00') } // Mon 08:00 WIB
const offpeakCtx: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T12:00:00+07:00') } // Mon 12:00 WIB

/** With a default context. */
const fare = (operator: string, distanceM: number, from = 'X', to = 'Y', context: FareContext = ctx) =>
  calculateSegmentFare({ operator, distanceM, fromStationCode: from, toStationCode: to } as Parameters<typeof calculateSegmentFare>[0], context)

describe('KCI progressive fare', () => {
  it('charges the base fare up to exactly 25 km', () => {
    expect(fare('KCI', 1000)).toBe(3000)
    expect(fare('KCI', 25000)).toBe(3000)
  })

  it('adds 1000 per started 10 km block past 25 km', () => {
    expect(fare('KCI', 25001)).toBe(4000)
    expect(fare('KCI', 35000)).toBe(4000)
    expect(fare('KCI', 54800)).toBe(6000) // Bogor-Jakarta Kota
  })
})

describe('KA Bandara (KCI line A) fare', () => {
  const airport = (from: string, to: string, lineCode = 'A') =>
    calculateSegmentFare({ operator: 'KCI', lineCode, distanceM: 30000, fromStationCode: from, toStationCode: to }, ctx)

  it('prices airport pairs from the table, in either direction', () => {
    expect(airport('MRI', 'BST')).toBe(85000)
    expect(airport('BST', 'DU')).toBe(70000)
    expect(airport('BPR', 'BST')).toBe(35000)
  })

  it('leaves a pair without the airport unpriced', () => {
    expect(airport('MRI', 'DU')).toBeNull()
  })

  it('keeps the distance formula for every other KCI line', () => {
    expect(airport('MRI', 'DU', 'C')).toBe(4000)
  })
})

describe('LRTJ flat fare', () => {
  it('is 5000 regardless of distance', () => {
    expect(fare('LRTJ', 12000)).toBe(5000)
  })
})

describe('TJ flat fare', () => {
  const on = (iso: string): FareContext => ({ paymentMethod: 'STORED_VALUE', departureAt: new Date(iso) })

  it('is 3500 regardless of distance', () => {
    expect(fare('TJ', 1000)).toBe(3500)
    expect(fare('TJ', 40000)).toBe(3500)
  })

  it('becomes 5000 on 2 January 2027', () => {
    expect(fare('TJ', 1000, 'X', 'Y', on('2026-12-30T12:00:00+07:00'))).toBe(3500)
    expect(fare('TJ', 1000, 'X', 'Y', on('2027-01-02T00:00:00+07:00'))).toBe(5000)
    expect(fare('TJ', 40000, 'X', 'Y', on('2027-06-01T12:00:00+07:00'))).toBe(5000)
  })
})

describe('promo days', () => {
  const on = (iso: string, paymentMethod: FareContext['paymentMethod'] = 'STORED_VALUE'): FareContext =>
    ({ paymentMethod, departureAt: new Date(iso) })
  const newYear = on('2027-01-01T12:00:00+07:00')

  it('charges Rp1 on MRT, LRT Jakarta and TransJakarta', () => {
    expect(fare('MRTJ', 0, 'LBB', 'BHI', newYear)).toBe(1)
    expect(fare('LRTJ', 0, 'X', 'Y', newYear)).toBe(1)
    expect(fare('TJ', 0, 'X', 'Y', newYear)).toBe(1)
  })

  it('charges Rp1 on KRL and LRT Jabodebek at New Year, not at Christmas', () => {
    const christmas = on('2026-12-25T12:00:00+07:00')
    expect(fare('KCI', 60000, 'X', 'Y', newYear)).toBe(1)
    expect(fare('LRTJBDB', 0, 'DKA', 'PAN', newYear)).toBe(1)
    expect(fare('KCI', 10000, 'X', 'Y', christmas)).toBe(3000)
    expect(fare('LRTJBDB', 0, 'DKA', 'PAN', christmas)).toBe(8500)
  })

  it('leaves the airport train at its normal fare', () => {
    const airport = { operator: 'KCI' as const, lineCode: 'A', distanceM: 0, fromStationCode: 'MRI', toStationCode: 'BST' }
    expect(calculateSegmentFare(airport, newYear)).toBe(calculateSegmentFare(airport, on('2026-12-30T12:00:00+07:00')))
    expect(calculateSegmentFare(airport, newYear)).toBeGreaterThan(1)
  })

  it('runs from midnight to midnight in Jakarta, on the announced days only', () => {
    expect(fare('TJ', 0, 'X', 'Y', on('2026-12-30T23:59:59+07:00'))).toBe(3500)
    expect(fare('TJ', 0, 'X', 'Y', on('2026-12-31T00:00:00+07:00'))).toBe(1)
    expect(fare('TJ', 0, 'X', 'Y', on('2027-01-01T23:59:59+07:00'))).toBe(1)
    expect(fare('TJ', 0, 'X', 'Y', on('2027-01-02T00:00:00+07:00'))).toBe(5000)
  })

  it('covers QRIS Tap too', () => {
    expect(fare('MRTJ', 0, 'LBB', 'BHI', on('2027-01-01T12:00:00+07:00', 'QRIS_TAP'))).toBe(1)
  })

  it('keeps an unknown fare unknown', () => {
    expect(fare('MRTJ', 0, 'ZZ', 'QQ', newYear)).toBeNull()
  })
})

describe('LRTJBDB matrix fare with cap', () => {
  it('prices from the official matrix, not the edge distance', () => {
    // The published table's price, not one by distance.
    expect(fare('LRTJBDB', 5549, 'DKA', 'PAN', peakCtx)).toBe(8500)
    expect(fare('LRTJBDB', 1, 'DKA', 'PAN', peakCtx)).toBe(8500)
  })

  it('is direction-agnostic', () => {
    expect(fare('LRTJBDB', 0, 'PAN', 'DKA', peakCtx)).toBe(8500)
  })

  it('takes the peak table as published during peak hours', () => {
    expect(fare('LRTJBDB', 0, 'DKA', 'HAR', peakCtx)).toBe(LRTJBDB_FARE_CAP_PEAK) // 20000
    expect(fare('LRTJBDB', 0, 'HAR', 'CWG', peakCtx)).toBe(14800)
  })

  it('caps at the lower off-peak ceiling off-peak', () => {
    expect(fare('LRTJBDB', 0, 'DKA', 'HAR', offpeakCtx)).toBe(LRTJBDB_FARE_CAP_OFFPEAK) // 10000
    expect(fare('LRTJBDB', 0, 'HAR', 'CWG', offpeakCtx)).toBe(LRTJBDB_FARE_CAP_OFFPEAK)
  })

  it('below both caps, the fare is the same regardless of time (only the ceiling moves)', () => {
    expect(fare('LRTJBDB', 0, 'DKA', 'KUA', peakCtx)).toBe(7100)
    expect(fare('LRTJBDB', 0, 'DKA', 'KUA', offpeakCtx)).toBe(7100)
  })

  it('returns null for a pair missing from the matrix', () => {
    expect(fare('LRTJBDB', 2500, 'X', 'Y', peakCtx)).toBeNull()
  })
})

describe('MRTJ matrix fare', () => {
  it('returns the matrix value for a known pair', () => {
    expect(fare('MRTJ', 15700, 'LBB', 'BHI')).toBe(14000)
  })

  it('is direction-agnostic', () => {
    expect(fare('MRTJ', 15700, 'BHI', 'LBB')).toBe(14000)
    expect(fare('MRTJ', 800, 'DKA', 'BHI')).toBe(3000)
    expect(fare('MRTJ', 800, 'BHI', 'DKA')).toBe(3000)
  })

  it('returns null for codes missing from the matrix', () => {
    expect(fare('MRTJ', 1000, 'ZZ', 'QQ')).toBeNull()
  })
})

describe('unknown operator', () => {
  it('returns null instead of guessing', () => {
    expect(fare('NUL', 1000)).toBeNull()
  })
})

describe('fare context (payment method inert; departure time affects LRT cap)', () => {
  const offpeakWeekend: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-18T14:00:00+07:00') } // Sat
  const jaklingkoPeak: FareContext = { paymentMethod: 'JAKLINGKO', departureAt: new Date('2026-07-20T08:00:00+07:00') } // Mon peak

  it('KCI, MRTJ and TJ fares are unaffected by payment method or departure time', () => {
    // LRTJBDB's cap is tested above; TJ's applies per journey.
    for (const args of [['KCI', 54800], ['MRTJ', 15700, 'LBB', 'BHI'], ['TJ', 40000]] as const) {
      const [op, dist, from, to] = args
      expect(fare(op, dist, from, to, offpeakWeekend)).toBe(fare(op, dist, from, to, ctx))
      expect(fare(op, dist, from, to, jaklingkoPeak)).toBe(fare(op, dist, from, to, ctx))
    }
  })

  it('payment method alone does not change the LRT cap (only time does)', () => {
    // Same moment, different payment method.
    const storedValuePeak: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: jaklingkoPeak.departureAt }
    expect(fare('LRTJBDB', 0, 'DKA', 'HAR', jaklingkoPeak)).toBe(fare('LRTJBDB', 0, 'DKA', 'HAR', storedValuePeak))
  })
})

describe('fareTimeBucket', () => {
  it('is peak on weekday morning/evening windows (WIB)', () => {
    expect(fareTimeBucket(new Date('2026-07-20T08:00:00+07:00'))).toBe('peak') // Mon 08:00
    expect(fareTimeBucket(new Date('2026-07-20T17:30:00+07:00'))).toBe('peak') // Mon 17:30
  })

  it('uses the operator\'s published edges: 06:00-08:59 and 16:00-19:59', () => {
    expect(fareTimeBucket(new Date('2026-07-20T05:59:00+07:00'))).toBe('offpeak')
    expect(fareTimeBucket(new Date('2026-07-20T06:00:00+07:00'))).toBe('peak')
    expect(fareTimeBucket(new Date('2026-07-20T08:59:00+07:00'))).toBe('peak')
    expect(fareTimeBucket(new Date('2026-07-20T09:00:00+07:00'))).toBe('offpeak')
    expect(fareTimeBucket(new Date('2026-07-20T15:59:00+07:00'))).toBe('offpeak')
    expect(fareTimeBucket(new Date('2026-07-20T16:00:00+07:00'))).toBe('peak')
    expect(fareTimeBucket(new Date('2026-07-20T19:59:00+07:00'))).toBe('peak')
    expect(fareTimeBucket(new Date('2026-07-20T20:00:00+07:00'))).toBe('offpeak')
  })

  it('is off-peak midday, late night, and weekends', () => {
    expect(fareTimeBucket(new Date('2026-07-20T12:00:00+07:00'))).toBe('offpeak') // Mon midday
    expect(fareTimeBucket(new Date('2026-07-20T22:00:00+07:00'))).toBe('offpeak') // Mon night
    expect(fareTimeBucket(new Date('2026-07-18T08:00:00+07:00'))).toBe('offpeak') // Sat morning
  })

  it('is off-peak all day on a weekday public holiday', () => {
    expect(fareTimeBucket(new Date('2026-05-01T08:00:00+07:00'))).toBe('offpeak') // Fri, Hari Buruh
  })
})

describe('departureSlot', () => {
  it('floors to the containing 20-minute slot, never the next one', () => {
    const slot = (iso: string) => departureSlot(new Date(iso))
    expect(slot('2026-07-20T08:00:00+07:00')).toBe('0800')
    expect(slot('2026-07-20T08:19:59+07:00')).toBe('0800')
    expect(slot('2026-07-20T08:20:00+07:00')).toBe('0820')
    expect(slot('2026-07-20T08:59:00+07:00')).toBe('0840')
  })

  it('pads to four digits so keys sort and compare as strings', () => {
    expect(departureSlot(new Date('2026-07-20T00:05:00+07:00'))).toBe('0000')
    expect(departureSlot(new Date('2026-07-20T09:00:00+07:00'))).toBe('0900')
  })

  it('reads the Jakarta wall clock, not UTC', () => {
    // 08:00 WIB.
    expect(departureSlot(new Date('2026-07-20T01:00:00Z'))).toBe('0800')
  })

  it('covers the last slot of the day without rolling over', () => {
    expect(departureSlot(new Date('2026-07-20T23:59:59+07:00'))).toBe('2340')
  })
})

describe('calculateTransferFare (Dukuh Atas priced corridor)', () => {
  const at = new Date('2026-07-20T08:00:00+07:00')
  const withMethod = (paymentMethod: FareContext['paymentMethod']): FareContext => ({ paymentMethod, departureAt: at })

  it('charges Rp1 for card taps (stored value / JakLingko)', () => {
    expect(calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', withMethod('STORED_VALUE'))?.fare).toBe(1)
    expect(calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', withMethod('JAKLINGKO'))?.fare).toBe(1)
  })

  it('charges the full Rp3000 for QRIS Tap (vendor can\'t apply the discount)', () => {
    expect(calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', withMethod('QRIS_TAP'))?.fare).toBe(3000)
  })

  it('is direction-agnostic', () => {
    expect(calculateTransferFare('LRTJBDB-DKA', 'KCI-SUD', withMethod('STORED_VALUE'))?.fare).toBe(1)
    expect(calculateTransferFare('LRTJBDB-DKA', 'KCI-SUD', withMethod('QRIS_TAP'))?.fare).toBe(3000)
  })

  it('carries the corridor label', () => {
    expect(calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', withMethod('STORED_VALUE'))?.corridor.label).toBe('Transit berbayar via Peron Sudirman')
  })

  it('returns null for an ordinary (free) walking transfer', () => {
    // MRT to KCI Sudirman is free.
    expect(calculateTransferFare('MRTJ-DKA', 'KCI-SUD', withMethod('STORED_VALUE'))).toBeNull()
    expect(calculateTransferFare('KCI-BKS', 'KCI-JAKK', withMethod('QRIS_TAP'))).toBeNull()
  })
})

describe('calculateTransferFare — Sudirman passerby surcharge', () => {
  const ctx: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T08:00:00+07:00') }
  const rideLeg = (operator: string, from: string, to: string): RouteLeg =>
    ({ type: 'RIDE', operator, lineCode: 'X', fromStationId: from, toStationId: to, stationIds: [from, to], distanceM: 1000 })
  const walkLeg = (from: string, to: string): RouteLeg =>
    ({ type: 'TRANSFER', fromStationId: from, toStationId: to, distanceM: 300, noTap: false })

  it('drops the surcharge when a KCI ride arrives at KCI-SUD before the corridor (Kranji shape)', () => {
    // The gate is `from`, so look at prev.
    const surcharge = calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', ctx, { prev: rideLeg('KCI', 'KCI-KRI', 'KCI-SUD'), next: null })
    expect(surcharge).toBeNull()
  })

  it('drops the surcharge in the reverse direction when a KCI ride departs KCI-SUD after the corridor', () => {
    // The gate is `to`, so look at next.
    const surcharge = calculateTransferFare('LRTJBDB-DKA', 'KCI-SUD', ctx, { prev: null, next: rideLeg('KCI', 'KCI-SUD', 'KCI-KRI') })
    expect(surcharge).toBeNull()
  })

  it('still charges when the approach to KCI-SUD is a walk, not a KCI ride (MRT passerby)', () => {
    // The corridor's prev is the walk.
    const surcharge = calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', ctx, { prev: walkLeg('MRTJ-DKA', 'KCI-SUD'), next: null })
    expect(surcharge?.fare).toBe(1)
  })

  it('still charges for a non-KCI ride at the gate', () => {
    // MRT is not the through operator.
    const surcharge = calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', ctx, { prev: rideLeg('MRTJ', 'MRTJ-DKA', 'KCI-SUD'), next: null })
    expect(surcharge?.fare).toBe(1)
  })

  it('still charges when the KCI ride is on the far (non-gated) side of the transfer', () => {
    // The gate is `from`, so ignore `next`.
    const surcharge = calculateTransferFare('KCI-SUD', 'LRTJBDB-DKA', ctx, { prev: walkLeg('MRTJ-DKA', 'KCI-SUD'), next: rideLeg('KCI', 'LRTJBDB-DKA', 'X') })
    expect(surcharge?.fare).toBe(1)
  })
})

describe('resolveCorridorMerges', () => {
  const ctx: FareContext = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T08:00:00+07:00') }
  const ride = (operator: string, from: string, to: string): RouteLeg =>
    ({ type: 'RIDE', operator, lineCode: 'X', fromStationId: from, toStationId: to, stationIds: [from, to], distanceM: 5000 })
  const walk = (from: string, to: string, distanceM: number): RouteLeg =>
    ({ type: 'TRANSFER', fromStationId: from, toStationId: to, distanceM, noTap: false })

  it('merges a surcharged corridor + chained free walk (Setiabudi → GI shape)', () => {
    // LRT ride, paid corridor, free walk, MRT ride.
    const legs: RouteLeg[] = [
      ride('LRTJBDB', 'LRTJBDB-SET', 'LRTJBDB-DKA'),
      walk('LRTJBDB-DKA', 'KCI-SUD', 310), // corridor (surcharged)
      walk('KCI-SUD', 'MRTJ-DKA', 90), // free walk
      ride('MRTJ', 'MRTJ-DKA', 'MRTJ-BHI')
    ]
    const merges = resolveCorridorMerges(legs, ctx)
    const anchor = merges.get(1)
    expect(anchor?.kind).toBe('MERGE_ANCHOR')
    if (anchor?.kind === 'MERGE_ANCHOR') {
      expect(anchor.fromStationId).toBe('LRTJBDB-DKA') // outer end of corridor
      expect(anchor.toStationId).toBe('MRTJ-DKA') // outer end of free walk
      expect(anchor.distanceM).toBe(310 + 90 + 140) // + internal peron walk
      expect(anchor.fare).toBe(1)
    }
    expect(merges.get(2)).toEqual({ kind: 'ABSORBED' })
  })

  it('does not merge a lone surcharged corridor with no adjacent free walk', () => {
    const legs: RouteLeg[] = [
      ride('KCI', 'KCI-BKS', 'KCI-SUD'), // already waived
      walk('KCI-SUD', 'LRTJBDB-DKA', 310)
    ]
    expect(resolveCorridorMerges(legs, ctx).size).toBe(0)
  })

  it('does not merge when the corridor is waived (through-rider, no fee)', () => {
    // Waived, so there is nothing to merge.
    const legs: RouteLeg[] = [
      ride('KCI', 'KCI-KRI', 'KCI-SUD'),
      walk('KCI-SUD', 'LRTJBDB-DKA', 310), // waived after a KCI ride
      ride('LRTJBDB', 'LRTJBDB-DKA', 'LRTJBDB-RAS')
    ]
    expect(resolveCorridorMerges(legs, ctx).size).toBe(0)
  })

  it('does not merge an ordinary free walk with no corridor', () => {
    const legs: RouteLeg[] = [ride('KCI', 'KCI-A', 'KCI-B'), walk('KCI-B', 'KCI-C', 200), ride('KCI', 'KCI-C', 'KCI-D')]
    expect(resolveCorridorMerges(legs, ctx).size).toBe(0)
  })
})

describe('serviceDay', () => {
  const on = (iso: string) => serviceDay(new Date(iso))

  it('reads the day in Jakarta time, not UTC', () => {
    // Already Saturday in WIB.
    expect(on('2026-07-24T22:00:00Z')).toBe('SAT')
    // Still Saturday in WIB, just before midnight.
    expect(on('2026-07-25T16:59:00Z')).toBe('SAT')
  })

  it('buckets the ordinary week', () => {
    expect(on('2026-07-20T09:00:00+07:00')).toBe('WD') // Monday
    expect(on('2026-07-24T09:00:00+07:00')).toBe('WD') // Friday
    expect(on('2026-07-25T09:00:00+07:00')).toBe('SAT')
    expect(on('2026-07-26T09:00:00+07:00')).toBe('SUN')
  })

  // Holidays run Sunday service.
  it('treats a listed national holiday as a Sunday', () => {
    // A Monday.
    expect(on('2026-08-17T09:00:00+07:00')).toBe('SUN')
    // A Friday.
    expect(on('2026-12-25T09:00:00+07:00')).toBe('SUN')
    // A Friday.
    expect(on('2027-01-01T09:00:00+07:00')).toBe('SUN')
  })

  it('treats cuti bersama as a Sunday for LRT Jabodebek only', () => {
    const at = new Date('2026-12-24T19:10:00+07:00')
    expect(serviceDay(at, 'LRTJBDB')).toBe('SUN')
    expect(serviceDay(at, 'KCI')).toBe('WD')
    expect(serviceDay(at)).toBe('WD')
    expect(fareTimeBucket(at)).toBe('offpeak')
    expect(isCutiBersama(at)).toBe(true)
    expect(isCutiBersama(new Date('2026-12-23T19:10:00+07:00'))).toBe(false)
  })

  // Falls back to its weekday.
  it('treats an unlisted holiday as its ordinary weekday', () => {
    expect(on('2028-08-17T09:00:00+07:00')).toBe('WD')
  })
})

describe('secondsSinceLocalMidnight', () => {
  it('counts from Jakarta midnight', () => {
    expect(secondsSinceLocalMidnight(new Date('2026-07-20T00:00:00+07:00'))).toBe(0)
    expect(secondsSinceLocalMidnight(new Date('2026-07-20T03:05:00+07:00'))).toBe(3 * 3600 + 5 * 60)
    expect(secondsSinceLocalMidnight(new Date('2026-07-20T23:59:59+07:00'))).toBe(86399)
  })

  it('does not read the UTC clock', () => {
    // 03:00 the next day in WIB.
    expect(secondsSinceLocalMidnight(new Date('2026-07-19T20:00:00Z'))).toBe(3 * 3600)
  })
})

describe('wibIsoString', () => {
  it('writes the local wall clock with the +07:00 offset', () => {
    expect(wibIsoString(new Date('2026-09-06T05:00:00+07:00'))).toBe('2026-09-06T05:00:00+07:00')
  })

  // Riders read this, so show Jakarta time.
  it('renders a UTC instant as the Jakarta time a rider would read', () => {
    expect(wibIsoString(new Date('2026-09-05T22:00:00Z'))).toBe('2026-09-06T05:00:00+07:00')
  })
})
