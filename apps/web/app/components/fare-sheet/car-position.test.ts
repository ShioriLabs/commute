import { describe, expect, it } from 'vitest'
import { CarPosition } from '@commute/constants'
import { carPositionReason, carPositionWords, womenOnlyCars } from './car-position'
import { ridesOf } from './steps'
import { otwJourney } from './steps.fixture'

describe('carPositionWords', () => {
  it('names one third or two, front first', () => {
    expect([1, 2, 4, 3, 6, 5].map(carPositionWords)).toEqual(['depan', 'tengah', 'belakang', 'depan atau tengah', 'tengah atau belakang', 'depan atau belakang'])
  })
})

describe('womenOnlyCars', () => {
  const { FRONT, MIDDLE, BACK } = CarPosition
  const ends = (line: string, carPosition?: number, at?: string, arrivesAt?: string) => womenOnlyCars(ridesOf(otwJourney([{ line, at, arrivesAt, board: { carPosition } }]))[0]!)?.ends ?? 0
  /** 28 December 2026 is a Monday. */
  const on = (day: string, clock: string) => `2026-12-${day}T${clock}:00+07:00`

  it('marks both ends on KRL at any hour, even with no time known', () => {
    expect(ends('KCI:C', MIDDLE | BACK, on('27', '23:40'))).toBe(BACK)
    expect(ends('KCI:C', FRONT)).toBe(FRONT)
    expect(ends('KCI:C', MIDDLE)).toBe(0)
  })

  it('marks both ends on MRT in weekday rush hours, counting a ride that runs into one', () => {
    expect(ends('MRTJ:M', FRONT | BACK, on('28', '08:59'))).toBe(FRONT | BACK)
    expect(ends('MRTJ:M', BACK, on('28', '09:00'))).toBe(0)
    expect(ends('MRTJ:M', BACK, on('28', '16:50'), on('28', '17:10'))).toBe(BACK)
    expect(ends('MRTJ:M', BACK, on('27', '08:00'))).toBe(0)
    expect(ends('MRTJ:M', BACK)).toBe(0)
  })

  it('marks only the last car on LRT Jabodebek, on weekdays', () => {
    expect(ends('LRTJBDB:BK', BACK, on('28', '12:00'))).toBe(BACK)
    expect(ends('LRTJBDB:BK', FRONT, on('28', '12:00'))).toBe(0)
    expect(ends('LRTJBDB:BK', BACK, on('27', '12:00'))).toBe(0)
    // Christmas, a Friday
    expect(ends('LRTJBDB:BK', BACK, on('25', '12:00'))).toBe(0)
  })

  it('has none on LRT Jakarta', () => {
    expect(ends('LRTJ:S', BACK, on('28', '08:00'))).toBe(0)
  })
})

describe('carPositionReason', () => {
  it('tells a door from a change, and stays quiet without a target', () => {
    expect(carPositionReason('LRTJBDB-SET:A')).toEqual({ type: 'EXIT', ref: 'A' })
    expect(carPositionReason('transfer:B')).toEqual({ type: 'CHANGE' })
    expect(carPositionReason('transfer:TJ-H00047P')).toEqual({ type: 'CHANGE' })
    expect(carPositionReason(undefined)).toBeNull()
  })
})
