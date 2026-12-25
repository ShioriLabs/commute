import { describe, expect, it } from 'vitest'
import { lineDirectionsAt } from '@commute/constants'
import { assignDirections, timetableDestinations } from './timetable-directions'

const group = (label: string[], trips: Record<string, number>) => ({
  label,
  destinations: Object.entries(trips).map(([boundFor, count]) => ({ boundFor, via: null, schedules: Array(count).fill(null) }))
})

describe('timetableDestinations', () => {
  it('leaves out curated names the station is already past, and short runs', () => {
    expect(timetableDestinations([{
      line: 'KCI:R',
      timetable: [
        group(['Tigaraksa', 'Rangkasbitung'], { Rangkasbitung: 58, Tigaraksa: 14 }),
        group(['Tanah Abang'], { 'Tanah Abang': 66, 'Serpong': 4, 'Parung Panjang': 2 })
      ]
    }], 'dar')).toEqual(['Tanah Abang', 'Rangkasbitung'])
  })

  it('puts the main destination of each regular direction first', () => {
    expect(timetableDestinations([
      { line: 'KCI:C', timetable: [group(['Cikarang'], { Cikarang: 2 })] },
      { line: 'KCI:B', timetable: [group(['Bogor'], { Bogor: 126, Nambo: 16, Depok: 12 })] },
      { line: 'KCI:TP', timetable: [group(['Tanjung Priok'], { 'Tanjung Priok': 32 })] }
    ], 'JAKK')).toEqual(['Bogor', 'Tanjung Priok', 'Nambo', 'Cikarang'])
  })

  it('drops sponsors, and empty directions', () => {
    expect(timetableDestinations([{
      line: 'MRTJ:M',
      timetable: [
        group(['Lebak Bulus Bank Syariah Indonesia'], { 'Lebak Bulus Bank Syariah Indonesia': 109 }),
        group(['Bundaran HI Bank Jakarta'], { 'Bundaran HI Bank Jakarta': 0 })
      ]
    }], 'BNH')).toEqual(['Lebak Bulus'])
  })
})

describe('assignDirections', () => {
  const names = (groups: ReturnType<typeof group>[], line: string, code: string) =>
    assignDirections(groups, lineDirectionsAt(line, code)).map(g => g.destinations.map(d => `${d.boundFor} > ${d.direction?.name}`))

  it('files short runs with the way their group runs', () => {
    expect(names([group(['Citayam', 'Depok', 'Jakarta Kota'], { 'Jakarta Kota': 126, 'Depok': 16 }), group(['Bogor'], { Bogor: 162 })], 'KCI:B', 'BJD'))
      .toEqual([['Jakarta Kota > Jakarta Kota', 'Depok > Jakarta Kota'], ['Bogor > Bogor']])
  })

  it('keeps the through stop in the name', () => {
    expect(names([group(['Kramat', 'Pasar Senen'], { 'Kampung Bandan': 44 })], 'KCI:C', 'JNG'))
      .toEqual([['Kampung Bandan > Pasar Senen & Kampung Bandan']])
  })

  it('keeps occasional services apart', () => {
    expect(names([group(['Kampung Bandan'], { 'Kampung Bandan': 10, 'Jakarta Kota': 3 })], 'KCI:C', 'RJW'))
      .toEqual([['Kampung Bandan > Kampung Bandan', 'Jakarta Kota > Jakarta Kota']])
  })
})
