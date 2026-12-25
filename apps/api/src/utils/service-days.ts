import { CUTI_BERSAMA_WEEKEND_OPERATORS } from '@commute/constants'
import { DAY_MASK, DAY_MASK_CUTI_BERSAMA } from 'db/schemas/schedules'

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

/** A trip's day mask with the cuti bersama bit added when its operator runs it then. */
export function withCutiBersama(dayMask: number, operator: string): number {
  const runsAs = CUTI_BERSAMA_WEEKEND_OPERATORS.has(operator) ? DAY_MASK.SUN : DAY_MASK.WD
  return (dayMask & runsAs) === 0 ? dayMask : dayMask | DAY_MASK_CUTI_BERSAMA
}
