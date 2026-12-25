import { describe, expect, it } from 'vitest'
import { assignDirections } from '~/lib/timetable-directions'
import { compactDirections, type UpcomingGroup } from './compact'

const identity = (minute: number) => minute

const cakung: UpcomingGroup[] = [
  {
    key: 'east',
    label: ['Bekasi', 'Cikarang'],
    platformCode: '1/2',
    destinations: [
      { boundFor: 'Cikarang', via: null, schedules: [[null, 1270]], over: false },
      { boundFor: 'Tambun', via: null, schedules: [[null, 1200]], over: true, restart: [null, 345] },
      { boundFor: 'Bekasi', via: null, schedules: [[null, 1258]], over: false }
    ]
  },
  {
    key: 'west-mri',
    label: ['Manggarai', 'BNI City'],
    platformCode: '3/4',
    destinations: [
      { boundFor: 'Kampung Bandan', via: 'Manggarai', schedules: [[null, 1264]], over: false },
      { boundFor: 'Angke', via: null, schedules: [[null, 1300]], over: false }
    ]
  },
  {
    key: 'west-pse',
    label: ['Kramat', 'Pasar Senen'],
    platformCode: '3/4',
    destinations: [
      { boundFor: 'Kampung Bandan', via: null, schedules: [[null, 1290]], over: false }
    ]
  }
]

describe('compactDirections', () => {
  it('merges groups sharing a platform and lists the next trains in time order', () => {
    const result = compactDirections(cakung, identity)
    expect(result).toHaveLength(2)
    expect(result[0].platformCode).toBe('1/2')
    expect(result[0].multi).toBe(true)
    expect(result[0].departures.map(d => d.boundFor)).toEqual(['Bekasi', 'Cikarang'])
    expect(result[1].label).toBe('Kampung Bandan & Angke')
    expect(result[0].label).toBe('Bekasi, Cikarang & Tambun')
    expect(result[1].departures.map(d => [d.boundFor, d.via, d.schedule[1]])).toEqual([
      ['Kampung Bandan', 'Manggarai', 1264],
      ['Kampung Bandan', null, 1290],
      ['Angke', null, 1300]
    ])
  })

  it('collapses a fully ended direction to its earliest restart, sorted last', () => {
    const groups: UpcomingGroup[] = [
      {
        key: 'a',
        label: ['Bogor'],
        platformCode: '1',
        destinations: [
          { boundFor: 'Bogor', via: null, schedules: [[null, 1400]], over: true, restart: [null, 300] },
          { boundFor: 'Depok', via: null, schedules: [[null, 1380]], over: true, restart: [null, 280] }
        ]
      },
      {
        key: 'b',
        label: ['Jakarta Kota'],
        platformCode: '2',
        destinations: [{ boundFor: 'Jakarta Kota', via: null, schedules: [[null, 1410]], over: false }]
      }
    ]
    const result = compactDirections(groups, identity)
    expect(result[0].key).toBe('platform:2')
    expect(result[0].multi).toBe(false)
    expect(result[1].departures).toEqual([])
    expect(result[1].ended).toEqual({ boundFor: undefined, restart: [null, 280], last: [null, 1400] })
  })

  it('shows one train for a single terminus and caps several at three', () => {
    const schedules: [null, number][] = [[null, 1], [null, 2], [null, 3], [null, 4]]
    const single = compactDirections([
      { key: 's', label: ['A'], platformCode: '1', destinations: [{ boundFor: 'A', via: null, schedules, over: false }] }
    ], identity)
    expect(single[0].departures).toHaveLength(1)
    const many = compactDirections([
      { key: 'm', label: ['A'], platformCode: '1', destinations: [
        { boundFor: 'A', via: null, schedules, over: false },
        { boundFor: 'B', via: null, schedules: [[null, 0]], over: false }
      ] }
    ], identity)
    expect(many[0].departures.map(d => d.schedule[1])).toEqual([0, 1, 2])
  })

  it('collapses to one row when the next trains share a terminus', () => {
    const result = compactDirections([
      { key: 'b', label: ['Depok', 'Bogor'], platformCode: '11/12', destinations: [
        { boundFor: 'Bogor', via: null, schedules: [[null, 1], [null, 2], [null, 3]], over: false },
        { boundFor: 'Depok', via: null, schedules: [[null, 9]], over: false }
      ] }
    ], identity)
    expect(result[0].multi).toBe(true)
    expect(result[0].label).toBe('Depok & Bogor')
    expect(result[0].departures.map(d => d.schedule[1])).toEqual([1])
  })

  it('keeps groups without a platform separate', () => {
    const groups: UpcomingGroup[] = [
      { key: 'x', label: ['A'], platformCode: null, destinations: [{ boundFor: 'A', via: null, schedules: [[null, 10]], over: false }] },
      { key: 'y', label: ['B'], platformCode: null, destinations: [{ boundFor: 'B', via: null, schedules: [[null, 5]], over: false }] }
    ]
    expect(compactDirections(groups, identity).map(d => d.key)).toEqual(['group:y', 'group:x'])
  })
})

describe('shortStationName', () => {
  it('abbreviates signage words wherever they start a word', async () => {
    const { shortStationName } = await import('utils/labels')
    expect(shortStationName('Kampung Bandan')).toBe('Kp. Bandan')
    expect(shortStationName('Pasar Minggu Baru')).toBe('Ps. Minggu Baru')
    expect(shortStationName('Tanjung Priok')).toBe('Tj. Priok')
    expect(shortStationName('Jakarta Kota')).toBe('Jakarta Kota')
  })
})

describe('direction label', () => {
  it('orders termini nearest first by the route stop list', () => {
    const [direction] = compactDirections([
      { key: 'b', label: ['Depok', 'Citayam', 'Bogor'], platformCode: '11/12', destinations: [
        { boundFor: 'Bogor', via: null, schedules: [[null, 1]], over: false },
        { boundFor: 'Nambo', via: null, schedules: [[null, 2]], over: false },
        { boundFor: 'Depok', via: null, schedules: [[null, 3]], over: false }
      ] }
    ], identity)
    expect(direction.label).toBe('Depok, Bogor & Nambo')
  })
})

describe('curated directions', () => {
  it('names and merges groups by LINE_DIRECTIONS', () => {
    const directions = [
      { name: 'Jakarta Kota', termini: ['Jakarta Kota', 'Manggarai'] },
      { name: 'Depok, Bogor & Nambo', termini: ['Depok', 'Bogor', 'Nambo'] }
    ]
    const result = compactDirections(assignDirections<UpcomingGroup>([
      { key: 'a', label: ['Depok'], platformCode: '11', destinations: [{ boundFor: 'Bogor', via: null, schedules: [[null, 1]], over: false }] },
      { key: 'b', label: ['Depok'], platformCode: null, destinations: [{ boundFor: 'Nambo', via: null, schedules: [[null, 2]], over: false }] },
      { key: 'c', label: ['Kota'], platformCode: '9', destinations: [{ boundFor: 'Jakarta Kota', via: null, schedules: [[null, 3]], over: false }] }
    ], directions), identity)
    expect(result.map(d => d.label)).toEqual(['Bogor & Nambo', 'Jakarta Kota'])
    expect(result[0].departures).toHaveLength(2)
  })
})

describe('joinNames', () => {
  it('joins like a sentence', async () => {
    const { joinNames } = await import('utils/labels')
    expect(joinNames(['Jakarta Kota'])).toBe('Jakarta Kota')
    expect(joinNames(['Depok', 'Bogor', 'Nambo'])).toBe('Depok, Bogor & Nambo')
  })
})

describe('Cikarang loop sections', () => {
  it('splits Jatinegara by route and merges the stick', async () => {
    const { lineDirectionsAt } = await import('@commute/constants')
    const jng: UpcomingGroup[] = [
      { key: 'e', label: ['Bekasi', 'Cikarang'], platformCode: null, destinations: [{ boundFor: 'Cikarang', via: null, schedules: [[null, 1]], over: false }, { boundFor: 'Bekasi', via: null, schedules: [[null, 4]], over: false }] },
      { key: 'm', label: ['Manggarai', 'BNI City', 'Kampung Bandan'], platformCode: '2', destinations: [{ boundFor: 'Kampung Bandan', via: 'Manggarai', schedules: [[null, 2]], over: false }] },
      { key: 's', label: ['Kramat', 'Pasar Senen', 'Kampung Bandan'], platformCode: '5', destinations: [{ boundFor: 'Jakarta Kota', via: null, schedules: [[null, 3]], over: false }] }
    ]
    expect(compactDirections(assignDirections(jng, lineDirectionsAt('KCI:C', 'JNG')), identity).map(d => d.label))
      .toEqual(['Bekasi & Cikarang', 'Manggarai & Kampung Bandan', 'Pasar Senen & Kampung Bandan'])
    expect(compactDirections(assignDirections(jng.slice(1), lineDirectionsAt('KCI:C', 'CUK')), identity).map(d => d.label))
      .toEqual(['Kampung Bandan'])
  })
})

describe('occasional directions', () => {
  const directions = [{ name: 'Jakarta Kota', termini: ['Jakarta Kota'], showWithinMinutes: 60 }]
  const group = (minute: number, over = false): UpcomingGroup[] => [
    { key: 'k', label: ['Jakarta Kota'], platformCode: null, destinations: [{ boundFor: 'Jakarta Kota', via: null, schedules: [[null, minute]], over }] }
  ]
  const until = (now: number) => (minute: number) => minute - now

  it('shows only within the window', () => {
    expect(compactDirections(assignDirections(group(100), directions), identity, until(50))).toHaveLength(1)
    expect(compactDirections(assignDirections(group(200), directions), identity, until(50))).toHaveLength(0)
  })

  it('never shows an ended row', () => {
    expect(compactDirections(assignDirections(group(100, true), directions), identity, until(50))).toHaveLength(0)
  })
})

describe('Angke to Rajawali after through-running', () => {
  it('files onward Full Racket trains by their real side and keeps turnbacks apart', async () => {
    const { lineDirectionsAt } = await import('@commute/constants')
    const ak: UpcomingGroup[] = [
      { key: 'p', label: ['Kampung Bandan', 'Pasar Senen', 'Cikarang'], platformCode: null, destinations: [{ boundFor: 'Cikarang', via: null, schedules: [['5506', 1]], over: false }, { boundFor: 'Bekasi', via: null, schedules: [['5508', 4]], over: false }] },
      { key: 'd', label: ['Duri', 'Tanah Abang', 'Cikarang'], platformCode: null, destinations: [{ boundFor: 'Bekasi', via: null, schedules: [['6002', 2]], over: false }, { boundFor: 'Cikarang', via: null, schedules: [['6004', 5]], over: false }] },
      { key: 'k', label: ['Kampung Bandan'], platformCode: null, destinations: [{ boundFor: 'Kampung Bandan', via: null, schedules: [['5037', 3]], over: false }] }
    ]
    expect(compactDirections(assignDirections(ak, lineDirectionsAt('KCI:C', 'AK')), identity).map(d => d.label))
      .toEqual(['Pasar Senen, Bekasi & Cikarang', 'Manggarai, Bekasi & Cikarang', 'Kampung Bandan'])
  })
})

describe('short-turns', () => {
  it('keep the header when the next train stops short of the named place', () => {
    const directions = [{ name: 'Kampung Bandan', termini: ['Kampung Bandan', 'Manggarai'] }]
    const [direction] = compactDirections(assignDirections<UpcomingGroup>([
      { key: 'w', label: ['Manggarai'], platformCode: '3/4', destinations: [{ boundFor: 'Manggarai', via: null, schedules: [['5179', 1], ['5181', 2]], over: false }] }
    ], directions), identity)
    expect(direction).toMatchObject({ label: 'Kampung Bandan', multi: true })
    expect(direction!.departures.map(d => d.boundFor)).toEqual(['Manggarai'])
  })
})
