import { describe, expect, it } from 'vitest'
import { journeyKey, type KeyedLeg } from '@commute/constants'
import { otwJourney } from '~/components/fare-sheet/steps.fixture'
import { boardingClock, findJourneyByKey } from './journey-key'

const station = (id: string) => ({ id, name: id })

const ride = (line: string, from: string, to: string): KeyedLeg => ({ type: 'RIDE', line, from: station(from), to: station(to) })
const walk = (_from: string, to: string): KeyedLeg => ({ type: 'TRANSFER', to: station(to) })
const journey = (legs: KeyedLeg[]) => ({ legs })

describe('journeyKey', () => {
  it('names a single ride by line code and bare station ids', () => {
    expect(journeyKey(journey([ride('KCI:C', 'KCI-CUK', 'KCI-SUD')])))
      .toBe('C.CUK-SUD')
  })

  it('joins legs and marks the transfer between them', () => {
    const key = journeyKey(journey([
      ride('KCI:C', 'KCI-CUK', 'KCI-SUD'),
      walk('KCI-SUD', 'LRTJBDB-DKA'),
      ride('LRTJBDB:BK', 'LRTJBDB-DKA', 'LRTJBDB-RAS')
    ]))
    expect(key).toBe('C.CUK-SUD~_DKA~BK.DKA-RAS')
  })

  it('separates routes that ride the same lines through different interchanges', () => {
    const viaDukuhAtas = journey([
      ride('KCI:C', 'KCI-CUK', 'KCI-SUD'),
      walk('KCI-SUD', 'LRTJBDB-DKA'),
      ride('LRTJBDB:BK', 'LRTJBDB-DKA', 'LRTJBDB-RAS')
    ])
    const viaSetiabudi = journey([
      ride('KCI:C', 'KCI-CUK', 'KCI-SUD'),
      walk('KCI-SUD', 'LRTJBDB-SET'),
      ride('LRTJBDB:BK', 'LRTJBDB-SET', 'LRTJBDB-RAS')
    ])
    expect(journeyKey(viaDukuhAtas)).not.toBe(journeyKey(viaSetiabudi))
  })

  it('stays URL-safe', () => {
    const key = journeyKey(journey([
      ride('TJ:6', 'TJ-H00283P', 'TJ-H00069P'),
      walk('TJ-H00069P', 'LRTJBDB-RAS')
    ]))
    expect(encodeURIComponent(key)).toBe(key)
  })
})

describe('findJourneyByKey', () => {
  const rows = [
    otwJourney([{}], { key: 'C.CUK-SUD' }),
    otwJourney([{}], { key: 'B.CUK-MRI' })
  ]

  it('finds the row a key names', () => {
    expect(findJourneyByKey(rows, 'B.CUK-MRI')).toBe(1)
  })

  // Not an error: a route can legitimately vanish between the sender's request
  // and the recipient's, and the caller falls back to the first row.
  it('returns null for a route that is no longer offered', () => {
    expect(findJourneyByKey(rows, 'M.LBB-BHI')).toBeNull()
  })

  it('returns null when no key was shared', () => {
    expect(findJourneyByKey(rows, null)).toBeNull()
  })
})

describe('findJourneyByKey with a boarding time', () => {
  const rows = [
    otwJourney([{ at: '2026-10-01T22:58:00+07:00' }], { key: 'C.SUD-MRI' }),
    otwJourney([{ at: '2026-10-01T23:13:00+07:00' }], { key: 'C.SUD-MRI' }),
    otwJourney([{ at: '2026-10-01T23:21:00+07:00' }], { key: 'C.SUD-MRI' })
  ]

  it('picks the boarding of that route at that time', () => {
    expect(findJourneyByKey(rows, 'C.SUD-MRI', '2321')).toBe(2)
  })

  it('falls back to the route\'s first boarding when that train is gone', () => {
    expect(findJourneyByKey(rows, 'C.SUD-MRI', '2345')).toBe(0)
  })

  it('formats a boarding as WIB wall-clock digits', () => {
    expect(boardingClock('2026-10-01T16:05:00Z')).toBe('2305')
    expect(boardingClock('2026-10-01T17:10:00Z')).toBe('0010')
  })
})
