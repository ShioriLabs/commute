import type { ResolvedSearchableHub, ResolvedSearchableLine, ResolvedSearchableStation, SearchableLine } from '@commute/schemas'
import { describe, expect, it } from 'vitest'
import { getForegroundColor } from 'utils/colors'

const bekasi: SearchableLine = {
  name: 'Lin Bekasi',
  lineCode: 'BK',
  colorCode: '#118f4a',
  operator: 'LRTJBDB'
}

// `line` is one line, `lines` a list. Mixing them up crashed the search on "si".
describe('resolved searchable variants', () => {
  it('gives a LINE exactly one line, not a list', () => {
    const entry: ResolvedSearchableLine = {
      type: 'LINE',
      title: 'Lin Bekasi',
      to: '/lines/LRTJBDB/BK',
      keywords: ['lin bekasi', 'bekasi', 'bk'],
      operator: 'LRTJBDB',
      line: bekasi
    }

    // This used to throw.
    expect(() => getForegroundColor(entry.line.colorCode)).not.toThrow()
    expect(getForegroundColor(entry.line.colorCode)).toBe('LIGHT')
  })

  it('gives a STATION a list of lines and its own operator', () => {
    const entry: ResolvedSearchableStation = {
      type: 'STATION',
      title: 'Bekasi',
      to: '/stations/KCI/BKS',
      keywords: ['bekasi', 'bks'],
      operator: 'KCI',
      lines: [bekasi]
    }

    expect(entry.lines).toHaveLength(1)
    expect(entry.operator).toBe('KCI')
  })

  // A hub has many operators, so read each line's.
  it('gives a HUB lines without an entry-level operator', () => {
    const entry: ResolvedSearchableHub = {
      type: 'HUB',
      title: 'Dukuh Atas',
      to: '/hubs/dukuh-atas',
      keywords: ['dukuh atas'],
      lines: [bekasi]
    }

    expect(entry.lines[0]?.operator).toBe('LRTJBDB')
    expect('operator' in entry).toBe(false)
  })
})
