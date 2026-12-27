import { describe, expect, it } from 'vitest'

import type { PublicStation } from 'db/repositories/stations'
import { ALL_LINES } from 'utils/line'
import { describeLine, parseLine, parseLink, parseMinutes, parseNote, suggestLines, suggestStations } from './options'

const station = (id: string, name: string, lines: string[], officialName = name): PublicStation => {
  const [operator, code] = id.split('-') as ['KCI', string]
  return {
    id, name, officialName, code, operator, lines,
    regionCode: 'CGK', amenities: [], latitude: null, longitude: null, score: 0, searchable: true
  }
}

const firstLine = (query: string) => suggestLines(query)[0]?.value

describe('suggestLines', () => {
  it.each([
    ['', 'KCI'],
    ['lrt jabodebek', 'LRTJBDB'],
    ['bekasi', 'LRTJBDB:BK'],
    ['krl', 'KCI'],
    ['krl bogor', 'KCI:B'],
    ['1', 'TJ:1'],
    ['tj 13', 'TJ:13']
  ])('puts the obvious line first for "%s"', (query, value) => {
    expect(firstLine(query)).toBe(value)
  })

  it('stays within what Discord accepts', () => {
    for (const query of ['', 'transjakarta', 'blok m']) {
      const choices = suggestLines(query)
      expect(choices.length).toBeLessThanOrEqual(25)
      for (const { name } of choices) expect(name.length).toBeLessThanOrEqual(100)
    }
  })

  it('suggests nothing for an unknown line', () => {
    expect(suggestLines('shinkansen')).toEqual([])
  })
})

describe('parseLine', () => {
  it('reads back every line', () => {
    for (const [operator, lines] of Object.entries(ALL_LINES)) {
      for (const line of lines) {
        expect(parseLine(`${operator}:${line.lineCode}`)).toEqual({ operator, line })
      }
    }
  })

  it.each(['', 'NUL', 'lrt jabodebek', 'KCI:NOPE', 'toString', 'KCI:', undefined, 1])('refuses %j', (value) => {
    expect(parseLine(value)).toBeNull()
  })

  it('names lines so their operator is clear', () => {
    expect(describeLine(parseLine('LRTJBDB')!)).toBe('LRT Jabodebek')
    expect(describeLine(parseLine('KCI:B')!)).toBe('Lin Bogor, Commuter Line')
    expect(describeLine(parseLine('TJ:1')!)).toBe('TransJakarta 1 (Blok M - Kota)')
  })
})

describe('suggestStations', () => {
  const stations = [
    station('KCI-PSM', 'Pasar Minggu', ['KCI:B']),
    station('KCI-MRI', 'Manggarai', ['KCI:B', 'KCI:C']),
    station('KCI-THB', 'Tanah Abang', ['KCI:C'])
  ]
  const ids = (query: string, line: string) =>
    suggestStations(query, parseLine(line)!, stations).map(({ value }) => value)

  it('offers the chosen line only', () => {
    expect(ids('', 'KCI:B')).toEqual(['KCI-MRI', 'KCI-PSM'])
    expect(ids('', 'KCI')).toHaveLength(3)
    expect(ids('', 'MRTJ')).toEqual([])
  })

  it('finds nicknames and short forms', () => {
    expect(ids('pasming', 'KCI:B')).toEqual(['KCI-PSM'])
    expect(ids('ps minggu', 'KCI:B')).toEqual(['KCI-PSM'])
    expect(ids('tenabang', 'KCI')).toEqual(['KCI-THB'])
  })

  it('tells apart haltes that share a name', () => {
    const twins = [
      station('TJ-A', 'Pancoran', ['TJ:9'], 'Pancoran Arah Barat'),
      station('TJ-B', 'Pancoran', ['TJ:9'], 'Pancoran Arah Timur')
    ]
    expect(suggestStations('', parseLine('TJ:9')!, twins).map(({ name }) => name).sort())
      .toEqual(['Pancoran (Pancoran Arah Barat)', 'Pancoran (Pancoran Arah Timur)'])
  })
})

describe('the other options', () => {
  it('tidies a note and refuses an empty or long one', () => {
    expect(parseNote('  pintu \n rungkad ')).toBe('pintu rungkad')
    expect(parseNote('a'.repeat(80))).toHaveLength(80)
    for (const value of ['', '  ', 'a'.repeat(81), undefined]) expect(parseNote(value)).toBeNull()
  })

  it('takes https links only', () => {
    expect(parseLink('https://x.com/a/status/1')).toBe('https://x.com/a/status/1')
    for (const value of ['http://x.com', 'javascript:alert(1)', 'x.com', 'https://a:b@x.com', `https://x.com/${'a'.repeat(500)}`]) {
      expect(parseLink(value)).toBeNull()
    }
  })

  it('takes 1 to 240 minutes, 60 when left out', () => {
    expect(parseMinutes(undefined)).toBe(60)
    expect(parseMinutes(240)).toBe(240)
    for (const value of [0, 241, 1.5, '60']) expect(parseMinutes(value)).toBeNull()
  })
})
