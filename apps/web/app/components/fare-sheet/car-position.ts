import { CarPosition } from '@commute/constants'
import type { BoardStep, Ride } from './steps'

// Kept in a `.ts` so it is testable. See docs/best-car-position.md.

const THIRDS = [[CarPosition.FRONT, 'depan'], [CarPosition.MIDDLE, 'tengah'], [CarPosition.BACK, 'belakang']] as const

/** "depan", "tengah atau belakang". */
export const carPositionWords = (mask: number): string =>
  THIRDS.filter(([bit]) => mask & bit).map(([, word]) => word).join(' atau ')

/** The women-only cars are KRL's two end ones, so only its front and back need the warning. */
export const nearWomenOnlyCar = (ride: Pick<Ride, 'operator' | 'board'>): boolean =>
  ride.operator === 'KCI' && ((ride.board.carPosition ?? 0) & (CarPosition.FRONT | CarPosition.BACK)) !== 0

export type CarPositionReason = { type: 'EXIT', ref: string } | { type: 'CHANGE' } | null

/** What the position is good for, from `carPositionFor`. */
export function carPositionReason(target: BoardStep['carPositionFor']): CarPositionReason {
  if (!target) return null
  if (target.startsWith('transfer:')) return { type: 'CHANGE' }
  return { type: 'EXIT', ref: target.slice(target.indexOf(':') + 1) }
}
