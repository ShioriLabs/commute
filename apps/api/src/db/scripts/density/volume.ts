import { RIDERSHIP_BY_STATION_ID, type RidershipAnchor } from '../../data/ridership'
import { RELEASE_COUNTS_BY_STATION_ID, RELEASE_TRANSIT_BY_STATION_ID, type ReleaseCount, type ReleaseTransit } from '../../data/release-counts'
import { boardingsPerDay, type CAPACITY, type VolumeSource } from './model'
import { roleWeight, weekdayFactor } from './roles'

// Weekday boardings per station. Prefer an annual anchor, then a press-release count, then the
// station score scaled to KCI's total. Add release transfers last.

/** Share of a station's day that a release's morning count covers. */
export const ORIGIN_SHARE_BEFORE_CUTOFF = 0.65
export const DESTINATION_SHARE_BEFORE_CUTOFF = 0.85

/** An 08:00 count covers far less of an origin's day. */
export const ORIGIN_SHARE_BEFORE_08 = 0.38

/** KRL riders on a weekday, from KCI's Jan–May 2026 series. Gate entries only. */
export const KCI_WEEKDAY_RIDERS = 1_080_000

/** Ceiling for stations outside KCI's top ten, half of the tenth's taps (Jakarta Kota). */
export const UNRANKED_MAX_GATE_BOARDINGS = 42_538 / 2

export interface Volume { boardings: number, source: VolumeSource }

export interface VolumeStation {
  id: string
  operator: keyof typeof CAPACITY
  score: number
  rideMin?: number
  /** Served only by the airport line, which KCI's KRL total leaves out. */
  airportOnly: boolean
}

export function releaseBoardings(r: ReleaseCount): number {
  if (r.cutoffHour === 24) return r.count
  if (r.kind === 'alighting') return r.count / DESTINATION_SHARE_BEFORE_CUTOFF
  return r.count / (r.cutoffHour === 8 ? ORIGIN_SHARE_BEFORE_08 : ORIGIN_SHARE_BEFORE_CUTOFF)
}

export function resolveVolumes(
  stations: VolumeStation[],
  anchors: ReadonlyMap<string, RidershipAnchor> = RIDERSHIP_BY_STATION_ID,
  releases: ReadonlyMap<string, ReleaseCount> = RELEASE_COUNTS_BY_STATION_ID,
  transits: ReadonlyMap<string, ReleaseTransit> = RELEASE_TRANSIT_BY_STATION_ID
): Map<string, Volume> {
  const out = new Map<string, Volume>()
  const scaled: VolumeStation[] = []
  let fixedGate = 0
  for (const s of stations) {
    const anchor = anchors.get(s.id)
    const release = releases.get(s.id)
    const inKrlTotal = s.operator === 'KCI' && !s.airportOnly
    const toWeekday = weekdayFactor(roleWeight(s.id, 'SUN', s.rideMin))
    if (anchor) {
      const gateFactor = anchor.weekdayOnly ? 1 : toWeekday
      // MRT Jakarta doesn't say whether its counts are in or in and out.
      out.set(s.id, { boardings: boardingsPerDay(anchor, s.score, gateFactor), source: s.operator === 'MRTJ' ? 'anchoredMetricUnstated' : 'anchored' })
      if (inKrlTotal) fixedGate += (anchor.gatePerDay ?? 0) / 2 * gateFactor
    } else if (release) {
      const boardings = releaseBoardings(release) * (release.cutoffHour === 24 && !release.weekdayOnly ? toWeekday : 1)
      out.set(s.id, { boardings, source: 'release' })
      if (inKrlTotal) fixedGate += boardings
    } else {
      out.set(s.id, { boardings: boardingsPerDay(undefined, s.score), source: 'scored' })
      if (inKrlTotal) scaled.push(s)
    }
  }

  // Share out what the anchors leave, by score, capped per station. Only scale up: below 1 means
  // the anchors are stale.
  let pool = scaled
  let residual = KCI_WEEKDAY_RIDERS - fixedGate
  for (;;) {
    const weights = pool.reduce((sum, s) => sum + out.get(s.id)!.boardings, 0)
    const factor = weights > 0 && residual > weights ? residual / weights : 1
    const over = pool.filter(s => out.get(s.id)!.boardings * factor > UNRANKED_MAX_GATE_BOARDINGS)
    if (!over.length) {
      for (const s of pool) out.get(s.id)!.boardings *= factor
      break
    }
    for (const s of over) {
      out.get(s.id)!.boardings = UNRANKED_MAX_GATE_BOARDINGS
      residual -= UNRANKED_MAX_GATE_BOARDINGS
    }
    pool = pool.filter(s => !over.includes(s))
  }

  for (const s of stations) {
    const transit = transits.get(s.id)
    // The anchor's own transfer figure already counts these.
    if (transit && anchors.get(s.id)?.transitPerDay === undefined) out.get(s.id)!.boardings += transit.transitPerDay
  }
  return out
}
