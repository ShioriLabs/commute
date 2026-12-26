/** Minutes since midnight, as today. See departureSortKey for after midnight. */
export function parseMinute(minute: number): Date {
  const date = new Date(new Date().toDateString())
  date.setMinutes(minute)
  return date
}

/** Late at night, move times after midnight to tomorrow, so they sort last. */
export function departureSortKey(parsed: Date, now: Date): number {
  const key = parsed.getTime()
  if (now.getHours() >= 21 && parsed.getHours() < 4) {
    return key + 24 * 60 * 60 * 1000
  }
  return key
}

export function isImmediateDeparture(now: Date, scheduledDeparture: Date) {
  const diff = scheduledDeparture.getTime() - now.getTime()
  return diff >= -60000 && diff <= 60000
}

/** In minutes, both ways, since a row can hold a time from hours ago. */
export const IMMINENT_DEPARTURE_WINDOW_MINUTES = 3

export function isImminentDeparture(now: Date, departure: Date): boolean {
  const minutes = Math.round((departure.getTime() - now.getTime()) / 60000)
  return minutes >= -1 && minutes <= IMMINENT_DEPARTURE_WINDOW_MINUTES
}

/** 30, so neighbouring rows use the same units. */
export const RELATIVE_DEPARTURE_WINDOW_MINUTES = 30

/** 'Sekarang', '<n> mnt', or null for a clock time. -1 keeps a train that just left. */
export function getRelativeDepartureLabel(now: Date, departure: Date): string | null {
  const minutes = Math.round((departure.getTime() - now.getTime()) / 60000)
  if (minutes < -1 || minutes >= RELATIVE_DEPARTURE_WINDOW_MINUTES) return null
  return minutes <= 1 ? 'Sekarang' : `${minutes} mnt`
}
