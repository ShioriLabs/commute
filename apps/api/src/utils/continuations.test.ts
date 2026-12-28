import { describe, expect, it } from 'vitest'
import { TRIP_PATTERNS, type TripPattern } from 'db/data/trips'
import { buildContinuations } from 'utils/continuations'

const pattern = (stations: string[], trips: TripPattern['trips']): TripPattern => ({ line: 'C', stations, trips })

describe('buildContinuations', () => {
  it('joins Full Racket N to N+1 at Kampung Bandan and leaves Half Racket alone', () => {
    const result = buildContinuations([
      pattern(['KCI-RJW', 'KCI-KPB'], [
        { t: '6011', d: 7, f: 'Kampung Bandan', s: [100, 280] },
        { t: '5037', d: 7, f: 'Kampung Bandan', s: [100, 280] }
      ]),
      pattern(['KCI-KPB', 'KCI-AK'], [
        { t: '6012', d: 7, f: 'Cikarang', s: [340, 600] },
        { t: '5038', d: 7, f: 'Cikarang', s: [700, 900] }
      ])
    ])
    expect(result).toEqual([{ fromTripId: '6011', stationId: 'KCI-KPB', toTripId: '6012' }])
  })

  it('joins altered trains, whose numbers end in A', () => {
    const result = buildContinuations([
      pattern(['KCI-RJW', 'KCI-KPB'], [
        { t: '6011A', d: 7, f: 'Kampung Bandan', s: [100, 280] },
        { t: '6013', d: 7, f: 'Kampung Bandan', s: [400, 580] }
      ]),
      pattern(['KCI-KPB', 'KCI-AK'], [
        { t: '6012A', d: 7, f: 'Cikarang', s: [340, 600] },
        { t: '6014A', d: 7, f: 'Cikarang', s: [640, 900] }
      ])
    ])
    expect(result.map(c => [c.fromTripId, c.toTripId])).toEqual([['6011A', '6012A'], ['6013', '6014A']])
  })

  it('finds the real Full Racket hand-overs in the generated trips', () => {
    const result = buildContinuations(TRIP_PATTERNS)
    expect(result.length).toBeGreaterThan(20)
    expect(result.every(c => /^(55|60)/.test(c.fromTripId))).toBe(true)
  })
})
