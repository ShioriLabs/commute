import { describe, expect, it } from 'vitest'
import { dayLabel, formatHeadway, serviceHoursLabel } from './index'

// A headway is never an arrival, so always keep the tilde.
describe('formatHeadway', () => {
  it('rounds to whole minutes and marks the value as approximate', () => {
    expect(formatHeadway(420)).toBe('tiap ~7 mnt')
    expect(formatHeadway(600)).toBe('tiap ~10 mnt')
  })

  it('renders the clamped floor in the same form, not a special one', () => {
    // 120s is the floor, so never promise more.
    expect(formatHeadway(120)).toBe('tiap ~2 mnt')
  })

  it('never rounds down to zero minutes', () => {
    expect(formatHeadway(20)).toBe('tiap ~1 mnt')
  })

  it('rounds to nearest, not down', () => {
    expect(formatHeadway(170)).toBe('tiap ~3 mnt') // 2.83 min
    expect(formatHeadway(146)).toBe('tiap ~2 mnt') // 2.43 min
  })

  // No full stop at the end.
  it('carries no trailing period', () => {
    expect(formatHeadway(300).endsWith('.')).toBe(false)
  })
})

// Label only the exceptions.
describe('dayLabel', () => {
  it('says nothing about a corridor that runs all week', () => {
    expect(dayLabel(['WD', 'SAT', 'SUN'])).toBeNull()
    // The API leaves it out for every day.
    expect(dayLabel(undefined)).toBeNull()
  })

  it('names the weekday-only and weekend-only cases', () => {
    expect(dayLabel(['WD'])).toBe('hari kerja')
    expect(dayLabel(['SAT', 'SUN'])).toBe('akhir pekan')
  })

  // 7T and 8A run on Sundays, not Saturdays.
  it('keeps a single weekend day distinct from the whole weekend', () => {
    expect(dayLabel(['SUN'])).toBe('Minggu')
    expect(dayLabel(['SAT'])).toBe('Sabtu')
    expect(dayLabel(['SUN'])).not.toBe(dayLabel(['SAT', 'SUN']))
  })
})

describe('serviceHoursLabel', () => {
  it('names the corridor window, never a last bus', () => {
    expect(serviceHoursLabel({ start: '05:00', end: '22:00' })).toBe('05.00–22.00')
  })

  it('says 24 jam only when the source says so', () => {
    expect(serviceHoursLabel({ allDay: true })).toBe('24 jam')
    // Unknown, never round the clock.
    expect(serviceHoursLabel(undefined)).toBeNull()
  })
})
