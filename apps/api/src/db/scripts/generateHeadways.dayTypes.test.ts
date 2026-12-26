import { describe, expect, it } from 'vitest'
import { DAY_HEADWAYS_S, HEADWAYS_S, LINE_DAY_MASK } from '../data/headways'
import { dayBits, packDayMask, type CalendarRow } from './generateHeadways'

/** The services in TransJakarta's calendar.txt, plus the two stale ones. */
const SERVICES: Record<string, CalendarRow> = {
  // mon  tue  wed  thu  fri  sat  sun
  HK: row('1', '1', '1', '1', '1', '0', '0'), // Mon-Fri
  HL: row('0', '0', '0', '0', '0', '1', '1'), // Sat+Sun
  HM: row('0', '0', '0', '0', '0', '0', '1'), // Sunday only
  HR: row('1', '1', '1', '1', '1', '1', '0'), // Mon-Sat
  SH: row('1', '1', '1', '1', '1', '1', '1') // daily
}

function row(...days: string[]): CalendarRow {
  const names = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']
  return Object.fromEntries(names.map((name, i) => [name, days[i]!]))
}

describe('dayBits', () => {
  it('reads each declared service off its weekday columns', () => {
    expect(dayBits(SERVICES.HK)).toEqual(['WD'])
    expect(dayBits(SERVICES.HL)).toEqual(['SAT', 'SUN'])
    expect(dayBits(SERVICES.HM)).toEqual(['SUN'])
    expect(dayBits(SERVICES.SH)).toEqual(['WD', 'SAT', 'SUN'])
  })

  // Declared in the feed but unused so far.
  it('resolves Mon-Sat without a special case', () => {
    expect(dayBits(SERVICES.HR)).toEqual(['WD', 'SAT'])
    expect(packDayMask(dayBits(SERVICES.HR!))).toBe(0b110)
  })

  it('treats an unknown service as running on no day', () => {
    expect(dayBits(undefined)).toEqual([])
    expect(packDayMask([])).toBe(0)
  })

  // Any weekday counts as WD.
  it('collapses the five weekday columns into a single WD bit', () => {
    expect(dayBits(row('0', '0', '1', '0', '0', '0', '0'))).toEqual(['WD'])
  })
})

describe('packDayMask', () => {
  it('packs WD|SAT|SUN into the high-to-low bit order the generated file uses', () => {
    expect(packDayMask(['WD'])).toBe(0b100)
    expect(packDayMask(['SAT'])).toBe(0b010)
    expect(packDayMask(['SUN'])).toBe(0b001)
    expect(packDayMask(['WD', 'SAT', 'SUN'])).toBe(0b111)
  })
})

describe('LINE_DAY_MASK', () => {
  it('records the two Sunday-only corridors as Sunday, not as weekend', () => {
    expect(LINE_DAY_MASK['7T']).toBe(0b001)
    expect(LINE_DAY_MASK['8A']).toBe(0b001)
  })

  // All-stops and Express variants on complementary days.
  it('splits 13E and L13E across the week', () => {
    expect(LINE_DAY_MASK['13E']).toBe(0b011)
    expect(LINE_DAY_MASK.L13E).toBe(0b100)
  })

  it('omits lines that run every day, so absent means 0b111', () => {
    expect(LINE_DAY_MASK['1']).toBeUndefined()
    expect(LINE_DAY_MASK['9C']).toBeUndefined()
  })
})

describe('DAY_HEADWAYS_S', () => {
  // `HM` adds Sunday trips, so SAT and SUN must stay apart.
  it('carries 9C\'s extra Sunday service without touching its Saturday figure', () => {
    expect(HEADWAYS_S['9C']).toBe(514)
    expect(DAY_HEADWAYS_S['SUN:9C']).toBe(212)
    expect(DAY_HEADWAYS_S['SAT:9C']).toBeUndefined()
  })

  it('is sparse: a day absent here means the weekday value applies', () => {
    for (const key of Object.keys(DAY_HEADWAYS_S)) {
      expect(key).toMatch(/^(SAT|SUN):/)
    }
    // The changes must not shadow the base table.
    expect(Object.keys(DAY_HEADWAYS_S).some(k => k.startsWith('WD:'))).toBe(false)
  })

  it('gives the weekend-only corridors a real frequency', () => {
    expect(DAY_HEADWAYS_S['SAT:13E']).toBe(400)
    expect(DAY_HEADWAYS_S['SUN:13E']).toBe(400)
    expect(DAY_HEADWAYS_S['SAT:9N']).toBe(1020)
  })
})
