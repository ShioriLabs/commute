/**
 * Put departure times on a journey the search already chose. Never change the route here: in 162
 * rail pairs tested at six hours, the best route never changed. Never cache these times with the
 * journey, which apps/api keeps for 20 hours.
 */

import type { RouteLeg } from '../router'
import type { WalkingPreference } from './criteria'
import {
  arrivalAt,
  boardsOnFarSide,
  catchableFrom,
  closureBlocks,
  crossingForTransfer,
  cutoffFor,
  type CrossingCutoff,
  type LevelCrossing
} from './crossing'
import { GATED_TRANSFER_WALK_M, PAID_ZONE_TRANSFER_WALK_M } from './plan'
import { DAY_S } from './service-hours'
import { nextTrip, tripsFrom, type IndexedPattern, type ThroughTrip, type Trip, type TripIndex } from './trips'

/**
 * Walking pace between legs, in m/s. An estimate that only decides which train a rider makes, so
 * err on the slow side. SLOWEST is a big suitcase or a pram. Never derive it from
 * `WALKING_WEIGHTS`, which are not speeds.
 */
const WALK_PACE_MS: Record<WalkingPreference, number> = {
  BRISK: 1.5,
  AVERAGE: 1.2,
  SLOW: 0.9,
  SLOWEST: 0.7
}

/** Seconds to walk a distance. */
const walkSecondsAt = (distanceM: number, paceMs: number) => Math.ceil(distanceM / paceMs)

/** The least any change takes, however fast the rider: the doors still have to open. */
const MIN_CHANGE_S = 60

/**
 * Changes that take far longer than their distance, in metres at AVERAGE pace. Sudirman to LRT
 * Dukuh Atas is 310 m (4:19), but took 8:18 when timed on 2 Nov 2026. The other way is untimed.
 * Never show these metres.
 */
const TIMED_CHANGE_WALK_M: Readonly<Record<string, number>> = {
  'KCI-SUD>LRTJBDB-DKA': 576
}

/**
 * One flight of stairs, as level metres at AVERAGE pace (~45 s): 20-25 s of climbing (NFPA 130,
 * Fruin), the rest queueing.
 */
const STAIR_FLIGHT_M = 55

/**
 * Stations where changing zones costs a walk, in metres at AVERAGE pace. The zone comes from the
 * train's line, else its platform (PLATFORM_CODES). Measured on the map, not timed.
 */
interface StationZones {
  byLine?: Readonly<Record<string, string>>
  byPlatform?: Readonly<Record<string, string>>
  crossM: number
  via: StationWalk['via']
}

/** A change across one station, long enough to mention. */
export interface StationWalk {
  via: 'CONCOURSE'
  /** The whole change, allowance included. Same seconds as `changeBeforeS`. */
  walkS: number
}
const STATION_ZONES: Readonly<Record<string, StationZones>> = {
  // Platforms 1/2 and 5/6: 120 m apart, up to the concourse and down.
  'KCI-JNG': {
    byPlatform: { 1: 'MANGGARAI', 2: 'MANGGARAI', 5: 'SENEN', 6: 'SENEN' },
    crossM: 120 + 2 * STAIR_FLIGHT_M,
    via: 'CONCOURSE'
  },
  // C on floor 1, B on floor 3. The horizontal 100 m is a PLACEHOLDER.
  'KCI-MRI': {
    byLine: { C: 'FLOOR_1', B: 'FLOOR_3' },
    crossM: PAID_ZONE_TRANSFER_WALK_M + 2 * STAIR_FLIGHT_M,
    via: 'CONCOURSE'
  }
}

/** The zone a train on `lineCode` uses at `stationId`, or undefined when unknown. */
const zoneOf = (stationId: string, lineCode: string, platform: string | undefined): string | undefined => {
  const zones = STATION_ZONES[stationId]
  if (!zones) return undefined
  return zones.byLine?.[lineCode] ?? (platform === undefined ? undefined : zones.byPlatform?.[platform])
}

/** Key into `ResolveDeparturesOptions.platforms`. Pass `prevStationId` where the platform depends on it. */
export const platformKey = (stationId: string, lineCode: string, nextStationId: string, prevStationId?: string) =>
  `${stationId}:${lineCode}:${nextStationId}${prevStationId === undefined ? '' : `<${prevStationId}`}`

/** A train's platform: look up by where it came from, then by where it goes. */
export const platformOf = (
  platforms: ReadonlyMap<string, string> | undefined,
  stationId: string,
  lineCode: string,
  nextStationId: string | undefined,
  prevStationId?: string
): string | undefined => {
  if (!platforms || nextStationId === undefined) return undefined
  return (prevStationId === undefined ? undefined : platforms.get(platformKey(stationId, lineCode, nextStationId, prevStationId)))
    ?? platforms.get(platformKey(stationId, lineCode, nextStationId))
}

/**
 * Seconds a change takes inside the station, from the same allowances plan.ts uses. Apply it as a
 * floor under a measured walk, never on top. A distance of 0 means unmeasured.
 */
const changeSecondsAt = (paceMs: number, gated: boolean) =>
  Math.max(
    walkSecondsAt(gated ? GATED_TRANSFER_WALK_M : PAID_ZONE_TRANSFER_WALK_M, paceMs),
    MIN_CHANGE_S
  )

/** The walk between two zones, or undefined when they match or one is unknown. */
const zoneWalk = (stationId: string, from: string | undefined, to: string | undefined, changeS: number, paceMs: number): StationWalk | undefined => {
  if (from === undefined || to === undefined || from === to) return undefined
  const { crossM, via } = STATION_ZONES[stationId]!
  return { via, walkS: Math.max(changeS, walkSecondsAt(crossM, paceMs)) }
}

/** The station walk for a change with no train times, when the lines alone tell (Manggarai C to B). */
export function untimedStationWalk(stationId: string, fromLine: string, toLine: string, walking: WalkingPreference = 'AVERAGE'): StationWalk | undefined {
  const paceMs = WALK_PACE_MS[walking]
  return zoneWalk(stationId, zoneOf(stationId, fromLine, undefined), zoneOf(stationId, toLine, undefined), changeSecondsAt(paceMs, false), paceMs)
}

/** Seconds a transfer leg takes, platform to platform. `noTap` skips the gate line. */
export function transferSeconds(
  leg: Pick<Extract<RouteLeg, { type: 'TRANSFER' }>, 'fromStationId' | 'toStationId' | 'distanceM' | 'noTap'>,
  walking: WalkingPreference = 'AVERAGE'
): number {
  const paceMs = WALK_PACE_MS[walking]
  return Math.max(
    walkSecondsAt(TIMED_CHANGE_WALK_M[`${leg.fromStationId}>${leg.toStationId}`] ?? leg.distanceM, paceMs),
    changeSecondsAt(paceMs, !leg.noTap)
  )
}

/**
 * When a leg is boarded and left, index-aligned with the legs. Null when no trip covers it, and for
 * every leg after. Seconds since local midnight; may exceed DAY_S.
 */
export interface LegTiming {
  departureS: number
  arrivalS: number
  /** Times at every stop, index-aligned with `stationIds`. The first is `departureS`, the last `arrivalS`. */
  stopsS: number[]
  /** The trip boarded, for tracing back to the feed. */
  tripId: string
  /**
   * The shortest change into this leg, in seconds from the last timed arrival. Absent on the first
   * ride. Clients use it to tell which of `upcoming` they still make.
   */
  changeBeforeS?: number
  /** Where the train is signed for. See Trip.headsign. */
  headsign?: string
  /** See LegDeparture.continuesAs. */
  continuesAs?: { stationId: string, tripId: string }
  /** The line the trip runs on. On a shared trunk it may not be the leg's. */
  lineCode: string
  /** No later train tonight serves this leg. Present only when true. */
  lastOfDay?: true
  /** Trains the rider can still take, soonest first; `[0]` is the one caught. Only with `upcomingPerLeg`. */
  upcoming?: LegDeparture[]
  /**
   * Trains due shortly before the one caught, soonest first, since trains run late. Only with
   * `earlierWithinS`. On a later leg, check `changeBeforeS`; some can't be made.
   */
  earlier?: LegDeparture[]
  /**
   * An estimate, not a timetable (see estimateJourney). Only `departureS` and `arrivalS` mean
   * anything. Never set by `timeJourney`.
   */
  estimated?: true
  /**
   * Boarded behind a level crossing (see crossing.ts), and which way round. `walkS` is on top of
   * `changeBeforeS`.
   */
  crossing?: { via: 'CROSSING' | 'CONCOURSE', walkS: number }
  /** A change across the station (STATION_ZONES). Absent when easy or unknown. */
  stationWalk?: StationWalk
}

/** One train that serves a leg from boarding to alighting. */
export interface LegDeparture {
  departureS: number
  arrivalS: number
  tripId: string
  /** The line the trip runs on. On a shared trunk it may not be the leg's. */
  lineCode: string
  headsign?: string
  /** The train changes number at `stationId` and runs on as `tripId`. Riders stay on. */
  continuesAs?: { stationId: string, tripId: string }
  /**
   * The latest the previous ride can arrive and still make this train. Only behind a level
   * crossing, where `changeBeforeS` isn't enough.
   */
  connectByS?: number
}

export interface ResolveDeparturesOptions {
  /** When the rider sets off, in seconds since local midnight. */
  departureS: number
  /** Days to consider, as the trips' bitmask. The caller defines the bits. */
  dayMask: number
  /** How fast this rider walks. Defaults to AVERAGE. A pace here, not a ranking. */
  walking?: WalkingPreference
  /**
   * Lines behind their own fare gates. Changing onto or off one takes the gated allowance, even at
   * the same station.
   */
  gatedLines?: ReadonlySet<string>
  /** How many trains to list in `LegTiming.upcoming`, the caught one included. Below two lists nothing. */
  upcomingPerLeg?: number
  /** How many seconds back to list trains in `LegTiming.earlier`. 0 lists nothing. */
  earlierWithinS?: number
  /**
   * Estimate the wait and ride for a leg no trip covers. Return null to leave it untimed. Only
   * estimateJourney passes it.
   */
  estimateUntimed?: (leg: Extract<RouteLeg, { type: 'RIDE' }>, atS: number) => { waitS: number, rideS: number } | null
  /** Platforms by `platformKey`. Mostly absent, and absent never means "different". */
  platforms?: ReadonlyMap<string, string>
}

/**
 * Where the pattern boards this leg, or -1. It must serve every stop in order and back to back, or
 * the leg is really two trains.
 */
function boardingIndexFor(pattern: IndexedPattern, stationIds: readonly string[]): number {
  const start = pattern.stopIndex.get(stationIds[0]!)
  if (start === undefined) return -1
  if (start + stationIds.length > pattern.stationIds.length) return -1
  for (let i = 1; i < stationIds.length; i++) {
    if (pattern.stationIds[start + i] !== stationIds[i]) return -1
  }
  return start
}

/**
 * Every pattern a rider on this leg could board, not only the leg's line: on a shared trunk any
 * line will do. Never swap onto or off a gated line; KA Bandara shares KCI's track but not its
 * fare.
 */
function candidatePatterns(
  trips: TripIndex,
  leg: Extract<RouteLeg, { type: 'RIDE' }>,
  gatedLines: ReadonlySet<string> | undefined
): IndexedPattern[] {
  const gated = (line: string) => gatedLines?.has(line) ?? false
  const legGated = gated(leg.lineCode)
  const direct = (trips.byStop.get(leg.stationIds[0]!) ?? []).filter(pattern =>
    pattern.lineCode === leg.lineCode || (!legGated && !gated(pattern.lineCode)))
  if (legGated || trips.continuationStations.size === 0) return direct
  const through = throughPattern(trips, leg.stationIds)
  return through ? [...direct, through] : direct
}

/**
 * Trains that change number partway and carry on (Full Racket at Kampung Bandan), as one pattern
 * over the leg's stops. Build per leg; a joined run can pass a station twice. Keeps the first
 * trip's id and the second's headsign.
 */
const throughCache = new WeakMap<TripIndex, Map<string, IndexedPattern | null>>()

function throughPattern(trips: TripIndex, stationIds: readonly string[]): IndexedPattern | null {
  let cache = throughCache.get(trips)
  if (!cache) {
    cache = new Map()
    throughCache.set(trips, cache)
  }
  const key = stationIds.join('>')
  const cached = cache.get(key)
  if (cached !== undefined) return cached

  const joined: ThroughTrip[] = []
  let lineCode: string | undefined
  for (let j = 1; j < stationIds.length - 1; j++) {
    const changeAt = stationIds[j]!
    if (!trips.continuationStations.has(changeAt)) continue
    const head = stationIds.slice(0, j + 1)
    const tail = stationIds.slice(j)
    for (const pattern of trips.byStop.get(stationIds[0]!) ?? []) {
      const board = boardingIndexFor(pattern, head)
      if (board < 0) continue
      for (const first of pattern.trips) {
        const next = trips.continuations.get(first.id)
        if (!next || next.stationId !== changeAt) continue
        for (const { pattern: onward, trip: second } of trips.continuationTargets.get(next.toTripId) ?? []) {
          const from = boardingIndexFor(onward, tail)
          if (from < 0) continue
          const dayMask = first.dayMask & second.dayMask
          const handOverS = alightTimeOf(first, board + j)
          if (dayMask === 0 || second.departuresS[from]! < handOverS) continue
          const departuresS = [
            ...first.departuresS.slice(board, board + j),
            ...second.departuresS.slice(from, from + tail.length)
          ]
          const arrivalsS = stationIds.map((_, i) => (i === 0
            ? first.departuresS[board]!
            : i <= j ? alightTimeOf(first, board + i) : alightTimeOf(second, from + i - j)))
          const headsign = second.headsign ?? first.headsign
          joined.push({
            id: first.id,
            dayMask,
            departuresS,
            arrivalsS,
            ...(headsign === undefined ? {} : { headsign }),
            continuesAs: { stationId: changeAt, tripId: second.id }
          })
          lineCode ??= pattern.lineCode
        }
      }
    }
  }

  const result: IndexedPattern | null = joined.length === 0 || lineCode === undefined
    ? null
    : {
        lineCode,
        stationIds: [...stationIds],
        trips: joined.sort((a, b) => a.departuresS[0]! - b.departuresS[0]!),
        stopIndex: new Map(stationIds.map((id, i) => [id, i]))
      }
  cache.set(key, result)
  return result
}

/**
 * When a rider gets off at `index`: the arrival if recorded, else the departure (KCI). Never invent
 * a dwell.
 */
const alightTimeOf = (trip: Trip, index: number) =>
  trip.arrivalsS?.[index] ?? trip.departuresS[index]!

/**
 * One trip as a departure on this leg. The only place this happens, so the caught train and the
 * list agree.
 */
const departureOn = (
  trip: Trip,
  lineCode: string,
  boardIndex: number,
  stopCount: number
): LegDeparture => ({
  departureS: trip.departuresS[boardIndex]!,
  arrivalS: alightTimeOf(trip, boardIndex + stopCount - 1),
  tripId: trip.id,
  lineCode,
  ...(trip.headsign === undefined ? {} : { headsign: trip.headsign }),
  ...('continuesAs' in trip ? { continuesAs: (trip as ThroughTrip).continuesAs } : {})
})

/**
 * The first `limit` trains that serve the leg from `afterS`, soonest first, one entry per trip.
 * Runs on until `limit` of them leave at or after `untilS`, so any train picked on the previous leg
 * has a full row. UPCOMING_CAP_FACTOR bounds it.
 */
function upcomingDepartures(
  trips: TripIndex,
  leg: Extract<RouteLeg, { type: 'RIDE' }>,
  afterS: number,
  dayMask: number,
  gatedLines: ReadonlySet<string> | undefined,
  limit: number,
  untilS: number,
  gate?: CrossingGate
): LegDeparture[] {
  const cap = limit * UPCOMING_CAP_FACTOR
  const found: LegDeparture[] = []
  for (const pattern of candidatePatterns(trips, leg, gatedLines)) {
    const board = boardingIndexFor(pattern, leg.stationIds)
    if (board < 0) continue
    let taken = 0
    let pastUntil = 0
    for (const trip of tripsFrom(pattern, board, afterS, dayMask)) {
      // Behind a crossing, a later train may still be out of reach.
      const cutoff = gate?.cutoffOf(trip, board)
      if (cutoff && afterS > cutoff.cutoffS) continue
      const departure: LegDeparture = withConnectBy(departureOn(trip, pattern.lineCode, board, leg.stationIds.length), cutoff, gate)
      found.push(departure)
      if (departure.departureS >= untilS) pastUntil++
      if (++taken >= cap || (taken >= limit && pastUntil >= limit)) break
    }
  }
  // Keep the sort stable, so `[0]` is the train resolveDepartures caught.
  found.sort((a, b) => a.departureS - b.departureS)
  const seen = new Set<string>()
  const listed: LegDeparture[] = []
  let pastUntil = 0
  for (const departure of found) {
    if (seen.has(departure.tripId)) continue
    seen.add(departure.tripId)
    if (listed.length >= cap) break
    if (listed.length >= limit && pastUntil >= limit) break
    listed.push(departure)
    if (departure.departureS >= untilS) pastUntil++
  }
  return listed
}

/** A leg behind a level crossing: each train's cutoff, and how to restate it for `connectByS`. */
interface CrossingGate {
  cutoffOf: (trip: Trip, boardIndex: number) => CrossingCutoff
  /** From the last arrival to the approach. Null when no timed ride came before. */
  changeS: number | null
}

function crossingGate(
  trips: TripIndex,
  crossing: LevelCrossing,
  dayMask: number,
  paceMs: number,
  changeS: number | null
): CrossingGate {
  const blocks = closureBlocks(trips, crossing, dayMask)
  return {
    cutoffOf: (trip: Trip, boardIndex: number): CrossingCutoff => cutoffFor(
      crossing,
      blocks,
      arrivalAt(crossing, trip, boardIndex),
      trip.departuresS[boardIndex]!,
      distanceM => walkSecondsAt(distanceM, paceMs)
    ),
    changeS
  }
}

const crossingWalk = (crossing: LevelCrossing, open: boolean, paceMs: number): NonNullable<LegTiming['crossing']> => open
  ? { via: 'CROSSING', walkS: walkSecondsAt(crossing.crossWalkM, paceMs) }
  : { via: 'CONCOURSE', walkS: walkSecondsAt(crossing.concourseDetourM, paceMs) }

function firstCatchable(
  pattern: IndexedPattern,
  boardIndex: number,
  readyS: number,
  dayMask: number,
  gate: CrossingGate
): { trip: Trip, cutoff: CrossingCutoff } | undefined {
  for (const found of catchableFrom(pattern, boardIndex, readyS, dayMask, trip => gate.cutoffOf(trip, boardIndex))) return found
  return undefined
}

const withConnectBy = (departure: LegDeparture, cutoff: CrossingCutoff | undefined, gate: CrossingGate | undefined): LegDeparture =>
  cutoff && gate && gate.changeS !== null ? { ...departure, connectByS: cutoff.cutoffS - gate.changeS } : departure

/** How far a later leg's list may run on, as a multiple of `upcomingPerLeg`. */
const UPCOMING_CAP_FACTOR = 4

/** Trains that serve the leg in `[fromS, beforeS)`, soonest first, one entry per trip. */
function earlierDepartures(
  trips: TripIndex,
  leg: Extract<RouteLeg, { type: 'RIDE' }>,
  fromS: number,
  beforeS: number,
  dayMask: number,
  gatedLines: ReadonlySet<string> | undefined,
  gate?: CrossingGate
): LegDeparture[] {
  if (fromS >= beforeS) return []
  const found: LegDeparture[] = []
  for (const pattern of candidatePatterns(trips, leg, gatedLines)) {
    const board = boardingIndexFor(pattern, leg.stationIds)
    if (board < 0) continue
    for (const trip of tripsFrom(pattern, board, fromS, dayMask)) {
      const departure = withConnectBy(
        departureOn(trip, pattern.lineCode, board, leg.stationIds.length),
        gate?.cutoffOf(trip, board),
        gate
      )
      if (departure.departureS >= beforeS) break
      found.push(departure)
    }
  }
  found.sort((a, b) => a.departureS - b.departureS)
  const seen = new Set<string>()
  return found.filter((departure) => {
    if (seen.has(departure.tripId)) return false
    seen.add(departure.tripId)
    return true
  })
}

/** Every train that serves a ride leg in `[fromS, beforeS)`, soonest first. Ignores level crossings. */
export function departuresBetween(
  leg: Extract<RouteLeg, { type: 'RIDE' }>,
  trips: TripIndex,
  { fromS, beforeS, dayMask, gatedLines }: { fromS: number, beforeS: number } & Pick<ResolveDeparturesOptions, 'dayMask' | 'gatedLines'>
): LegDeparture[] {
  return earlierDepartures(trips, leg, fromS, beforeS, dayMask, gatedLines)
}

/**
 * Put clock times on a journey's legs. Once a ride can't be timed, leave every later leg null;
 * never invent a time.
 */
export function resolveDepartures(
  legs: readonly RouteLeg[],
  trips: TripIndex,
  { departureS, dayMask, walking = 'AVERAGE', gatedLines, upcomingPerLeg = 1, earlierWithinS = 0, estimateUntimed, platforms }: ResolveDeparturesOptions
): (LegTiming | null)[] {
  const timings: (LegTiming | null)[] = []
  let clockS: number | null = departureS
  const paceMs = WALK_PACE_MS[walking]
  // Whether the last leg was a ride, which makes the next one a change.
  let rodePrevious = false
  let previousLine: string | null = null
  // When the last timed ride arrived.
  let lastArrivalS: number | null = null
  // When its last listed train arrives, so this leg lists far enough.
  let lastListedArrivalS: number | null = null
  // When its earliest listed train arrives, so `earlier` reaches back far enough.
  let earliestListedArrivalS: number | null = null
  // The crossing the last transfer landed in front of, for the next ride only.
  let crossingAhead: LevelCrossing | null = null
  // The zone the last timed ride arrived in, if known (STATION_ZONES).
  let arrivedZone: string | undefined

  for (const leg of legs) {
    if (leg.type === 'TRANSFER') {
      crossingAhead = crossingForTransfer(leg.fromStationId, leg.toStationId) ?? null
      timings.push(null)
      if (clockS !== null) clockS += transferSeconds(leg, walking)
      rodePrevious = false
      continue
    }

    const crossesGate = rodePrevious && previousLine !== null
      && (gatedLines?.has(previousLine) ?? false) !== (gatedLines?.has(leg.lineCode) ?? false)
    previousLine = leg.lineCode
    const crossingBefore = crossingAhead
    crossingAhead = null

    if (clockS === null) {
      timings.push(null)
      continue
    }

    // Two rides in a row are a change at one station with no transfer leg. Charge it here, or the
    // rider catches a train the second they step off.
    let stationWalk: StationWalk | undefined
    if (rodePrevious) {
      const change = changeSecondsAt(paceMs, crossesGate)
      // Charge the walk across the station, if longer.
      const station = leg.stationIds[0]!
      const boardZone = zoneOf(station, leg.lineCode, platformOf(platforms, station, leg.lineCode, leg.stationIds[1]))
      stationWalk = zoneWalk(station, arrivedZone, boardZone, change, paceMs)
      clockS += stationWalk?.walkS ?? change
    }
    // A constant for the closures below; TypeScript can't narrow `clockS` there.
    const readyS: number = clockS

    // Behind a crossing, catch a train by its cutoff, not its departure. See crossing.ts.
    const crossing = crossingBefore && boardsOnFarSide(crossingBefore, leg.stationIds) ? crossingBefore : null
    const gate: CrossingGate | undefined = crossing
      ? crossingGate(trips, crossing, dayMask, paceMs, lastArrivalS === null ? null : readyS - lastArrivalS)
      : undefined

    let best: { trip: Trip, pattern: IndexedPattern, boardIndex: number, departure: LegDeparture, cutoff?: CrossingCutoff } | null = null
    for (const pattern of candidatePatterns(trips, leg, gatedLines)) {
      const board = boardingIndexFor(pattern, leg.stationIds)
      if (board < 0) continue
      let trip: Trip | null
      let cutoff: CrossingCutoff | undefined
      if (gate) {
        const first: { trip: Trip, cutoff: CrossingCutoff } | undefined = firstCatchable(pattern, board, readyS, dayMask, gate)
        trip = first?.trip ?? null
        cutoff = first?.cutoff
      } else {
        trip = nextTrip(pattern, board, readyS, dayMask)
      }
      if (!trip) continue
      const departure: LegDeparture = withConnectBy(departureOn(trip, pattern.lineCode, board, leg.stationIds.length), cutoff, gate)
      // Take the earliest across patterns; each one goes far enough.
      if (best === null || departure.departureS < best.departure.departureS) {
        best = { trip, pattern, boardIndex: board, departure, ...(cutoff ? { cutoff } : {}) }
      }
    }

    if (best === null) {
      const estimate = estimateUntimed?.(leg, clockS) ?? null
      if (estimate === null) {
        timings.push(null)
        clockS = null
        rodePrevious = false
        earliestListedArrivalS = null
        continue
      }
      const boardS: number = clockS + estimate.waitS
      const alightS: number = boardS + estimate.rideS
      timings.push({
        departureS: boardS,
        arrivalS: alightS,
        stopsS: [],
        tripId: '',
        lineCode: leg.lineCode,
        estimated: true,
        ...(lastArrivalS === null ? {} : { changeBeforeS: clockS - lastArrivalS })
      })
      clockS = alightS
      lastArrivalS = alightS
      lastListedArrivalS = alightS
      arrivedZone = undefined
      // An estimate has no earlier trains.
      earliestListedArrivalS = alightS
      rodePrevious = true
      continue
    }

    const { trip, pattern, boardIndex, departure, cutoff } = best
    // Platforms are keyed by where the train goes next.
    const alightAt = leg.stationIds.at(-1)!
    const trainNext = pattern.stationIds[boardIndex + leg.stationIds.length]
    arrivedZone = zoneOf(alightAt, departure.lineCode,
      platformOf(platforms, alightAt, departure.lineCode, trainNext, leg.stationIds.at(-2)))
    // The previous leg's last listed train, plus this change.
    const untilS: number = lastListedArrivalS === null || lastArrivalS === null
      ? Number.NEGATIVE_INFINITY
      : lastListedArrivalS + (clockS - lastArrivalS)
    const upcoming: LegDeparture[] | undefined = upcomingPerLeg > 1
      ? upcomingDepartures(trips, leg, clockS, dayMask, gatedLines, upcomingPerLeg, untilS, gate)
      : undefined
    // On the first ride, the clock less the window; later, the previous leg's earliest listed train
    // plus this change. Behind a crossing, run up to the caught train, so one shut out by the
    // crossing is listed as earlier.
    const earlierFromS: number = lastArrivalS === null || earliestListedArrivalS === null
      ? clockS - earlierWithinS
      : Math.min(clockS, earliestListedArrivalS + (clockS - lastArrivalS))
    const earlierBeforeS: number = gate ? departure.departureS : clockS
    const earlier = earlierWithinS > 0
      ? earlierDepartures(trips, leg, earlierFromS, earlierBeforeS, dayMask, gatedLines, gate)
      : []
    timings.push({
      ...departure,
      ...(lastArrivalS === null ? {} : { changeBeforeS: clockS - lastArrivalS }),
      stopsS: leg.stationIds.map((_, i) => (i === 0 ? departure.departureS : alightTimeOf(trip, boardIndex + i))),
      ...(hasLaterTrip(trips, leg, departure.departureS, dayMask, gatedLines) ? {} : { lastOfDay: true as const }),
      ...(upcoming === undefined ? {} : { upcoming }),
      ...(earlier.length === 0 ? {} : { earlier }),
      ...(cutoff && crossing ? { crossing: crossingWalk(crossing, clockS <= cutoff.crossingCutoffS, paceMs) } : {}),
      ...(stationWalk ? { stationWalk } : {})
    })
    previousLine = departure.lineCode
    clockS = departure.arrivalS
    lastArrivalS = departure.arrivalS
    lastListedArrivalS = upcoming?.at(-1)?.arrivalS ?? departure.arrivalS
    earliestListedArrivalS = earlier[0]?.arrivalS ?? departure.arrivalS
    rodePrevious = true
  }

  return timings
}

/**
 * When the night ends (03:00). A trip starting after midnight is stored as-is (00:13 is 780), so
 * read times before this as the night before. Matches the web app's service day.
 */
const NIGHT_END_S = 3 * 3600
const nightTime = (s: number) => (s < NIGHT_END_S ? s + DAY_S : s)

/**
 * Whether a later trip tonight serves this leg, on any line that shares the run. One that turns
 * short doesn't count.
 */
function hasLaterTrip(
  trips: TripIndex,
  leg: Extract<RouteLeg, { type: 'RIDE' }>,
  boardAtS: number,
  dayMask: number,
  gatedLines: ReadonlySet<string> | undefined
): boolean {
  const after = nightTime(boardAtS)
  for (const pattern of candidatePatterns(trips, leg, gatedLines)) {
    const board = boardingIndexFor(pattern, leg.stationIds)
    if (board < 0) continue
    for (const trip of pattern.trips) {
      if ((trip.dayMask & dayMask) === 0) continue
      if (nightTime(trip.departuresS[board]!) > after) return true
    }
  }
  return false
}

/** When the journey ends, or null unless every ride was timed. */
export function journeyArrivalS(
  legs: readonly RouteLeg[],
  timings: readonly (LegTiming | null)[]
): number | null {
  let last: number | null = null
  for (let i = 0; i < legs.length; i++) {
    if (legs[i]!.type !== 'RIDE') continue
    const timing = timings[i]
    if (!timing) return null
    last = timing.arrivalS
  }
  return last
}

/** A journey's estimated arrival, and the ride time of each estimated leg. */
export interface JourneyEstimate {
  arrivalS: number
  /** Ride seconds on estimated legs, null elsewhere. Index-aligned with the legs. */
  rideS: (number | null)[]
}

/**
 * When a journey probably arrives, estimating what the timetable doesn't cover (TransJakarta).
 * Never show these as times on a leg. Null when a ride stays untimed or nothing was estimated; use
 * journeyArrivalS then.
 */
export function estimateJourney(
  legs: readonly RouteLeg[],
  trips: TripIndex,
  options: ResolveDeparturesOptions & Required<Pick<ResolveDeparturesOptions, 'estimateUntimed'>>
): JourneyEstimate | null {
  const timings = resolveDepartures(legs, trips, { ...options, upcomingPerLeg: 1 })
  const arrivalS = journeyArrivalS(legs, timings)
  if (arrivalS === null || !timings.some(t => t?.estimated)) return null
  return { arrivalS, rideS: timings.map(t => (t?.estimated ? t.arrivalS - t.departureS : null)) }
}

/** Fold into one day, for display. */
export const clockOf = (seconds: number) => ((seconds % DAY_S) + DAY_S) % DAY_S
