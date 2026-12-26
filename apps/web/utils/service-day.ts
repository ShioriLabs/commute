import { CUTI_BERSAMA, CUTI_BERSAMA_WEEKEND_OPERATORS, HOLIDAYS } from '@commute/constants'
import type { CompactSchedule } from '@commute/schemas'

// The service day: a night belongs to the day it started on. Use this for sorting, never the clock alone.

const DAY_MINUTES = 1440

/** Between the last train (01:07) and the first (03:47). Only picks the board. */
const ROLLOVER_HOUR = 3

export type ServiceDayName = 'WD' | 'SAT' | 'SUN'

/**
 * For `?day=`, since the API goes by the calendar. Holidays are SUN. Pass `operator` when known;
 * cuti bersama differs.
 */
export function serviceDayOf(now: Date, operator?: string | null): ServiceDayName {
  const day = new Date(now.getTime() - ROLLOVER_HOUR * 3600_000)
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
  if (HOLIDAYS.has(iso)) return 'SUN'
  if (operator && CUTI_BERSAMA_WEEKEND_OPERATORS.has(operator.toUpperCase()) && CUTI_BERSAMA.has(iso)) return 'SUN'
  const weekday = day.getDay()
  if (weekday === 0) return 'SUN'
  if (weekday === 6) return 'SAT'
  return 'WD'
}

/** The board with tomorrow's first trains. */
export function nextServiceDayOf(now: Date, operator?: string | null): ServiceDayName {
  return serviceDayOf(new Date(now.getTime() + 24 * 3600_000), operator)
}

/**
 * After the longest gap of the day. Null when it never stops. Same as tsundere's
 * `windowFromDepartures`. Use a whole line, never one destination.
 */
export function serviceStartMinute(minutes: readonly number[], minGapMinutes = 90): number | null {
  const times = [...new Set(minutes)].sort((a, b) => a - b)
  if (times.length < 2) return null

  let largest = -1
  let lastBeforeGap = -1
  for (let i = 0; i < times.length; i++) {
    const gap = (times[(i + 1) % times.length]! - times[i]! + DAY_MINUTES) % DAY_MINUTES
    if (gap > largest) {
      largest = gap
      lastBeforeGap = i
    }
  }
  if (largest < minGapMinutes) return null
  return times[(lastBeforeGap + 1) % times.length]!
}

/** Minutes into the service day, for sorting. */
export function servicePosition(minute: number, start: number): number {
  return ((minute - start) % DAY_MINUTES + DAY_MINUTES) % DAY_MINUTES
}

/** The last `n`, earliest first, one per minute. */
export function lastDepartures(schedules: readonly CompactSchedule[], start: number, n = 3): CompactSchedule[] {
  const seen = new Set<number>()
  return [...schedules]
    .sort((a, b) => servicePosition(a[1], start) - servicePosition(b[1], start))
    .filter((schedule) => {
      if (seen.has(schedule[1])) return false
      seen.add(schedule[1])
      return true
    })
    .slice(-n)
}

/** Of the service day. */
export function firstDeparture(schedules: readonly CompactSchedule[], start: number): CompactSchedule | undefined {
  let first: CompactSchedule | undefined
  for (const schedule of schedules) {
    if (!first || servicePosition(schedule[1], start) < servicePosition(first[1], start)) first = schedule
  }
  return first
}

/** Whether the next first departure is today's, already on this board. */
export function restartsToday(nowMinute: number, start: number): boolean {
  return nowMinute >= ROLLOVER_HOUR * 60 && nowMinute < start
}

/** From the last departure until the line starts again. */
export function isServiceOver(nowMinute: number, lastMinute: number, start: number): boolean {
  return servicePosition(nowMinute, start) > servicePosition(lastMinute, start)
}

/** Since local midnight. */
export function minuteOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes()
}
