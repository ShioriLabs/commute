import { CarPosition } from '@commute/constants'
import type { OperatorCode } from '@commute/schemas'
import { boardingClock } from 'utils/journey-key'
import { serviceDayOf } from 'utils/service-day'
import type { BoardStep, Ride } from './steps'

// A `.ts`, so it can be tested. See docs/best-car-position.md.

const THIRDS = [[CarPosition.FRONT, 'depan'], [CarPosition.MIDDLE, 'tengah'], [CarPosition.BACK, 'belakang']] as const

/** "depan", "tengah atau belakang". */
export const carPositionWords = (mask: number): string =>
  THIRDS.filter(([bit]) => mask & bit).map(([, word]) => word).join(' atau ')

interface WomenOnlyRule {
  ends: number
  /** One car's share of its third. */
  share: number
  /** Not on weekends and holidays. `hours` is [from, to). */
  weekdays?: boolean
  hours?: [from: string, to: string][]
}

/** LRT Jakarta has none. See docs/best-car-position.md. */
const WOMEN_ONLY: Partial<Record<OperatorCode, WomenOnlyRule>> = {
  KCI: { ends: CarPosition.FRONT | CarPosition.BACK, share: 0.27 },
  MRTJ: { ends: CarPosition.FRONT | CarPosition.BACK, share: 0.5, weekdays: true, hours: [['07:00', '09:00'], ['17:00', '19:00']] },
  LRTJBDB: { ends: CarPosition.BACK, share: 0.5, weekdays: true }
}

function applies(rule: WomenOnlyRule, at: string): boolean {
  if (rule.weekdays && serviceDayOf(new Date(at)) !== 'WD') return false
  const clock = boardingClock(at)
  return !rule.hours || rule.hours.some(([from, to]) => clock >= from.replace(':', '') && clock < to.replace(':', ''))
}

export interface WomenOnlyCars { ends: number, share: number, where: 'ujung' | 'belakang' }

/** Women-only cars among those advised, while on board. Null when none or without a time. */
export function womenOnlyCars(ride: Pick<Ride, 'operator' | 'board' | 'alight'>): WomenOnlyCars | null {
  const rule = WOMEN_ONLY[ride.operator]
  const ends = (ride.board.carPosition ?? 0) & (rule?.ends ?? 0)
  if (!rule || !ends) return null
  const times = [ride.board.at, ride.alight.at].filter(at => at !== undefined)
  if ((rule.weekdays || rule.hours) && !times.some(at => applies(rule, at))) return null
  return { ends, share: rule.share, where: rule.ends === CarPosition.BACK ? 'belakang' : 'ujung' }
}

export type CarPositionReason = { type: 'EXIT', ref: string } | { type: 'CHANGE' } | null

/** What the position is good for. */
export function carPositionReason(target: BoardStep['carPositionFor']): CarPositionReason {
  if (!target) return null
  if (target.startsWith('transfer:')) return { type: 'CHANGE' }
  return { type: 'EXIT', ref: target.slice(target.indexOf(':') + 1) }
}
