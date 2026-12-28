/** Station role as one number: 0 is residential, 1 is business. See docs/station-density.md. */
export type DayBucket = 'WD' | 'SAT' | 'SUN'

/** Distance decay: b = B0 · e^(−t/TAU), t in minutes to the core. */
const B0 = 0.85
const TAU_MIN = 25
/** No path to the core: treat as mildly residential. */
const UNKNOWN_B = 0.3

export function businessWeight(rideMin: number | undefined): number {
  if (rideMin === undefined) return UNKNOWN_B
  return B0 * Math.exp(-rideMin / TAU_MIN)
}

/** Stations the decay can't explain. WE covers SAT and SUN. */
export const ROLE_OVERRIDES: Record<string, { WD?: number, WE?: number }> = {
  // Weekday origin, weekend leisure destination.
  'KCI-BOO': { WE: 0.6 },
  // An office arrival station with an evening as big as its morning.
  'KCI-TEB': { WD: 0.5, WE: 0.5 },
  // Interchange: transfers in both peaks.
  'KCI-MRI': { WD: 0.5, WE: 0.5 },
  // Interchange: feeds the MRT both ways.
  'MRTJ-DKA': { WD: 0.5, WE: 0.5 },
  // Interchange: Tangerang-line riders change here in both peaks.
  'KCI-DU': { WD: 0.5, WE: 0.5 },
  // Shopping district, busy at weekends too.
  'KCI-THB': { WD: 0.6, WE: 0.6 },
  // Terminus and Kota Tua leisure, busiest at weekend evenings.
  'KCI-JAKK': { WD: 0.5, WE: 0.65 }
}

export function roleWeight(stationId: string, day: DayBucket, rideMin: number | undefined): number {
  const o = ROLE_OVERRIDES[stationId]
  const override = day === 'WD' ? o?.WD : o?.WE
  return override ?? businessWeight(rideMin)
}

/** Share of boardings before 13:00. Business stations board later, and weekends run late. */
export function amShareFor(b: number, day: DayBucket): number {
  return day === 'WD' ? 0.6 - 0.45 * b : 0.35 - 0.1 * b
}

/** Day volume relative to a weekday. Holidays arrive as SUN. */
export function dayLevel(b: number, day: DayBucket): number {
  return day === 'WD' ? 1 : 0.8 - 0.4 * b
}

/** Weekday volume relative to a seven-day average. Published counts are mostly the latter. */
export function weekdayFactor(b: number): number {
  return 7 / (5 * dayLevel(b, 'WD') + dayLevel(b, 'SAT') + dayLevel(b, 'SUN'))
}

/** How much earlier than average a station's morning runs. Assume 30 min is the average ride to the core. */
export function amShiftHours(rideMin: number | undefined): number {
  if (rideMin === undefined) return 0
  return Math.min(1, Math.max(-0.5, (rideMin - 30) / 60))
}
