import { describe, expect, it } from 'vitest'
import { formatClock, formatDuration, formatEstimate, formatKm, formatFare, formatHourMinute, formatRupiah } from './format'

describe('formatRupiah', () => {
  it('renders whole rupiah with no fractional part', () => {
    // Fares are whole.
    expect(formatRupiah(14000)).not.toContain(',00')
  })

  it('groups thousands and carries the currency marker', () => {
    const formatted = formatRupiah(14000)
    expect(formatted).toContain('14')
    expect(formatted).toMatch(/Rp/)
  })

  it('formats zero rather than falling back to an empty string', () => {
    expect(formatRupiah(0)).toMatch(/Rp/)
  })

  it('rounds rather than truncating', () => {
    // It must round, not cut.
    expect(formatRupiah(2500.6)).toContain('2.501')
  })

  it('has no space between the currency marker and the amount', () => {
    expect(formatRupiah(14000)).toBe('Rp14.000')
  })
})

describe('formatKm', () => {
  it('converts metres to kilometres at one decimal', () => {
    expect(formatKm(1500)).toBe('1,5 km')
  })

  it('drops the decimal when the value is whole', () => {
    expect(formatKm(2000)).toBe('2 km')
  })

  it('rounds to one decimal rather than showing walking-scale noise', () => {
    expect(formatKm(1234)).toBe('1,2 km')
  })

  it('renders sub-kilometre distances without a leading zero problem', () => {
    expect(formatKm(634)).toBe('0,6 km')
  })

  it('handles zero', () => {
    expect(formatKm(0)).toBe('0 km')
  })
})

describe('formatClock', () => {
  it('renders a Jakarta wall clock with the dot separator', () => {
    // With a dot, as on the boards.
    expect(formatClock('2026-09-07T07:14:00+07:00')).toBe('07.14')
    expect(formatClock('2026-09-07T19:05:00+07:00')).toBe('19.05')
  })

  // Always Jakarta time.
  it('reads in Jakarta time whatever zone the instant is written in', () => {
    expect(formatClock('2026-09-07T00:14:00+00:00')).toBe('07.14')
  })

  // 00.23, never 24.23.
  it('shows a past-midnight arrival as a small-hours time', () => {
    expect(formatClock('2026-09-08T00:23:00+07:00')).toBe('00.23')
  })

  it('never throws on a bad date', () => {
    expect(formatClock('')).toBe('')
  })
})

describe('formatHourMinute', () => {
  it('wraps minutes past midnight', () => {
    expect(formatHourMinute(24 * 60 + 5)).toBe('00.05')
    expect(formatHourMinute(19 * 60 + 6)).toBe('19.06')
  })

  it('matches the browser for every minute of the day', () => {
    const browser = new Intl.DateTimeFormat('id-ID', { timeStyle: 'short', timeZone: 'UTC' })
    for (let minute = 0; minute < 1440; minute++) {
      expect(formatHourMinute(minute)).toBe(browser.format(minute * 60_000))
    }
  })
})

describe('formatDuration', () => {
  it('reads as minutes under an hour', () => {
    expect(formatDuration('2026-09-07T22:54:00+07:00', '2026-09-07T23:08:00+07:00')).toBe('14 mnt')
  })

  it('stays in minutes up to two hours, and splits hours out past that', () => {
    expect(formatDuration('2026-09-07T08:00:00+07:00', '2026-09-07T09:05:00+07:00')).toBe('65 mnt')
    expect(formatDuration('2026-09-07T08:00:00+07:00', '2026-09-07T10:00:00+07:00')).toBe('120 mnt')
    expect(formatDuration('2026-09-07T08:00:00+07:00', '2026-09-07T10:01:00+07:00')).toBe('2 j 1 mnt')
  })

  // Plain subtraction works.
  it('crosses midnight without wrapping', () => {
    expect(formatDuration('2026-09-07T23:10:00+07:00', '2026-09-08T00:15:00+07:00')).toBe('65 mnt')
  })

  // Never below zero.
  it('says nothing when the span is impossible', () => {
    expect(formatDuration('2026-09-07T09:00:00+07:00', '2026-09-07T08:00:00+07:00')).toBe('')
  })
})

describe('formatEstimate', () => {
  // It must not look like a timetable.
  it('marks the figure as approximate, in the same shape as a duration', () => {
    expect(formatEstimate(45 * 60)).toBe('±45 mnt')
    expect(formatEstimate(65 * 60)).toBe('±65 mnt')
    expect(formatEstimate(128 * 60)).toBe('±2 j 8 mnt')
  })

  it('rounds to the minute and never claims zero', () => {
    expect(formatEstimate(44 * 60 + 31)).toBe('±45 mnt')
    expect(formatEstimate(20)).toBe('±1 mnt')
  })
})

describe('formatFare', () => {
  it('calls a free ride free', () => {
    expect(formatFare(0)).toBe('Gratis')
    expect(formatFare(3000)).toBe('Rp3.000')
  })
})
