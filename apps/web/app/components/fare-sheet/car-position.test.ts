import { describe, expect, it } from 'vitest'
import { carPositionReason, carPositionWords, nearWomenOnlyCar } from './car-position'
import { ridesOf } from './steps'
import { otwJourney } from './steps.fixture'

describe('carPositionWords', () => {
  it('names one third or two, front first', () => {
    expect([1, 2, 4, 3, 6, 5].map(carPositionWords)).toEqual(['depan', 'tengah', 'belakang', 'depan atau tengah', 'tengah atau belakang', 'depan atau belakang'])
  })
})

describe('nearWomenOnlyCar', () => {
  const near = (line: string, carPosition?: number) => nearWomenOnlyCar(ridesOf(otwJourney([{ line, board: { carPosition } }]))[0]!)
  it('warns on KRL at either end only', () => {
    expect([near('KCI:C', 1), near('KCI:C', 6), near('KCI:C', 2), near('KCI:C')]).toEqual([true, true, false, false])
    expect(near('LRTJBDB:BK', 4)).toBe(false)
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
