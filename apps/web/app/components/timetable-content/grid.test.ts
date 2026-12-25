import { describe, expect, it } from 'vitest'
import type { CompactLineGroupedTimetable } from '@commute/schemas'
import { buildGroups, destinationMarks, formatHourMinute, hourBlocks, serviceDayMidnight, type DepartureRow } from './grid'

const row = (boundFor: string, minute: number): DepartureRow => ({ key: `${boundFor}:${minute}`, tripNumber: null, boundFor, via: null, minute, sortKey: minute })

describe('destinationMarks', () => {
  it('leaves a single-destination direction unmarked', () => {
    const { primary, marks } = destinationMarks([row('Bogor', 1), row('Bogor', 2)])
    expect(primary).toBe('Bogor')
    expect(marks.size).toBe(0)
  })

  it('marks every destination but the most frequent', () => {
    const { primary, marks } = destinationMarks([row('Bogor', 1), row('Bogor', 2), row('Nambo', 3), row('Depok', 4), row('Depok', 5)])
    expect(primary).toBe('Bogor')
    expect(Object.fromEntries(marks)).toEqual({ Depok: 'D', Nambo: 'N' })
  })

  it('lengthens a colliding mark', () => {
    const { marks } = destinationMarks([row('Bogor', 1), row('Bogor', 2), row('Bekasi', 3), row('Bojonggede', 4)])
    expect(Object.fromEntries(marks)).toEqual({ Bekasi: 'B', Bojonggede: 'Bo' })
  })

  it('breaks frequency ties by name', () => {
    const { primary, marks } = destinationMarks([row('Nambo', 1), row('Depok', 2)])
    expect(primary).toBe('Depok')
    expect(Object.fromEntries(marks)).toEqual({ Nambo: 'N' })
  })

  it('leaves the destination in the heading unmarked, even when a short-turn runs more', () => {
    const rows = [row('Angke', 1), row('Angke', 2), row('Angke', 3), row('Kampung Bandan', 4), row('Kampung Bandan', 5), row('Manggarai', 6)]
    const { primary, marks } = destinationMarks(rows, 'Kampung Bandan via Manggarai')
    expect(primary).toBe('Kampung Bandan')
    expect(Object.fromEntries(marks)).toEqual({ Angke: 'A', Manggarai: 'M' })
  })

  it('picks the more frequent of two named destinations', () => {
    const rows = [row('Bekasi', 1), row('Cikarang', 2), row('Cikarang', 3)]
    expect(destinationMarks(rows, 'Bekasi & Cikarang').primary).toBe('Cikarang')
    expect(destinationMarks([...rows, row('Bekasi', 4), row('Bekasi', 5)], 'Pasar Senen, Bekasi & Cikarang').primary).toBe('Bekasi')
  })

  it('falls back to the most frequent when the heading names none of them', () => {
    expect(destinationMarks([row('Angke', 1), row('Angke', 2), row('Duri', 3)], 'Kota').primary).toBe('Angke')
  })

  it('handles an empty direction', () => {
    expect(destinationMarks([]).primary).toBeNull()
  })
})

describe('hourBlocks', () => {
  const timetable = [{
    line: 'KCI:B',
    timetable: [{
      key: 'TEB',
      label: ['Bogor'],
      platformCode: '11/12',
      destinations: [{ boundFor: 'Bogor', via: null, schedules: [[null, 15], [null, 4 * 60 + 30], ...Array.from({ length: 18 }, (_, i) => [null, (5 + i) * 60]), [null, 23 * 60 + 40], [null, 23 * 60 + 55]] }]
    }]
  }] as unknown as CompactLineGroupedTimetable

  it('runs the service day from first train to the post-midnight last one', () => {
    const [group] = buildGroups(timetable, new Date('2026-12-07T00:00:00'), () => undefined)
    expect(hourBlocks(group.rows).map(b => b.hour)).toEqual([4, ...Array.from({ length: 18 }, (_, i) => 5 + i), 23, 0])
    expect(group.rows.at(-1)!.sortKey).toBe(new Date('2026-12-08T00:15:00').getTime())
  })
})

describe('serviceDayMidnight', () => {
  it('counts the small hours as the previous day', () => {
    expect(serviceDayMidnight(new Date('2026-12-08T01:30:00'))).toEqual(new Date('2026-12-07T00:00:00'))
    expect(serviceDayMidnight(new Date('2026-12-08T04:00:00'))).toEqual(new Date('2026-12-08T00:00:00'))
  })
})

describe('formatHourMinute', () => {
  it('wraps minutes past midnight', () => {
    expect(formatHourMinute(24 * 60 + 5)).toBe('00.05')
    expect(formatHourMinute(19 * 60 + 6)).toBe('19.06')
  })
})

describe('group names', () => {
  it('uses the hand-written name most departures fall under', () => {
    const [group] = buildGroups([{
      line: 'KCI:B',
      timetable: [{ key: 'TEB', label: ['Depok', 'Citayam', 'Bogor'], platformCode: null, destinations: [
        { boundFor: 'Bogor', via: null, schedules: [[null, 60]] },
        { boundFor: 'Nambo', via: null, schedules: [[null, 70]] }
      ] }]
    }] as unknown as CompactLineGroupedTimetable, new Date('2026-12-07T00:00:00'), () => undefined, 'MRI')
    expect(group.name).toBe('Bogor & Nambo')
  })

  it('leaves out places the station is already past, and names tabs by what each serves', () => {
    const tab = (key: string, label: string[], trips: Record<string, number>) => ({
      key, label, platformCode: null,
      destinations: Object.entries(trips).map(([boundFor, count]) => ({ boundFor, via: null, schedules: Array.from({ length: count }, (_, i) => [null, 300 + i]) }))
    })
    const names = (code: string, timetable: unknown[]) =>
      buildGroups([{ line: 'KCI:B', timetable }] as never, new Date(2026, 11, 14), () => undefined, code).map(g => g.name)
    expect(names('BJD', [tab('n', ['Jakarta Kota'], { 'Jakarta Kota': 20, 'Depok': 16 }), tab('s', ['Bogor'], { Bogor: 30 })])).toEqual(['Jakarta Kota', 'Bogor'])
    expect(names('CTA', [tab('b', ['Bogor'], { Bogor: 30 }), tab('n', ['Nambo'], { Nambo: 9 })])).toEqual(['Bogor', 'Nambo'])
  })

  it('falls back to the last label on uncurated lines', () => {
    const [group] = buildGroups([{ line: 'MRTJ:M', timetable: [{ key: 'a', label: ['Blok A', 'Lebak Bulus'], platformCode: null, destinations: [{ boundFor: 'Lebak Bulus', via: null, schedules: [[null, 60]] }] }] }] as never, new Date(2026, 11, 14), () => undefined)
    expect(group.name).toBe('Lebak Bulus')
  })
})

describe('buildGroups', () => {
  const group = (key: string, via: string) => ({
    key,
    label: ['Kampung Bandan'],
    platformCode: null,
    destinations: [{ boundFor: 'Kampung Bandan', via, schedules: [['5001', 480], ['5003', 500]] as [string, number][] }]
  })

  it('adds the via when two tabs of a line share a curated name', () => {
    const groups = buildGroups([{ line: 'KCI:C', timetable: [group('a', 'Manggarai'), group('b', 'Pasar Senen')] }] as never, new Date(2026, 11, 14), () => undefined, 'CUK')
    expect(groups.map(g => g.name)).toEqual(['Kampung Bandan via Manggarai', 'Kampung Bandan via Pasar Senen'])
  })

  it('leaves a unique name alone', () => {
    const groups = buildGroups([{ line: 'KCI:C', timetable: [group('a', 'Manggarai')] }] as never, new Date(2026, 11, 14), () => undefined, 'CUK')
    expect(groups.map(g => g.name)).toEqual(['Kampung Bandan'])
  })
})
