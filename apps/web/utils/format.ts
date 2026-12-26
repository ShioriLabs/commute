/** Fares, distances and times, formatted the same everywhere. */

/** Never with decimals. */
const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 })

export function formatRupiah(amount: number): string {
  // id-ID puts a space after "Rp", which we don't want.
  return rupiah
    .formatToParts(amount)
    .filter(part => part.type !== 'literal' || part.value.trim() !== '')
    .map(part => part.value)
    .join('')
}

/** "Rp3.000", or "Gratis" for the Kalayang. */
export const formatFare = (fare: number): string => fare === 0 ? 'Gratis' : formatRupiah(fare)

/** With one decimal. */
export function formatKm(distanceM: number): string {
  return `${(distanceM / 1000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} km`
}

/** Minutes since midnight as 07.14. Never use toLocaleTimeString; it is slow, and boards call this often. */
export function formatHourMinute(minute: number): string {
  const m = ((minute % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}.${String(m % 60).padStart(2, '0')}`
}

/** Shared, since making one is slow. */
const jakartaClock = new Intl.DateTimeFormat('id-ID', { timeStyle: 'short', timeZone: 'Asia/Jakarta' })

/** As 07.14, always in Jakarta time. */
export function formatClock(isoInstant: string): string {
  const at = new Date(isoInstant)
  // format() throws on a bad date.
  return Number.isNaN(at.getTime()) ? '' : jakartaClock.format(at)
}

/** From two published times. Only for a fully timed journey. Minutes up to two hours, then hours. */
export function formatDuration(fromIso: string, toIso: string): string {
  const minutes = Math.round((Date.parse(toIso) - Date.parse(fromIso)) / 60000)
  if (!Number.isFinite(minutes) || minutes < 0) return ''
  return minutesLabel(minutes)
}

/** For TJ, from the API's estimate. Always with ±, never as a clock time. */
export function formatEstimate(seconds: number): string {
  return `±${minutesLabel(Math.max(1, Math.round(seconds / 60)))}`
}

/** See formatDuration. */
const MINUTES_ONLY_MAX = 120

function minutesLabel(minutes: number): string {
  if (minutes <= MINUTES_ONLY_MAX) return `${minutes} mnt`
  return `${Math.floor(minutes / 60)} j ${minutes % 60} mnt`
}
