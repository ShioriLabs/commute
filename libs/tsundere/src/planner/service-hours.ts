/** When a line runs, in seconds since local midnight. The caller converts from WIB. */

/** `[startS, endS]`. `endS < startS` means it crosses midnight, as most rail lines do. */
export type ServiceWindow = readonly [startS: number, endS: number]

export const DAY_S = 86400

/** Whether `t` is inside the window, both ends included. Handles windows across midnight. */
export function inWindow(t: number, [startS, endS]: ServiceWindow): boolean {
  return startS <= endS
    ? t >= startS && t <= endS
    : t >= startS || t <= endS
}

/**
 * The window implied by departure times, or null for a line that never stops. Takes the longest gap
 * as the night. Never use MIN/MAX or percentiles; both fail when service crosses midnight.
 * `minGapS` keeps the AMARI night corridors open.
 */
export function windowFromDepartures(
  departures: readonly number[],
  minGapS = 90 * 60
): ServiceWindow | null {
  const times = [...new Set(departures)].sort((a, b) => a - b)
  if (times.length < 2) return null

  let largest = -1
  let lastBeforeGap = -1
  for (let i = 0; i < times.length; i++) {
    // Wraps from the last departure to the first.
    const gap = (times[(i + 1) % times.length]! - times[i]! + DAY_S) % DAY_S
    if (gap > largest) {
      largest = gap
      lastBeforeGap = i
    }
  }
  if (largest < minGapS) return null

  // The gap starts at the day's last departure. Never swap these, or you return the closed hours.
  return [times[(lastBeforeGap + 1) % times.length]!, times[lastBeforeGap]!]
}
