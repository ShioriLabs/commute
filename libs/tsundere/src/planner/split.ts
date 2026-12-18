/*
 * Changing trains part-way along one line.
 *
 * resolveDepartures times a ride with one train covering all of it. This cuts
 * the ride at each stop and times both halves with it, which charges the change
 * like any other back-to-back ride. It also times rides no single train covers
 * (line C the long way round its loop). Per request, never cached.
 * See docs/same-line-changes.md.
 */

import type { RouteLeg } from '../router'
import { journeyArrivalS, platformOf, resolveDepartures, type LegTiming, type ResolveDeparturesOptions } from './departures'
import type { TripIndex } from './trips'

type RideLeg = Extract<RouteLeg, { type: 'RIDE' }>

// Least slack worth crossing platforms for a train that starts here (a seat).
export const ORIGIN_SEAT_MIN_SLACK_S = 6 * 60

// Shorter rides are never worth getting off.
const MIN_SPLIT_STOPS = 4

export type ChangeHint = 'ORIGIN_SEAT' | 'SAME_PLATFORM'

export interface RideSplit {
  /** Index into the ride leg's `stationIds` where the rider changes train. */
  changeIndex: number
  /** When the whole journey arrives with this change, seconds since local midnight. */
  arrivalS: number
  /** Why this stop was picked among equally fast ones, when there is a reason worth telling. */
  hint?: ChangeHint
}

/** The ride at `legIndex` cut in two at `changeIndex`; every other leg untouched. */
export function splitLegsAt(legs: readonly RouteLeg[], legIndex: number, changeIndex: number): RouteLeg[] {
  const leg = legs[legIndex] as RideLeg
  const ids = leg.stationIds
  const share = (n: number) => Math.round(leg.distanceM * n / (ids.length - 1))
  const first: RideLeg = {
    ...leg,
    toStationId: ids[changeIndex]!,
    stationIds: ids.slice(0, changeIndex + 1),
    distanceM: share(changeIndex)
  }
  const second: RideLeg = {
    ...leg,
    fromStationId: ids[changeIndex]!,
    stationIds: ids.slice(changeIndex),
    distanceM: leg.distanceM - first.distanceM
  }
  return [...legs.slice(0, legIndex), first, second, ...legs.slice(legIndex + 1)]
}

/** Whether `tripId` starts its run at `stationId`, i.e. boards there empty. */
function startsAt(trips: TripIndex, tripId: string, stationId: string): boolean {
  return (trips.byStop.get(stationId) ?? []).some(pattern =>
    pattern.stationIds[0] === stationId && pattern.trips.some(trip => trip.id === tripId))
}

/** Where `tripId` goes after `stationId`, or undefined at its last stop. */
function nextStopOf(trips: TripIndex, tripId: string, stationId: string): string | undefined {
  for (const pattern of trips.byStop.get(stationId) ?? []) {
    if (pattern.trips.some(trip => trip.id === tripId)) return pattern.stationIds[pattern.stopIndex.get(stationId)! + 1]
  }
  return undefined
}

/**
 * The stop to change at along ride `legIndex` for the earliest arrival, or null.
 * Ties (same minute) prefer a train starting there with seat slack, then a
 * same-platform change (`options.platforms`), then the latest stop. Gated lines are never split.
 */
export function bestRideSplit(
  legs: readonly RouteLeg[],
  legIndex: number,
  trips: TripIndex,
  options: ResolveDeparturesOptions
): RideSplit | null {
  const leg = legs[legIndex]
  if (!leg || leg.type !== 'RIDE') return null
  if (options.gatedLines?.has(leg.lineCode)) return null
  if (leg.stationIds.length < MIN_SPLIT_STOPS) return null

  const timing: ResolveDeparturesOptions = {
    ...options,
    upcomingPerLeg: undefined,
    earlierWithinS: undefined,
    estimateUntimed: undefined
  }

  interface Candidate { changeIndex: number, arrivalS: number, first: LegTiming, second: LegTiming }
  const candidates: Candidate[] = []
  for (let k = 1; k < leg.stationIds.length - 1; k++) {
    const split = splitLegsAt(legs, legIndex, k)
    const timings = resolveDepartures(split, trips, timing)
    const arrivalS = journeyArrivalS(split, timings)
    const first = timings[legIndex]
    const second = timings[legIndex + 1]
    if (arrivalS === null || !first || !second) continue
    if (first.tripId === second.tripId) continue
    // One train under two numbers (a continuation) is not a change.
    if (trips.continuations.get(first.tripId)?.toTripId === second.tripId) continue
    candidates.push({ changeIndex: k, arrivalS, first, second })
  }
  if (candidates.length === 0) return null

  const minute = (s: number) => Math.floor(s / 60)
  const bestMinute = Math.min(...candidates.map(c => minute(c.arrivalS)))
  const fastest = candidates.filter(c => minute(c.arrivalS) === bestMinute)

  const stopOf = (c: Candidate) => leg.stationIds[c.changeIndex]!
  const originSeat = fastest
    .filter(c => c.second.departureS - c.first.arrivalS >= ORIGIN_SEAT_MIN_SLACK_S
      && startsAt(trips, c.second.tripId, stopOf(c)))
    .at(-1)
  if (originSeat) return { changeIndex: originSeat.changeIndex, arrivalS: originSeat.arrivalS, hint: 'ORIGIN_SEAT' }

  // Both trains on the same platform per the platform table (Cakung westbound: 3/4).
  const samePlatform = fastest
    .filter((c) => {
      const off = platformOf(options.platforms, stopOf(c), c.first.lineCode,
        nextStopOf(trips, c.first.tripId, stopOf(c)), leg.stationIds[c.changeIndex - 1])
      return off !== undefined && off === platformOf(options.platforms, stopOf(c), c.second.lineCode, leg.stationIds[c.changeIndex + 1])
    })
    .at(-1)
  if (samePlatform) return { changeIndex: samePlatform.changeIndex, arrivalS: samePlatform.arrivalS, hint: 'SAME_PLATFORM' }

  const latest = fastest.at(-1)!
  return { changeIndex: latest.changeIndex, arrivalS: latest.arrivalS }
}
