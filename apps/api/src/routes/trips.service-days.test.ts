import { describe, expect, it } from 'vitest'
import type { FareResultLeg } from '@commute/schemas'
import { TOPOLOGY } from 'db/data/topology'
import { findFareRoute, nextServiceAt } from 'routes/fares'
import { searchTrips } from 'routes/internal'
import { assembleJourney, planJourney, stationNamer } from 'utils/fare-journey'
import { lineCodeOf } from 'utils/ids'
import { linesOffOn, type ServiceDayName } from 'utils/service-days'
import { places, router } from './trips.snapshot'

// 13E runs on weekends only and L13E on weekdays only. Never offer or name the one that is off.

const DATES: Record<ServiceDayName, string> = { WD: '2026-12-28', SAT: '2027-01-09', SUN: '2027-01-10' }
const contextAt = (day: ServiceDayName, clock = '08:30') =>
  ({ paymentMethod: 'STORED_VALUE' as const, departureAt: new Date(`${DATES[day]}T${clock}:00+07:00`) })

const namer = stationNamer([])
const linesNamed = (legs: FareResultLeg[]) => legs.flatMap(leg =>
  leg.type === 'RIDE' ? (leg.serviceLines ?? [leg]).map(ref => lineCodeOf(ref.line)) : [])

const stops = TOPOLOGY.find(l => l.operator === 'TJ' && l.lineCode === '13E')!.path.map(p => `TJ-${p.station}`)
const pairs = stops.flatMap(from => stops.filter(to => to !== from).map(to => [from, to] as const))

const PURI_BETA_2 = 'TJ-H00190P'
const PASAR_SANTA = 'TJ-H00249P'

describe('lines off that day', () => {
  it('knows which lines are off', () => {
    expect([...linesOffOn('WD')].sort()).toEqual(['13E', '9N'])
    expect([...linesOffOn('SAT')]).toEqual(['L13E'])
    expect([...linesOffOn('SUN')]).toEqual(['L13E'])
  })

  it.each(['WD', 'SAT', 'SUN'] as const)('are never in a trip on %s, day or night', (day) => {
    // Every pair by day, a sample at night.
    for (const [clock, asked] of [['08:30', pairs], ['23:30', pairs.filter((_, i) => i % 7 === 0)]] as const) {
      const context = contextAt(day, clock)
      for (const [from, to] of asked) {
        const { journeys } = searchTrips(router, from, to, { places, context, observed: true })
        expect(journeys.length, `${from} > ${to}`).toBeGreaterThan(0)
        for (const j of journeys) {
          const { legs } = assembleJourney(planJourney(j.legs, j.criteria, j.labels, context), namer, context)
          expect(linesNamed(legs).filter(line => linesOffOn(day).has(line)), `${from} > ${to}`).toEqual([])
        }
      }
    }
  })

  it.each(['WD', 'SAT', 'SUN'] as const)('are never in a fare on %s', (day) => {
    const context = contextAt(day)
    for (const [from, to] of pairs) {
      const { legs } = assembleJourney(planJourney(findFareRoute(router, from, to, day)!, null, [], context), namer, context)
      expect(linesNamed(legs).filter(line => linesOffOn(day).has(line)), `${from} > ${to}`).toEqual([])
    }
  })

  // The express skips Pasar Santa. Searching without 13E would send the rider past it and back.
  it('keep the path of a fare when another line covers it', () => {
    const legs = findFareRoute(router, PURI_BETA_2, PASAR_SANTA, 'WD')!
    expect(legs).toEqual(findFareRoute(router, PURI_BETA_2, PASAR_SANTA, 'SAT'))
    const journey = assembleJourney(planJourney(legs, null, [], contextAt('WD')), namer, contextAt('WD'))
    expect(linesNamed(journey.legs)).toContain('13B')
    expect(journey.legs).toHaveLength(1)
    expect(journey.totalFare).toBe(3500)
  })

  it('never reopen the same day', () => {
    const only13E = { originIds: new Set([PURI_BETA_2]), targetIds: new Set([PASAR_SANTA]) }
    const others = new Set(TOPOLOGY.map(l => l.lineCode).filter(code => code !== '13E'))
    const at = (day: ServiceDayName) => nextServiceAt(router, PURI_BETA_2, PASAR_SANTA, contextAt(day, '03:00'), others, only13E, true)
    expect(at('WD')).toBeNull()
    expect(at('SAT')?.departureS).toBe(5 * 3600)
  })
})
