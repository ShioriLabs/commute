import { describe, expect, it } from 'vitest'
import type { RouteLeg } from '../router'
import { bestRideSplit, splitLegsAt } from './split'
import { buildTripIndex, type TripPattern } from './trips'

const at = (h: number, m = 0) => h * 3600 + m * 60
const ALL_DAYS = 0b111

const ride = (lineCode: string, stationIds: string[]): RouteLeg => ({
  type: 'RIDE',
  lineCode,
  operator: 'KCI',
  fromStationId: stationIds[0]!,
  toStationId: stationIds[stationIds.length - 1]!,
  stationIds,
  distanceM: 1000 * (stationIds.length - 1)
})

/**
 * Cikarang to Senen, 2 Dec 2026: the through 07:49 arrives 08:44; 07:01 then 6015 from Bekasi
 * arrives 08:08.
 */
const toSenen = ['KCI-CKR', 'KCI-BKST', 'KCI-BKS', 'KCI-CUK', 'KCI-KLDB', 'KCI-PSE']

const viaManggarai = (bekasiS: number): TripPattern => ({
  lineCode: 'C',
  stationIds: ['KCI-CKR', 'KCI-BKST', 'KCI-BKS', 'KCI-CUK', 'KCI-KLDB', 'KCI-MRI'],
  trips: [{ id: '5047', dayMask: ALL_DAYS, departuresS: [at(7, 1), at(7, 20), bekasiS, at(7, 33), at(7, 37), at(7, 56)] }]
})
const throughSenen: TripPattern = {
  lineCode: 'C',
  stationIds: toSenen,
  trips: [{ id: '6019', dayMask: ALL_DAYS, departuresS: [at(7, 49), at(8, 6), at(8, 11), at(8, 19), at(8, 22), at(8, 44)] }]
}
const fromBekasi: TripPattern = {
  lineCode: 'C',
  stationIds: ['KCI-BKS', 'KCI-CUK', 'KCI-KLDB', 'KCI-PSE'],
  trips: [{ id: '6015', dayMask: ALL_DAYS, departuresS: [at(7, 32), at(7, 41), at(7, 44), at(8, 8)] }]
}

const options = { departureS: at(7), dayMask: ALL_DAYS }

describe('bestRideSplit', () => {
  it('changes at the stop the faster train starts from when there is time to cross for a seat', () => {
    const trips = buildTripIndex([viaManggarai(at(7, 25)), throughSenen, fromBekasi])
    const split = bestRideSplit([ride('C', toSenen)], 0, trips, options)
    expect(split).toEqual({ changeIndex: 2, arrivalS: at(8, 8), hint: 'ORIGIN_SEAT' })
  })

  it('falls back to the same-platform change when the seat change is too tight', () => {
    const trips = buildTripIndex([viaManggarai(at(7, 28)), throughSenen, fromBekasi])
    const platforms = new Map([['KCI-CUK:C:KCI-KLDB', '3/4']])
    const split = bestRideSplit([ride('C', toSenen)], 0, trips, { ...options, platforms })
    expect(split).toEqual({ changeIndex: 3, arrivalS: at(8, 8), hint: 'SAME_PLATFORM' })
  })

  it('names no reason when the platforms are unknown', () => {
    const trips = buildTripIndex([viaManggarai(at(7, 28)), throughSenen, fromBekasi])
    expect(bestRideSplit([ride('C', toSenen)], 0, trips, options)).toEqual({ changeIndex: 4, arrivalS: at(8, 8) })
  })

  it('times a ride no single train covers', () => {
    const trips = buildTripIndex([viaManggarai(at(7, 25)), fromBekasi])
    expect(bestRideSplit([ride('C', toSenen)], 0, trips, options)?.arrivalS).toBe(at(8, 8))
  })

  it('offers nothing when only the through train runs', () => {
    const trips = buildTripIndex([throughSenen])
    expect(bestRideSplit([ride('C', toSenen)], 0, trips, options)).toBeNull()
  })

  it('never splits a separately gated line', () => {
    const trips = buildTripIndex([viaManggarai(at(7, 25)), throughSenen, fromBekasi])
    const gated = { ...options, gatedLines: new Set(['C']) }
    expect(bestRideSplit([ride('C', toSenen)], 0, trips, gated)).toBeNull()
  })

  it('leaves short rides alone', () => {
    const trips = buildTripIndex([fromBekasi])
    expect(bestRideSplit([ride('C', ['KCI-BKS', 'KCI-CUK', 'KCI-KLDB'])], 0, trips, options)).toBeNull()
  })
})

describe('splitLegsAt', () => {
  it('cuts one ride in two at the change stop and shares its distance by stops', () => {
    const [first, second] = splitLegsAt([ride('C', toSenen)], 0, 2) as Extract<RouteLeg, { type: 'RIDE' }>[]
    expect(first!.stationIds).toEqual(['KCI-CKR', 'KCI-BKST', 'KCI-BKS'])
    expect(second!.stationIds).toEqual(['KCI-BKS', 'KCI-CUK', 'KCI-KLDB', 'KCI-PSE'])
    expect(first!.toStationId).toBe('KCI-BKS')
    expect(second!.fromStationId).toBe('KCI-BKS')
    expect(first!.distanceM + second!.distanceM).toBe(5000)
  })
})

describe('continuations', () => {
  const inbound: TripPattern = {
    lineCode: 'C',
    stationIds: ['KCI-KMO', 'KCI-RJW', 'KCI-KPB'],
    trips: [{ id: '6011', dayMask: ALL_DAYS, departuresS: [at(7, 12), at(7, 15), at(7, 18)] }]
  }
  const onward: TripPattern = {
    lineCode: 'C',
    stationIds: ['KCI-KPB', 'KCI-AK', 'KCI-DU'],
    trips: [{ id: '6012', dayMask: ALL_DAYS, departuresS: [at(7, 25), at(7, 29), at(7, 33)] }]
  }
  const legs = [ride('C', ['KCI-KMO', 'KCI-RJW', 'KCI-KPB', 'KCI-AK', 'KCI-DU'])]
  const options = { departureS: at(7), dayMask: ALL_DAYS }

  it('never offers one train under two numbers as a change', () => {
    expect(bestRideSplit(legs, 0, buildTripIndex([inbound, onward]), options)?.changeIndex).toBe(2)
    expect(bestRideSplit(legs, 0, buildTripIndex([inbound, onward], [{ fromTripId: '6011', stationId: 'KCI-KPB', toTripId: '6012' }]), options)).toBeNull()
  })
})
