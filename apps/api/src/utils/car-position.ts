import type { CarPositionMask, CarPositionWindow } from '@commute/constants'
import { secondsSinceLocalMidnight, serviceDay } from 'utils/fare'

const SERVICE_DAY_START_S = 3 * 3600
const DAY_S = 24 * 3600

/** Seconds since 03:00, so the service day reads as one unbroken range. */
const onServiceClock = (s: number): number => (s - SERVICE_DAY_START_S + DAY_S) % DAY_S

const parseHHmm = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number]
  return (h * 3600 + m * 60) % DAY_S
}

/** The mask for an arrival, or 0 when no window covers it. */
export function carPositionAt(windows: readonly CarPositionWindow[], at: Date): CarPositionMask {
  const s = onServiceClock(secondsSinceLocalMidnight(at))
  // 02:30 belongs to the previous day's service.
  const day = serviceDay(new Date(at.getTime() - SERVICE_DAY_START_S * 1000))
  for (const w of windows) {
    if (w.days && !w.days.includes(day)) continue
    const from = onServiceClock(parseHHmm(w.from))
    const to = onServiceClock(parseHHmm(w.to)) || DAY_S
    if (s >= from && s < to) return w.mask
  }
  return 0
}

/** Whether a mask is worth sending: 0 is unknown, 7 is "any car". */
export const isUsefulMask = (mask: CarPositionMask): boolean => mask > 0 && mask < 7
