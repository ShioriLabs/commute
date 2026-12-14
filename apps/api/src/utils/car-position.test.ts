import { describe, expect, it } from 'vitest'
import { CAR_POSITIONS, CarPosition, type CarPositionWindow } from '@commute/constants'
import type { FareJourney, FareResultLeg } from '@commute/schemas'
import { carPositionAt } from './car-position'
import { withCarPositions } from './journey-times'

const SETIABUDI = CAR_POSITIONS['LRTJBDB-SET:BK:DKA:LRTJBDB-SET:A'] as CarPositionWindow[]
const at = (iso: string) => new Date(iso)

describe('carPositionAt', () => {
  it('flips Setiabudi from back to middle at 10:00', () => {
    // 2026-12-14 is a Monday.
    expect(carPositionAt(SETIABUDI, at('2026-12-14T09:59:00+07:00'))).toBe(CarPosition.BACK)
    expect(carPositionAt(SETIABUDI, at('2026-12-14T10:00:00+07:00'))).toBe(CarPosition.MIDDLE)
  })

  it('counts after midnight as the previous service day, until 03:00', () => {
    expect(carPositionAt(SETIABUDI, at('2026-12-15T02:30:00+07:00'))).toBe(CarPosition.MIDDLE)
    expect(carPositionAt(SETIABUDI, at('2026-12-15T03:00:00+07:00'))).toBe(CarPosition.BACK)
  })

  it('returns 0 in a gap and for a day the window skips', () => {
    const weekdayMorning: CarPositionWindow[] = [{ from: '06:00', to: '09:00', days: ['WD'], mask: CarPosition.FRONT }]
    expect(carPositionAt(weekdayMorning, at('2026-12-14T10:00:00+07:00'))).toBe(0)
    expect(carPositionAt(weekdayMorning, at('2026-12-14T07:00:00+07:00'))).toBe(CarPosition.FRONT)
    // Saturday.
    expect(carPositionAt(weekdayMorning, at('2026-12-19T07:00:00+07:00'))).toBe(0)
  })
})

describe('withCarPositions', () => {
  const station = (id: string) => ({ id, name: id }) as FareResultLeg['from']
  const leg = (arrivalAt?: string): FareResultLeg => ({
    type: 'RIDE',
    line: 'LRTJBDB:BK',
    operator: 'LRTJBDB',
    from: station('LRTJBDB-DKA'),
    to: station('LRTJBDB-SET'),
    stationCount: 2,
    stops: [station('LRTJBDB-DKA'), station('LRTJBDB-SET')],
    headsign: null,
    distanceM: 1000,
    carPositionFor: 'LRTJBDB-SET:A',
    carPositionWindows: SETIABUDI,
    ...(arrivalAt ? { arrivalAt } : {})
  }) as FareResultLeg
  const journey = (l: FareResultLeg) => ({ legs: [l] }) as unknown as FareJourney

  it('resolves a timed leg to one mask and drops the windows', () => {
    const [early] = withCarPositions(journey(leg('2026-12-14T09:50:00+07:00'))).legs
    expect(early).toMatchObject({ carPosition: CarPosition.BACK, carPositionFor: 'LRTJBDB-SET:A' })
    expect('carPositionWindows' in early!).toBe(false)

    const [late] = withCarPositions(journey(leg('2026-12-14T10:10:00+07:00'))).legs
    expect(late).toMatchObject({ carPosition: CarPosition.MIDDLE })
  })

  it('leaves an untimed leg with its windows', () => {
    const [untimed] = withCarPositions(journey(leg())).legs
    expect(untimed).toMatchObject({ carPositionWindows: SETIABUDI })
    expect('carPosition' in untimed!).toBe(false)
  })
})
