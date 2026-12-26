/** Jakarta time, whatever the viewer's timezone. */

const JAKARTA_TZ = 'Asia/Jakarta'

/** The current time in Jakarta. */
export function nowInJakarta(): { hour: number, minute: number, second: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA_TZ,
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(new Date())

  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? '0')
  // Some engines say "24" for midnight.
  const hour = get('hour') % 24
  return { hour, minute: get('minute'), second: get('second') }
}

/** Minutes since midnight in Jakarta. */
export function jakartaMinutesSinceMidnight(): number {
  const { hour, minute } = nowInJakarta()
  return hour * 60 + minute
}
