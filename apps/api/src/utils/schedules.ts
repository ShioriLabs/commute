import { CompactSchedule, GroupingSchedule, PublicSchedule, Schedule } from 'db/schemas/schedules'

/** "HH:MM[:SS]" to minutes since midnight. Already Jakarta time, so never go through Date. */
function toMinuteOfDay(value: string): number {
  const [hours, minutes] = value.split(':')
  return Number(hours) * 60 + Number(minutes)
}

/** In minutes since local midnight. */
export interface TimeWindow {
  fromMinute: number
  toMinute: number
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/

/** Parse an `HH:MM` param. Strict: ignoring a bad one would return the whole day. */
export function parseClockParam(value: string | undefined): number | null {
  if (value === undefined) return null
  const match = HHMM.exec(value)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/**
 * Build a window, widened to whole hours. Equal ends mean the whole day, none means no filter,
 * malformed is `invalid`.
 */
export function parseTimeWindow(
  fromRaw: string | undefined,
  toRaw: string | undefined
): TimeWindow | null | 'invalid' {
  if (fromRaw === undefined && toRaw === undefined) return null

  const from = parseClockParam(fromRaw)
  const to = parseClockParam(toRaw)

  // Malformed is an error; absent is an open end.
  if ((fromRaw !== undefined && from === null) || (toRaw !== undefined && to === null)) {
    return 'invalid'
  }

  // An open end runs to the edge of the day.
  const fromMinute = from ?? 0
  const toMinute = to ?? 1439

  // Check before snapping, or 12:13-12:47 looks the same.
  if (from !== null && to !== null && from === to) {
    return { fromMinute: 0, toMinute: 0 }
  }

  // Floor the start; end on the last minute of its hour.
  return {
    fromMinute: Math.floor(fromMinute / 60) * 60,
    toMinute: Math.floor(toMinute / 60) * 60 + 59
  }
}

/** Whether a departure is in the window. Inclusive, and wraps past midnight. */
export function isWithinWindow(minute: number, window: TimeWindow): boolean {
  const { fromMinute, toMinute } = window
  if (fromMinute === toMinute) return true // full day
  if (fromMinute < toMinute) return minute >= fromMinute && minute <= toMinute
  return minute >= fromMinute || minute <= toMinute // wraps midnight
}

/** Cache key part for a window. `all` when unfiltered. */
export function windowCacheKey(window: TimeWindow | null): string {
  return window ? `w${window.fromMinute}-${window.toMinute}` : 'all'
}

/** Filter rows to a departure window. */
export function filterByWindow<T extends { estimatedDeparture: unknown }>(
  schedules: T[],
  window: TimeWindow
): T[] {
  return schedules.filter(schedule =>
    isWithinWindow(toMinuteOfDay(schedule.estimatedDeparture as string), window))
}

/** Compact mode sends [tripNumber, minuteSinceMidnight]; full mode the public shape. */
export function mapSchedule(schedules: Schedule[], compactMode?: false): PublicSchedule[]
export function mapSchedule(schedules: GroupingSchedule[], compactMode: true): CompactSchedule[]
export function mapSchedule(schedules: GroupingSchedule[], compactMode = false) {
  if (compactMode) {
    return schedules.map((schedule): CompactSchedule => [
      schedule.tripNumber,
      toMinuteOfDay(schedule.estimatedDeparture as unknown as string)
    ])
  }

  // Leave out row ids, stationId and timestamps.
  return schedules.map((schedule): PublicSchedule => ({
    tripNumber: schedule.tripNumber,
    estimatedDeparture: schedule.estimatedDeparture as unknown as string,
    boundFor: schedule.boundFor,
    lineCode: schedule.lineCode
  }))
}
