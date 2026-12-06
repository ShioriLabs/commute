import { THROUGH_RUNNING } from '@commute/constants'
import type { TripContinuation } from '@commute/tsundere'
import type { TripPattern } from 'db/data/trips'

// A hand-over longer than this is a different working, not the same train running on.
const MAX_HAND_OVER_S = 15 * 60

/*
 * Trains that change number mid-run and carry on (THROUGH_RUNNING): trip N
 * ends its pattern at the station, N+1 starts one there, on an overlapping day,
 * leaving 0-15 min after N arrives.
 */
export function buildContinuations(patterns: readonly TripPattern[]): TripContinuation[] {
  const continuations: TripContinuation[] = []
  for (const [line, config] of Object.entries(THROUGH_RUNNING)) {
    const [operator, lineCode] = line.split(':')
    const stationId = `${operator}-${config.station}`
    const onLine = patterns.filter(p => p.line === lineCode)

    const starting = new Map<string, { d: number, departS: number }>()
    for (const pattern of onLine) {
      if (pattern.stations[0] !== stationId) continue
      for (const trip of pattern.trips) starting.set(trip.t, { d: trip.d, departS: trip.s[0]! })
    }

    for (const pattern of onLine) {
      if (pattern.stations.at(-1) !== stationId) continue
      for (const trip of pattern.trips) {
        if (!/^\d+$/.test(trip.t) || !config.prefixes.some(prefix => trip.t.startsWith(prefix))) continue
        const next = String(Number(trip.t) + 1)
        const onward = starting.get(next)
        if (!onward || (onward.d & trip.d) === 0) continue
        const arriveS = trip.a?.at(-1) ?? trip.s.at(-1)!
        const gapS = onward.departS - arriveS
        if (gapS < 0 || gapS > MAX_HAND_OVER_S) continue
        continuations.push({ fromTripId: trip.t, stationId, toTripId: next })
      }
    }
  }
  return continuations
}
