import { THROUGH_RUNNING } from '@commute/constants'
import type { TripContinuation } from '@commute/tsundere'
import type { TripPattern } from 'db/data/trips'

/** A longer gap is a different train. */
const MAX_HAND_OVER_S = 15 * 60

/**
 * Trains that change number and carry on: trip N ends here and N+1 leaves within MAX_HAND_OVER_S.
 * See THROUGH_RUNNING.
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
