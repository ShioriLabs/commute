/*
 * Trips: when each vehicle runs, as opposed to how often one comes.
 *
 * Timetable layer: when each vehicle runs (distinct from `headwaysS` for
 * approximate waits and `serviceHours` for operating windows).
 *
 * Unused by the search path: `plan` stays headway-based until this layer is
 * proven against the real network (see docs/go-mode.md). This module defines
 * the input shapes and lookup index for loading, testing, and measurement.
 *
 * Same boundary as the rest of the package: times are seconds since local
 * midnight, ids are opaque strings, and nothing here knows what a timezone, an
 * operator or a day of the week is. apps/api resolves those and passes numbers.
 */

import { DAY_S } from './service-hours'

/**
 * One vehicle's run over a pattern's stops.
 *
 * `departuresS[i]` is the departure from `TripPattern.stationIds[i]`, so the two
 * arrays are index-aligned and must be the same length.
 *
 * Times MAY EXCEED `DAY_S`. A trip leaving at 23:48 and arriving at 00:23 is
 * stored as 85680 then 87780, never as 85680 then 1380, so that the sequence
 * stays monotonic and "is this departure after that one" is a plain numeric
 * comparison. Take a modulus only when displaying a clock time.
 */
export interface Trip {
  /** Opaque identifier, for tracing back to the feed. Never parsed here. */
  id: string
  /**
   * Days this trip runs, as a bitmask the caller defines.
   *
   * The engine never interprets the bits; it only tests them against the query
   * mask. apps/api owns the day-to-bit mapping, matching `ServiceWindow` and
   * timezones.
   */
  dayMask: number
  /**
   * Where this vehicle is signed for, opaque here.
   *
   * A line code identifies a route, not a service: one line can run trains to
   * two different places from the same platform, and a rider choosing between
   * departures is choosing between those. The engine never reads it; callers
   * use it to tell one boarding from another.
   */
  headsign?: string
  departuresS: number[]
  /**
   * Arrival per stop, or absent where the feed records no real one.
   *
   * Absent means UNKNOWN, never "same as the departure". KCI stores the
   * terminus arrival on every row of a trip, so it is dropped instead of
   * misread as a per-stop time; callers computing dwell must check presence
   * instead of assuming zero.
   */
  arrivalsS?: number[]
}

/**
 * A stop sequence shared by several trips (RAPTOR's "route").
 *
 * Not the same thing as a line. Line M runs six of these once short-turns are
 * counted, and grouping trips under the sequence they actually serve is what
 * lets a scan look at a handful of patterns instead of every trip.
 */
export interface TripPattern {
  lineCode: string
  stationIds: string[]
  trips: Trip[]
}

/*
 * A pattern's trips, kept sorted by departure from the pattern's first stop.
 *
 * Sorted once at load instead of per query so next-trip lookup is a binary
 * search over the line's trips.
 *
 * Trips on one pattern do not overtake each other in practice, so ordering by
 * the first stop orders them at every stop. That assumption is worth naming
 * because it is what makes the binary search valid at stops other than the
 * first; a feed with overtaking would need a per-stop index instead.
 */
/**
 * A vehicle that changes trip number mid-run and carries on: trip `fromTripId`
 * reaches `stationId` and leaves it again as `toTripId`, with the same riders
 * on board (KCI Full Racket trains at Kampung Bandan). Opaque ids, like Trip.id.
 */
export interface TripContinuation {
  fromTripId: string
  stationId: string
  toTripId: string
}

/** A trip joined across a continuation, built per leg; see departures.ts throughPattern. */
export interface ThroughTrip extends Trip {
  continuesAs: { stationId: string, tripId: string }
}

export interface IndexedPattern extends TripPattern {
  /** Position of each station in `stationIds`, for O(1) "does this pattern serve X". */
  readonly stopIndex: ReadonlyMap<string, number>
}

/**
 * Patterns indexed for lookup by the stop a rider is standing at.
 *
 * Built once at load, beside the adjacency map, and not exposed outside the
 * package (see README). Callers query departures through the engine handle.
 */
export interface TripIndex {
  /** Every pattern, in load order. */
  readonly patterns: readonly IndexedPattern[]
  /** Patterns calling at a stop. The entry point for a route scan. */
  readonly byStop: ReadonlyMap<string, readonly IndexedPattern[]>
  /** Patterns run by a line, for filtering a scan to lines a rider may board. */
  readonly byLine: ReadonlyMap<string, readonly IndexedPattern[]>
  readonly tripCount: number
  /** Continuations by the trip that hands over. Empty when none were loaded. */
  readonly continuations: ReadonlyMap<string, { stationId: string, toTripId: string }>
  /** Stations where some continuation hands over, to skip the join on every other leg. */
  readonly continuationStations: ReadonlySet<string>
  /** Where each continuation's receiving trip runs, by its id. */
  readonly continuationTargets: ReadonlyMap<string, readonly { pattern: IndexedPattern, trip: Trip }[]>
}

/**
 * Build the lookup index over a set of patterns.
 *
 * Invalid generated patterns are dropped instead of throwing so one malformed
 * row cannot fail isolate startup: fewer than two stops, or trips whose times
 * do not match the stop count.
 */
export function buildTripIndex(patterns: readonly TripPattern[], continuationList: readonly TripContinuation[] = []): TripIndex {
  const indexed: IndexedPattern[] = []
  let tripCount = 0

  for (const pattern of patterns) {
    if (pattern.stationIds.length < 2) continue

    /*
     * A trip must have exactly one departure per stop, and its arrivals (when
     * present) must match length too. A mismatch leaves no safe way to assign
     * times to stops.
     */
    const trips = pattern.trips.filter(trip =>
      trip.departuresS.length === pattern.stationIds.length
      && (trip.arrivalsS === undefined || trip.arrivalsS.length === pattern.stationIds.length))
    if (trips.length === 0) continue

    /*
     * A station can appear twice on one pattern only if a vehicle doubles back,
     * which no pattern here does. First occurrence wins so the map stays total.
     */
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

/**
 * The first trip on `pattern` a rider at `stopIndex` can board at or after
 * `afterS`, or null when the pattern is done for the day.
 *
 * `dayMask` is tested by intersection, so a caller asking for Saturday gets
 * trips that run on Saturday among other days. A zero mask matches nothing.
 *
 * Binary search over the first-stop order (see IndexedPattern), then a short
 * forward walk: the search finds where the boarding stop's times would start,
 * and the walk skips trips filtered out by the day mask.
 */
export function nextTrip(
  pattern: IndexedPattern,
  stopIndex: number,
  afterS: number,
  dayMask: number
): Trip | null {
  for (const trip of tripsFrom(pattern, stopIndex, afterS, dayMask)) return trip
  return null
}

/**
 * Every trip on `pattern` a rider at `stopIndex` can board at or after
 * `afterS`, soonest first. `nextTrip` is the first of these.
 *
 * Lazy, so a caller asking for the next few departures pays for those few and
 * not for the rest of the day.
 */
export function * tripsFrom(
  pattern: IndexedPattern,
  stopIndex: number,
  afterS: number,
  dayMask: number
): Generator<Trip> {
  const { trips } = pattern

  /*
   * Bound the search by the first stop's time because the array is sorted by
   * it. A trip leaving its first stop after `afterS` cannot depart a later stop
   * earlier, but the converse does not hold, so the loop below checks the
   * actual stop time.
   */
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
