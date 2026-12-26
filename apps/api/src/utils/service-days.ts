import { CUTI_BERSAMA_WEEKEND_OPERATORS } from '@commute/constants'
import { SERVICE_HOURS } from 'db/data/service-hours'
import { DAY_MASK, DAY_MASK_CUTI_BERSAMA } from 'db/schemas/schedules'
import { memoize } from 'utils/memo'

/** Day buckets, high bit first, as LINE_DAY_MASK packs them. */
export const DAY_ORDER = ['WD', 'SAT', 'SUN'] as const
export type ServiceDayName = (typeof DAY_ORDER)[number]

/** The day a `?day=` names, or null. */
export function parseDay(raw: string | undefined): ServiceDayName | null {
  const upper = raw?.toUpperCase()
  return DAY_ORDER.find(day => day === upper) ?? null
}

/** Add the cuti bersama bit when the operator runs the trip then. */
export function withCutiBersama(dayMask: number, operator: string): number {
  const runsAs = CUTI_BERSAMA_WEEKEND_OPERATORS.has(operator) ? DAY_MASK.SUN : DAY_MASK.WD
  return (dayMask & runsAs) === 0 ? dayMask : dayMask | DAY_MASK_CUTI_BERSAMA
}

/** Lines that don't run at all on a day, such as 13E on weekdays and L13E on weekends. */
const linesOff = new Map<ServiceDayName, ReadonlySet<string>>()
export function linesOffOn(day: ServiceDayName): ReadonlySet<string> {
  return memoize(linesOff, day, () => new Set(
    Object.entries(SERVICE_HOURS).filter(([, byDay]) => !byDay[day] && !byDay.ALL).map(([line]) => line)
  ))
}

/** Whether a line runs on a day. Unknown lines count as running. */
export function runsOn(day: ServiceDayName): (lineCode: string) => boolean {
  const off = linesOffOn(day)
  return lineCode => !off.has(lineCode)
}
