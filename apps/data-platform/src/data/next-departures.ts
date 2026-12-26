/** The next departures from a full day's timetable, in Jakarta minutes since midnight. */
import { jakartaMinutesSinceMidnight } from './time-jakarta'
import type { CompactLineGroupedTimetable } from './schedules-types'
import { lineCodeOf, type LineDictionary } from './network-types'

const MINUTES_PER_DAY = 24 * 60
/** Show a countdown inside this window, the time beyond it. Matches the web app. */
const RELATIVE_WINDOW_MIN = 15

export interface DepartureRow {
  lineName: string
  lineCode: string
  color: string
  boundFor: string
  via: string | null
  platformCode: string | null
  /** Minutes until departure, for sorting. */
  minutesUntil: number
  /** "HH:MM", Jakarta time. */
  time: string
  /** Countdown label, or null to show `time`. */
  relative: string | null
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function absTime(minuteOfDay: number): string {
  const m = ((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`
}

function relativeLabel(minutesUntil: number): string | null {
  if (minutesUntil >= RELATIVE_WINDOW_MIN) return null
  return minutesUntil <= 1 ? 'Sekarang' : `${minutesUntil} mnt`
}

/** Minutes ahead, wrapping past midnight. */
function forwardDelta(nowMin: number, schedMin: number): number {
  return ((schedMin - nowMin) % MINUTES_PER_DAY + MINUTES_PER_DAY) % MINUTES_PER_DAY
}

/** `lines` resolves keys to names and colours. See buildLineDictionary. */
export function nextDepartures(
  timetable: CompactLineGroupedTimetable,
  count: number,
  lines: LineDictionary,
  nowMin: number = jakartaMinutesSinceMidnight()
): DepartureRow[] {
  const rows: DepartureRow[] = []

  for (const line of timetable) {
    for (const dir of line.timetable) {
      for (const dest of dir.destinations) {
        for (const [, minute] of dest.schedules) {
          const minutesUntil = forwardDelta(nowMin, minute)
          const resolved = lines.get(line.line)
          rows.push({
            lineName: resolved?.name ?? lineCodeOf(line.line),
            lineCode: lineCodeOf(line.line),
            color: resolved?.colorCode ?? '#94a3b8',
            boundFor: dest.boundFor,
            via: dest.via,
            platformCode: dir.platformCode,
            minutesUntil,
            time: absTime(minute),
            relative: relativeLabel(minutesUntil)
          })
        }
      }
    }
  }

  rows.sort((a, b) => a.minutesUntil - b.minutesUntil)
  return rows.slice(0, count)
}
