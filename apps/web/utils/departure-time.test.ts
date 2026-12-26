import { describe, expect, it } from 'vitest'
import {
  composeDeparture,
  DEPARTURE_HOURS,
  DEPARTURE_SLOT_MINUTES,
  departureDays,
  formatDepartureDay,
  formatDepartureLabel,
  isSameLocalDay,
  formatTimeLabel,
  isStaleDeparture,
  minutesFor,
  msUntilDepartureStale,
  nextHalfHour,
  quantiseToSlot,
  shiftBySlot
} from './departure-time'

/** From parts, never an ISO string, which depends on the time zone. */
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min, 0, 0)

describe('quantiseToSlot', () => {
  it('floors to the containing slot, never the next one', () => {
    expect(quantiseToSlot(local(2026, 7, 20, 8, 0)).getMinutes()).toBe(0)
    expect(quantiseToSlot(local(2026, 7, 20, 8, 19)).getMinutes()).toBe(0)
    expect(quantiseToSlot(local(2026, 7, 20, 8, 20)).getMinutes()).toBe(20)
    expect(quantiseToSlot(local(2026, 7, 20, 8, 59)).getMinutes()).toBe(40)
  })

  it('clears seconds and milliseconds, so equal slots compare equal', () => {
    const messy = new Date(local(2026, 7, 20, 8, 25).getTime() + 37_500)
    expect(quantiseToSlot(messy).getTime()).toBe(local(2026, 7, 20, 8, 20).getTime())
  })

  it('leaves the hour alone when flooring within it', () => {
    expect(quantiseToSlot(local(2026, 7, 20, 23, 59)).getHours()).toBe(23)
  })
})

describe('isSameLocalDay', () => {
  it('compares calendar days, not elapsed time', () => {
    expect(isSameLocalDay(local(2026, 7, 20, 0, 5), local(2026, 7, 20, 23, 55))).toBe(true)
    // On either side of midnight.
    expect(isSameLocalDay(local(2026, 7, 20, 23, 50), local(2026, 7, 21, 0, 10))).toBe(false)
  })

  it('separates the same day across months and years', () => {
    expect(isSameLocalDay(local(2026, 7, 20), local(2026, 8, 20))).toBe(false)
    expect(isSameLocalDay(local(2026, 7, 20), local(2027, 7, 20))).toBe(false)
  })
})

describe('wheel options', () => {
  it('offers every hour', () => {
    expect(DEPARTURE_HOURS).toHaveLength(24)
    expect(DEPARTURE_HOURS[0]).toBe(0)
    expect(DEPARTURE_HOURS[23]).toBe(23)
  })

  // Other minutes give the same answer.
  it('offers only minutes the cache can tell apart', () => {
    expect(minutesFor('depart')).toEqual([0, 20, 40])
    for (const minute of minutesFor('depart')) {
      expect(minute % DEPARTURE_SLOT_MINUTES).toBe(0)
    }
  })
})

describe('composeDeparture', () => {
  it('puts a wall-clock time onto a day', () => {
    const at = composeDeparture(local(2026, 7, 21), 13, 20)
    expect(at.getDate()).toBe(21)
    expect(at.getHours()).toBe(13)
    expect(at.getMinutes()).toBe(20)
  })

  it('clears seconds so two equal picks compare equal', () => {
    const day = new Date(local(2026, 7, 21).getTime() + 42_000)
    expect(composeDeparture(day, 13, 20).getTime()).toBe(composeDeparture(local(2026, 7, 21), 13, 20).getTime())
  })
})

describe('shiftBySlot', () => {
  const now = local(2026, 7, 20, 9, 5)

  it('nudges a picked time by whole slots', () => {
    const at = local(2026, 7, 20, 13, 20).toISOString()
    expect(shiftBySlot(at, 1, now).getMinutes()).toBe(40)
    expect(shiftBySlot(at, -1, now).getMinutes()).toBe(0)
  })

  // A bit later than now.
  it('nudges from the current slot when following the clock', () => {
    const later = shiftBySlot('now', 1, now)
    expect(later.getHours()).toBe(9)
    expect(later.getMinutes()).toBe(20)
  })

  it('rolls across the hour and the day', () => {
    expect(shiftBySlot(local(2026, 7, 20, 13, 40).toISOString(), 1, now).getHours()).toBe(14)
    const midnight = shiftBySlot(local(2026, 7, 20, 23, 40).toISOString(), 1, now)
    expect(midnight.getDate()).toBe(21)
    expect(midnight.getHours()).toBe(0)
  })
})

describe('departureDays', () => {
  it('starts today and runs forward at local midnight', () => {
    const days = departureDays(local(2026, 7, 20, 13, 7))
    expect(days[0]!.getDate()).toBe(20)
    expect(days[0]!.getHours()).toBe(0)
    expect(days[1]!.getDate()).toBe(21)
  })

  it('rolls across a month boundary', () => {
    const days = departureDays(local(2026, 7, 30, 9, 0))
    expect(days[2]!.getMonth()).toBe(7) // August, zero-indexed
    expect(days[2]!.getDate()).toBe(1)
  })
})

describe('formatDepartureDay', () => {
  const now = local(2026, 7, 20, 9, 0)

  it('names the two days that have a common name', () => {
    expect(formatDepartureDay(local(2026, 7, 20), now)).toBe('Hari ini')
    expect(formatDepartureDay(local(2026, 7, 21), now)).toBe('Besok')
  })

  it('falls back to a date past those', () => {
    const label = formatDepartureDay(local(2026, 7, 23), now)
    expect(label).not.toBe('Hari ini')
    expect(label).not.toBe('Besok')
    expect(label).toBeTruthy()
  })

  it('compares by calendar day, not by elapsed hours', () => {
    // On either side of midnight.
    expect(formatDepartureDay(local(2026, 7, 21, 0, 10), local(2026, 7, 20, 23, 50))).toBe('Besok')
  })
})

describe('formatDepartureLabel', () => {
  const now = local(2026, 7, 20, 9, 0)

  it('reads as words for the follow-the-clock mode', () => {
    expect(formatDepartureLabel('now', now)).toBe('Sekarang')
  })

  it('shows the clock alone for today', () => {
    expect(formatDepartureLabel(local(2026, 7, 20, 8, 40).toISOString(), now)).toBe('08.40')
  })

  it('names the day when it is not today', () => {
    expect(formatDepartureLabel(local(2026, 7, 21, 8, 40).toISOString(), now)).toBe('Besok 08.40')
  })

  // From an edited URL.
  it('degrades to the default mode on an unparseable value', () => {
    expect(formatDepartureLabel('not-a-date', now)).toBe('Sekarang')
  })
})

describe('msUntilDepartureStale', () => {
  it('waits out the rest of the chosen slot', () => {
    // 09.00 lasts until 09.20.
    expect(msUntilDepartureStale(
      local(2026, 7, 20, 9, 0).toISOString(),
      local(2026, 7, 20, 9, 5)
    )).toBe(15 * 60_000)
  })

  it('floors to a second rather than scheduling into the past', () => {
    // Never negative, or the timer spins.
    expect(msUntilDepartureStale(
      local(2026, 7, 20, 9, 0).toISOString(),
      local(2026, 7, 20, 10, 0)
    )).toBe(1_000)
  })

  it('has no boundary for "now" or a broken instant', () => {
    expect(msUntilDepartureStale('now', local(2026, 7, 20, 9, 5))).toBeNull()
    expect(msUntilDepartureStale('not-a-date', local(2026, 7, 20, 9, 5))).toBeNull()
  })

  // The timer and isStaleDeparture must agree.
  it('lands on the moment isStaleDeparture starts reporting true', () => {
    const picked = local(2026, 7, 20, 9, 0).toISOString()
    const now = local(2026, 7, 20, 9, 5)
    const dueIn = msUntilDepartureStale(picked, now)!
    expect(isStaleDeparture(picked, new Date(now.getTime() + dueIn - 1))).toBe(false)
    expect(isStaleDeparture(picked, new Date(now.getTime() + dueIn))).toBe(true)
  })
})

describe('isStaleDeparture', () => {
  const now = local(2026, 7, 20, 9, 0)

  it('never calls the follow-the-clock mode stale', () => {
    expect(isStaleDeparture('now', now)).toBe(false)
  })

  it('is stale once the slot has passed', () => {
    expect(isStaleDeparture(local(2026, 7, 20, 8, 40).toISOString(), now)).toBe(true)
    expect(isStaleDeparture(local(2026, 7, 19, 9, 0).toISOString(), now)).toBe(true)
  })

  // By slot, so 09.00 still counts at 09.05.
  it('keeps the slot the clock is currently inside', () => {
    expect(isStaleDeparture(local(2026, 7, 20, 9, 0).toISOString(), local(2026, 7, 20, 9, 5))).toBe(false)
  })

  it('is not stale for anything ahead', () => {
    expect(isStaleDeparture(local(2026, 7, 20, 9, 20).toISOString(), now)).toBe(false)
    expect(isStaleDeparture(local(2026, 7, 21, 8, 0).toISOString(), now)).toBe(false)
  })

  it('treats an unparseable value as stale, so it resets rather than sticks', () => {
    expect(isStaleDeparture('not-a-date', now)).toBe(true)
  })
})

describe('arrival times', () => {
  const now = local(2026, 12, 28, 7, 52)

  it('step by five minutes, so 08.30 and 08.35 can be chosen', () => {
    expect(minutesFor('arrive')).toEqual([0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55])
    expect(quantiseToSlot(local(2026, 12, 28, 8, 34), 5)).toEqual(local(2026, 12, 28, 8, 30))
    expect(shiftBySlot(local(2026, 12, 28, 8, 55).toISOString(), 1, now, 5)).toEqual(local(2026, 12, 28, 9, 0))
  })

  it('start at the next half hour, never at the current time', () => {
    expect(nextHalfHour(now)).toEqual(local(2026, 12, 28, 8, 0))
    expect(nextHalfHour(local(2026, 12, 28, 8, 0))).toEqual(local(2026, 12, 28, 8, 30))
    expect(nextHalfHour(local(2026, 12, 28, 23, 40))).toEqual(local(2026, 12, 29, 0, 0))
  })

  it('go stale in the five minutes after the deadline', () => {
    const deadline = local(2026, 12, 28, 8, 30).toISOString()
    expect(isStaleDeparture(deadline, local(2026, 12, 28, 8, 34), 5)).toBe(false)
    expect(isStaleDeparture(deadline, local(2026, 12, 28, 8, 35), 5)).toBe(true)
    expect(msUntilDepartureStale(deadline, local(2026, 12, 28, 8, 30), 5)).toBe(5 * 60_000)
  })

  it('say "Tiba" in the label, while departures stay as they were', () => {
    const fareTime = local(2026, 12, 28, 8, 30).toISOString()
    const besok = local(2026, 12, 29, 8, 30).toISOString()
    expect(formatTimeLabel({ fareTime, timeMode: 'arrive' }, now)).toBe('Tiba 08.30')
    expect(formatTimeLabel({ fareTime: besok, timeMode: 'arrive' }, now)).toBe('Tiba besok 08.30')
    expect(formatTimeLabel({ fareTime: besok, timeMode: 'depart' }, now)).toBe('Besok 08.30')
    expect(formatTimeLabel({ fareTime: 'now', timeMode: 'depart' }, now)).toBe('Sekarang')
  })
})
