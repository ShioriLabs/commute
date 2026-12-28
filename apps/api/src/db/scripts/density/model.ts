import { RIDER_CURVES } from '../../data/rider-curves'
import type { RidershipAnchor } from '../../data/ridership'
import { type Curve, reweightMorning, shiftAm, withAmShare } from './curves'
import { amShareFor, amShiftHours, type DayBucket, dayLevel, roleWeight } from './roles'

/** 0 Lengang, 1 Ramai, 2 Padat, 3 Sangat Padat. */
export type Level = 0 | 1 | 2 | 3

/** Range the level could be in. Null means no estimate, never Lengang. */
export type LevelRange = { min: Level, max: Level } | null

/** Passengers per train, by operator. Keep in step with generateStationScoresSQL.ts. */
export const CAPACITY = { KCI: 2000, MRTJ: 1200, LRTJ: 270, LRTJBDB: 740 } as const

/** Lines with unusual stock. 'A' runs 6-car airport trains. */
export const LINE_CAPACITY: Record<string, number> = { A: 300 }

/**
 * Boardings per departing train at each level. Tuned against density.calibration.test.ts. See
 * docs/station-density.md.
 */
export const LEVEL_THRESHOLDS = [60, 120, 340] as const

/** How far the real load may sit from the modelled one, by how well the volume is known. */
export const UNCERTAINTY_BAND = {
  anchored: { lo: 0.75, hi: 1.33 },
  anchoredMetricUnstated: { lo: 0.75, hi: 2.66 },
  release: { lo: 0.65, hi: 1.5 },
  scored: { lo: 0.5, hi: 2 }
} as const

/** Where a daily volume came from. Picks its UNCERTAINTY_BAND. */
export type VolumeSource = keyof typeof UNCERTAINTY_BAND

/** Share of the station's peak departures an hour needs to get a level. */
const MIN_SERVICE_FRACTION = 0.25

/** ...and at least this many trains. */
const MIN_DEPARTURES = 2

/** Must match generateStationScoresSQL.ts. */
const DEMAND_FLOOR = 500
const DEMAND_CEIL = 250_000

/** KCI's share of weekday boardings before 10:00, from its 2026 releases. */
const KCI_SHARE_BEFORE_10 = 0.35

/** `gateFactor` turns a seven-day average into a weekday. Transfers barely drop at weekends, so leave them. */
export function boardingsPerDay(anchor: RidershipAnchor | undefined, score: number, gateFactor = 1): number {
  if (anchor) return (anchor.gatePerDay ?? 0) / 2 * gateFactor + (anchor.transitPerDay ?? 0)
  const lo = Math.log(1 + DEMAND_FLOOR), hi = Math.log(1 + DEMAND_CEIL)
  return (Math.exp(lo + (score / 100) * (hi - lo)) - 1) / 2
}

export function levelOf(load: number): Level {
  let level = 0
  for (const cut of LEVEL_THRESHOLDS) {
    if (load >= cut) level++
  }
  return level as Level
}

export interface StationInput {
  stationId: string
  operator: keyof typeof CAPACITY
  /** On a normal weekday, transfers included. */
  boardings: number
  source: VolumeSource
  rideMin?: number
  /** Per hour, in trains of the usual stock. See LINE_CAPACITY. */
  departures: Record<DayBucket, number[]>
}

function baseCurve(operator: StationInput['operator']): Curve {
  // LRT Jabodebek has no curve of its own; borrow KCI's.
  if (operator === 'KCI' || operator === 'LRTJBDB') return reweightMorning([...RIDER_CURVES.KCI], 10, KCI_SHARE_BEFORE_10)
  return [...RIDER_CURVES[operator]]
}

export function stationCurve(input: StationInput, day: DayBucket): Curve {
  const b = roleWeight(input.stationId, day, input.rideMin)
  const shifted = day === 'WD' ? shiftAm(baseCurve(input.operator), amShiftHours(input.rideMin)) : baseCurve(input.operator)
  return withAmShare(shifted, amShareFor(b, day))
}

export function hourlyLevels(input: StationInput, day: DayBucket): LevelRange[] {
  const deps = input.departures[day]
  const peak = Math.max(...deps)
  if (peak === 0) return new Array(24).fill(null)
  const b = roleWeight(input.stationId, day, input.rideMin)
  const riders = input.boardings * dayLevel(b, day)
  const band = UNCERTAINTY_BAND[input.source]
  return stationCurve(input, day).map((share, h): LevelRange => {
    const n = deps[h] ?? 0
    if (n < peak * MIN_SERVICE_FRACTION || n < MIN_DEPARTURES) return null
    const load = riders * share / n
    return { min: levelOf(load * band.lo), max: levelOf(load * band.hi) }
  })
}
