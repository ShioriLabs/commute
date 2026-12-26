import type { Searchable } from '@commute/schemas'
import { describe, expect, it } from 'vitest'
import { rankStations } from '~/components/fare-sheet/station-ranking'
import { toPickableStations } from '~/components/fare-sheet/pickable-station'
import { rankSearchables } from './rank-searchables'

const station = (id: string, title: string, score: number, ...aliases: string[]): Searchable => ({
  type: 'STATION', title, to: `/stations/${id.replace('-', '/')}`, keywords: [title.toLowerCase(), ...aliases], operator: 'TJ', score, lines: [], data: { 'station-id': id }
})
const line: Searchable = {
  type: 'LINE', title: 'Lin Bogor', to: '/lines/KCI/B', keywords: ['lin bogor'], operator: 'KCI',
  line: { name: 'Lin Bogor', lineCode: 'B', colorCode: '#EE2E24', operator: 'KCI' }
}
const all = [
  station('TJ-1', 'Cipinang', 100), station('TJ-2', 'Pinang Ranti', 0),
  station('TJ-3', 'Kemanggisan', 100, 'slipi kemanggisan'), station('TJ-4', 'Widya Chandra', 0, 'lipi'),
  station('TJ-5', 'Penggilingan', 100), station('TJ-6', 'Petukangan D\'MASIV', 0), station('TJ-7', 'Demasivan', 100), line
]

describe('matches at the start of a word', () => {
  const search = (query: string) => rankSearchables(all, query).map(place => place.title)
  const pick = (query: string) => rankStations(toPickableStations(all), query).map(place => place.name)

  it('come before more popular ones inside a word', () => {
    expect(search('pinang')).toEqual(['Pinang Ranti', 'Cipinang'])
    expect(pick('pinang')).toEqual(['Pinang Ranti', 'Cipinang'])
  })

  it('count in a nickname too', () => {
    expect(search('lipi')).toEqual(['Widya Chandra', 'Kemanggisan'])
    expect(pick('lipi')).toEqual(['Widya Chandra', 'Kemanggisan'])
  })

  it('put a line above a station', () => {
    expect(search('lin')).toEqual(['Lin Bogor', 'Penggilingan'])
  })

  it('count after punctuation', () => {
    expect(search('masiv')).toEqual(['Petukangan D\'MASIV', 'Demasivan'])
  })
})
