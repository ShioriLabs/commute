/**
 * The timetable: input shapes and lookup index. The search never reads it; it stays headway-based.
 * See docs/go-mode.md.
 */

import { DAY_S } from './service-hours'

/**
 * One vehicle's run. `departuresS` is index-aligned with `stationIds`. Times may exceed `DAY_S`
 * past midnight, so they always increase.
 */
export interface Trip {
  /** Opaque id, for tracing back to the feed. */
  id: string
  /** Days it runs, as a bitmask the caller defines. */
  dayMask: number
  /** Where the vehicle is signed for. Opaque; the engine never reads it. */
  headsign?: string
  departuresS: number[]
  /** Arrival per stop. Absent means unknown (KCI), never "same as the departure". */
  arrivalsS?: number[]
}

/** A stop sequence several trips share (RAPTOR's "route"). One line can have several. */
export interface TripPattern {
  lineCode: string
  stationIds: string[]
  trips: Trip[]
}

/**
 * A vehicle that changes trip number at `stationId` and carries on with its riders (KCI Full Racket
 * at Kampung Bandan).
 */
export interface TripContinuation {
  fromTripId: string
  stationId: string
  toTripId: string
}

/** A trip joined across a continuation, per leg. See departures.ts. */
export interface ThroughTrip extends Trip {
  continuesAs: { stationId: string, tripId: string }
}

/**
 * A pattern's trips, sorted by first departure. Assumes trips never overtake; otherwise the binary
 * search needs an index per stop.
 */
export interface IndexedPattern extends TripPattern {
  /** Each station's position in `stationIds`. */
  readonly stopIndex: ReadonlyMap<string, number>
}

/** Patterns by stop and by line. Built once at load; keep it private to the package. */
export interface TripIndex {
  readonly patterns: readonly IndexedPattern[]
  /** Patterns that call at a stop. */
  readonly byStop: ReadonlyMap<string, readonly IndexedPattern[]>
  /** Patterns a line runs. */
  readonly byLine: ReadonlyMap<string, readonly IndexedPattern[]>
  readonly tripCount: number
  /** Continuations by the trip that hands over. */
  readonly continuations: ReadonlyMap<string, { stationId: string, toTripId: string }>
  /** Stations where a trip hands over, to skip the join elsewhere. */
  readonly continuationStations: ReadonlySet<string>
  /** Where each receiving trip runs, by id. */
  readonly continuationTargets: ReadonlyMap<string, readonly { pattern: IndexedPattern, trip: Trip }[]>
}

/** Build the index. Drop bad patterns, never throw, or one bad row stops the API from starting. */
export function buildTripIndex(patterns: readonly TripPattern[], continuationList: readonly TripContinuation[] = []): TripIndex {
  const indexed: IndexedPattern[] = []
  let tripCount = 0

  for (const pattern of patterns) {
    if (pattern.stationIds.length < 2) continue

    /** Drop trips whose times don't match the stops. */
    const trips = pattern.trips.filter(trip =>
      trip.departuresS.length === pattern.stationIds.length
      && (trip.arrivalsS === undefined || trip.arrivalsS.length === pattern.stationIds.length))
    if (trips.length === 0) continue

    // First occurrence wins. No pattern here visits a stop twice.
    const stopIndex = new Map<string, number>()
    pattern.stationIds.forEach((id, i) => {
      if (!stopIndex.has(id)) stopIndex.set(id, i)
    })

    indexed.push({
      lineCode: pattern.lineCode,
      stationIds: pattern.stationIds,
      trips: [...trips].sort((a, b) => a.departuresS[0]! - b.departuresS[0]!),
      stopIndex
    })
    tripCount += trips.length
  }

  const byStop = new Map<string, IndexedPattern[]>()
  const byLine = new Map<string, IndexedPattern[]>()
  for (const pattern of indexed) {
    for (const stationId of pattern.stopIndex.keys()) {
      const bucket = byStop.get(stationId)
      if (bucket) bucket.push(pattern)
      else byStop.set(stationId, [pattern])
    }
    const line = byLine.get(pattern.lineCode)
    if (line) line.push(pattern)
    else byLine.set(pattern.lineCode, [pattern])
  }

  const continuations = new Map(continuationList.map(c => [c.fromTripId, { stationId: c.stationId, toTripId: c.toTripId }]))
  const wanted = new Set(continuationList.map(c => c.toTripId))
  const continuationTargets = new Map<string, { pattern: IndexedPattern, trip: Trip }[]>()
  if (wanted.size > 0) {
    for (const pattern of indexed) {
      for (const trip of pattern.trips) {
        if (!wanted.has(trip.id)) continue
        const bucket = continuationTargets.get(trip.id)
        if (bucket) bucket.push({ pattern, trip })
        else continuationTargets.set(trip.id, [{ pattern, trip }])
      }
    }
  }

  return {
    patterns: indexed,
    byStop,
    byLine,
    tripCount,
    continuations,
    continuationStations: new Set(continuationList.map(c => c.stationId)),
    continuationTargets
  }
}

/** The first trip a rider at `stopIndex` can board from `afterS`, or null. Any day in `dayMask` counts. */
export function nextTrip(
  pattern: IndexedPattern,
  stopIndex: number,
  afterS: number,
  dayMask: number
): Trip | null {
  for (const trip of tripsFrom(pattern, stopIndex, afterS, dayMask)) return trip
  return null
}

/** Every trip a rider at `stopIndex` can board from `afterS`, soonest first. Lazy. */
export function * tripsFrom(
  pattern: IndexedPattern,
  stopIndex: number,
  afterS: number,
  dayMask: number
): Generator<Trip> {
  const { trips } = pattern

  // Start from the first stop's times, which are sorted, then check the actual stop below.
  let low = 0
  let high = trips.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (trips[mid]!.departuresS[0]! < afterS - DAY_S) low = mid + 1
    else high = mid
  }

  for (let i = low; i < trips.length; i++) {
    const trip = trips[i]!
    if ((trip.dayMask & dayMask) === 0) continue
    if (trip.departuresS[stopIndex]! >= afterS) yield trip
  }
}
