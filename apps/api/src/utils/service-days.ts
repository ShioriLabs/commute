/*
 * The three day buckets, high bit first, matching how LINE_DAY_MASK is packed
 * in the generated headways file: WD (Mon-Fri), SAT, SUN.
 */
export const DAY_ORDER = ['WD', 'SAT', 'SUN'] as const
export type ServiceDayName = (typeof DAY_ORDER)[number]

/** The day named by a raw `?day=` value, or null when it names none. */
export function parseDay(raw: string | undefined): ServiceDayName | null {
  const upper = raw?.toUpperCase()
  return DAY_ORDER.find(day => day === upper) ?? null
}
