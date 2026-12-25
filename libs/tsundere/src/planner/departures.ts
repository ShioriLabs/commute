/*
 * Departure times for a journey the search has already chosen.
 *
 * This runs AFTER `plan`, over materialised legs, and it never changes which
 * route comes back — only what time you catch each vehicle on it.
 *
 * That separation is the whole design, and it is a measurement rather than a
 * preference. Replanning 200 seeded rail pairs at 06:00, 09:00, 12:00, 15:00,
 * 18:00 and 21:00 returned the IDENTICAL route at all six hours for 162 of the
 * 162 pairs that route at all six — 100%, no exceptions. Service hours already
 * exclude the corridors that are shut, and nothing else in the criteria vector
 * moves with the clock. So which way you go is a stable fact and only which
 * vehicle you catch varies, which means the Pareto search needs no time axis to
 * answer the question riders are actually asking.
 *
 * Keeping it out of the search is worth real money. An `arrivalS` axis on
 * Criteria would widen the front, raise bag pressure, and lean on exactly the
 * eviction and termination arguments MAX_SAME_ROUND_REVISITS exists to catch —
 * all to return the same route it already returns.
 *
 * The times are also deliberately NOT cached with the journey: apps/api holds
 * an answer in KV for 20 hours, so a clock time baked into that body would be
 * wrong minutes later. The journey is the cacheable half and this is the
 * per-request half.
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
 * Walking pace for the gap between two legs, in metres per second.
 *
 * 1.2 m/s is an ordinary unhurried walk, and stays the default so an unstated
 * preference times exactly as it did before this table existed. A modelled
 * allowance, not a measurement — the engine has no duration model at all
 * (`edges.durationSeconds` is null on every row), so this is the same kind of
 * estimate `concourseWalkM` already is, and it is kept here beside its one use
 * rather than presented as network data.
 *
 * It decides only whether a rider makes a given train. Being slightly generous
 * is the safe direction: quoting a connection they cannot catch is worse than
 * quoting the one after it.
 *
 * SLOWEST is someone with a big suitcase, a pram, or a grandparent on their
 * arm.
 *
 * NOT `WALKING_WEIGHTS` from criteria.ts, which are comparison multipliers on
 * the walk axis — dividing this pace by them would put SLOWEST at 0.15 m/s, a
 * pace no one walks. The two tables share a key, not a unit.
 */
const WALK_PACE_MS: Record<WalkingPreference, number> = {
  BRISK: 1.5,
  AVERAGE: 1.2,
  SLOW: 0.9,
  SLOWEST: 0.7
}

/** Seconds to cross a distance on foot, at the rider's own pace. */
const walkSecondsAt = (distanceM: number, paceMs: number) => Math.ceil(distanceM / paceMs)

/*
 * No change takes less than a minute, however fast the rider walks.
 *
 * The pace calculation below can dip under one on a short hop — 100m at BRISK
 * is 67s — and a sub-minute connection is not one anybody makes: the doors have
 * to open, the platform has to clear, and the next train has to still be there.
 * A floor rather than a larger distance, because the reason it cannot go lower
 * has nothing to do with how far the rider walks.
 */
const MIN_CHANGE_S = 60

/*
 * Changes that take far longer than their distance, as the metres of walking
 * they take at an AVERAGE pace, so a rider's own pace still scales them.
 *
 * Sudirman to LRT Dukuh Atas is 310 m on the edge, which is 4:19. Timed door to
 * platform it took 8:18 on 2 Nov 2026 and about nine minutes on 19 Oct, so the
 * 09:59 was offered off the 09:54 that nobody could catch. One way only: the
 * other has not been timed. Metres shown to the rider stay the edge's.
 */
const TIMED_CHANGE_WALK_M: Readonly<Record<string, number>> = {
  'KCI-SUD>LRTJBDB-DKA': 576
}

/*
 * One flight of stairs to or from a concourse, as level metres at AVERAGE pace
 * (~45 s). The climb alone is ~20-25 s for a ~6 m rise (NFPA 130: 0.25 m/s
 * vertical; Fruin: ~0.57 m/s ascending free flow); the rest is the queue at
 * the foot of packed stairs and escalators, which dominates at Jatinegara and
 * Manggarai.
 */
const STAIR_FLIGHT_M = 55

/*
 * Stations split into zones a change between costs a walk across, metres at
 * AVERAGE pace. A train's zone comes from its line, else from its platform
 * (PLATFORM_CODES). Measured on the map, not timed.
 */
interface StationZones {
  byLine?: Readonly<Record<string, string>>
  byPlatform?: Readonly<Record<string, string>>
  crossM: number
  via: StationWalk['via']
}

/** A change across one station, long enough to tell the rider about. */
export interface StationWalk {
  via: 'CONCOURSE'
  /** The whole change, in-station allowance included: the same seconds `changeBeforeS` charges. */
  walkS: number
}
const STATION_ZONES: Readonly<Record<string, StationZones>> = {
  // Platforms 1/2 and 5/6: 120 m centre to centre, up to the concourse and down.
  'KCI-JNG': {
    byPlatform: { 1: 'MANGGARAI', 2: 'MANGGARAI', 5: 'SENEN', 6: 'SENEN' },
    crossM: 120 + 2 * STAIR_FLIGHT_M,
    via: 'CONCOURSE'
  },
  // C on floor 1, B on floor 3. Horizontal distance PLACEHOLDER (the in-station 100 m).
  'KCI-MRI': {
    byLine: { C: 'FLOOR_1', B: 'FLOOR_3' },
    crossM: PAID_ZONE_TRANSFER_WALK_M + 2 * STAIR_FLIGHT_M,
    via: 'CONCOURSE'
  }
}

/** Which zone of `stationId` a train on `lineCode` uses, or undefined when unknown. */
const zoneOf = (stationId: string, lineCode: string, platform: string | undefined): string | undefined => {
  const zones = STATION_ZONES[stationId]
  if (!zones) return undefined
  return zones.byLine?.[lineCode] ?? (platform === undefined ? undefined : zones.byPlatform?.[platform])
}

/** Key into `ResolveDeparturesOptions.platforms`; `prevStationId` for platforms that depend on it. */
export const platformKey = (stationId: string, lineCode: string, nextStationId: string, prevStationId?: string) =>
  `${stationId}:${lineCode}:${nextStationId}${prevStationId === undefined ? '' : `<${prevStationId}`}`

/** A train's platform: keyed by where it came from first, then by where it goes. */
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

/*
 * The in-station time a change takes, over and above any measured walk.
 *
 * Every interchange costs something the timetable does not record: off the
 * train, along the platform, and back to a door. `resolveDepartures` used to
 * charge nothing for it, so a change read as instantaneous — a rider could
 * "catch" a train departing the same second they alighted, and every journey
 * with a change came out short.
 *
 * Taken from the distances `plan.ts` already models rather than invented here:
 * PAID_ZONE_TRANSFER_WALK_M is the circulation a change inside one paid zone
 * costs, and GATED_TRANSFER_WALK_M adds the gate line on top. The search has
 * charged these as `concourseWalkM` since it shipped; this is the same
 * allowance finally reaching the clock.
 *
 * Applied as a FLOOR on a measured walk, never added to it. A surveyed 400m
 * transfer already includes the concourse it crosses, so adding the allowance
 * would bill the rider for it twice; the floor only catches the rows where the
 * measured figure is too small to be real — above all `distanceM = 0`, which in
 * this repo means UNMEASURED and never "no walk at all".
 */
const changeSecondsAt = (paceMs: number, gated: boolean) =>
  Math.max(
    walkSecondsAt(gated ? GATED_TRANSFER_WALK_M : PAID_ZONE_TRANSFER_WALK_M, paceMs),
    MIN_CHANGE_S
  )

/** The walk between two zones of a station, or undefined when they are the same or either is unknown. */
const zoneWalk = (stationId: string, from: string | undefined, to: string | undefined, changeS: number, paceMs: number): StationWalk | undefined => {
  if (from === undefined || to === undefined || from === to) return undefined
  const { crossM, via } = STATION_ZONES[stationId]!
  return { via, walkS: Math.max(changeS, walkSecondsAt(crossM, paceMs)) }
}

/**
 * `LegTiming.stationWalk` for a change with no train times to tell its platforms
 * by: only where the lines alone say it (Manggarai C to B).
 */
export function untimedStationWalk(stationId: string, fromLine: string, toLine: string, walking: WalkingPreference = 'AVERAGE'): StationWalk | undefined {
  const paceMs = WALK_PACE_MS[walking]
  return zoneWalk(stationId, zoneOf(stationId, fromLine, undefined), zoneOf(stationId, toLine, undefined), changeSecondsAt(paceMs, false), paceMs)
}

/**
 * Seconds a transfer leg takes, platform to platform: the measured walk, or the
 * in-station allowance where the measurement is too small to be real. `noTap`
 * stays inside the paid zone, so it skips the gate line the allowance includes.
 */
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
 * When one leg is boarded and left, or null when the timetable cannot say.
 *
 * Index-aligned with the journey's legs, so `timings[i]` describes `legs[i]`.
 * Null is the honest answer for a leg no trip covers, and — see below — for
 * every leg after one, because the clock is no longer known.
 *
 * Seconds since local midnight, and MAY EXCEED DAY_S on a journey that crosses
 * it. The caller converts to a wall clock; this package has no timezone.
 */
export interface LegTiming {
  departureS: number
  arrivalS: number
  /**
   * The boarded trip's time at every stop of the leg, index-aligned with its
   * `stationIds`: `[0]` is `departureS`, the last is `arrivalS`, and each stop
   * between takes the same alighting rule as the last (see alightTimeOf).
   */
  stopsS: number[]
  /** The trip boarded, for tracing back to the feed. Never parsed here. */
  tripId: string
  /**
   * The shortest change this rider can make into this leg: seconds from
   * alighting the previous timed ride to the earliest moment they can board
   * here, walks and in-station allowances included, at their own pace. Absent
   * on the first ride, which has no change before it.
   *
   * Published so a client choosing a later train on an earlier leg can tell
   * which of `upcoming` it still makes, by the engine's own rule rather than a
   * copy of it.
   */
  changeBeforeS?: number
  /** Where that vehicle is signed for, when the feed says. See Trip.headsign. */
  headsign?: string
  /** See LegDeparture.continuesAs. */
  continuesAs?: { stationId: string, tripId: string }
  /**
   * The line the boarded trip runs on. Usually the leg's own, but on a trunk
   * two lines share it can be the other one — see candidatePatterns.
   */
  lineCode: string
  /**
   * Nothing later on this line tonight goes from this boarding stop to this
   * alighting stop: miss it and the leg cannot be ridden until tomorrow.
   * Present only when true.
   */
  lastOfDay?: true
  /**
   * The trains a rider standing on this leg's platform can take, soonest
   * first: `[0]` is the one caught, the rest leave after it. Present only when
   * `upcomingPerLeg` asks for it.
   *
   * Anchored on the same clock the leg boarded on — after the walk and the
   * change from the leg before — so every entry is a train this rider can
   * actually make, and none of them moves the legs that follow.
   */
  upcoming?: LegDeparture[]
  /**
   * Trains that serve this leg but were due shortly BEFORE the one caught,
   * soonest first. Present only when `earlierWithinS` asks and one exists.
   *
   * Timetable facts about trains already due, offered because trains run
   * late: a rider who presses OTW at 09.32 can still be on the 09.30 that is
   * holding its doors. They never move the clock or the caught train. On a
   * later leg they reach back to what the previous leg's earliest listed
   * train connects to, so some are trains the caught connection cannot make;
   * a client tells them apart with `changeBeforeS`, as it does for `upcoming`.
   */
  earlier?: LegDeparture[]
  /**
   * Not from a timetable: an estimate `estimateUntimed` supplied for a leg no
   * trip covers (see estimateJourney). Only `departureS` and `arrivalS` mean
   * anything then; `stopsS` is empty and `tripId` is ''. `timeJourney` never
   * produces one, so a caller that only times never sees it.
   */
  estimated?: true
  /**
   * Boarded across a level crossing (see crossing.ts), and which way round the
   * rider makes it: over the tracks, or by the concourse because the crossing
   * will be shut. Present only on a leg behind one. `walkS` is that walk alone,
   * on top of `changeBeforeS`, which stops at the approach.
   */
  crossing?: { via: 'CROSSING' | 'CONCOURSE', walkS: number }
  /** The change into this leg goes across the station (STATION_ZONES). Absent when it is easy or unknown. */
  stationWalk?: StationWalk
}

/** One train that serves a leg's whole run, boarding to alighting. */
export interface LegDeparture {
  departureS: number
  arrivalS: number
  tripId: string
  /** The line the trip runs on, which on a shared trunk may not be the leg's. */
  lineCode: string
  headsign?: string
  /** The train changes number at `stationId` and runs on as `tripId`; riders stay on. */
  continuesAs?: { stationId: string, tripId: string }
  /**
   * The latest the previous timed ride can arrive and still make this train,
   * on the same scale as `arrivalS`. Present only behind a level crossing,
   * where a fixed `changeBeforeS` cannot say it: whether the crossing is open
   * depends on the clock, not just the walk. Arriving earlier always makes it.
   */
  connectByS?: number
}

export interface ResolveDeparturesOptions {
  /** When the rider sets off, in seconds since local midnight. */
  departureS: number
  /**
   * Days to consider, as the same bitmask the trips carry. The engine never
   * interprets the bits; apps/api decides which one means Saturday.
   */
  dayMask: number
  /**
   * How fast this rider crosses a station, which decides which connections they
   * make. Optional, defaulting to AVERAGE, so every existing caller keeps the
   * timings it had.
   *
   * The same preference `weightsForWalking` takes, and the only place in the
   * engine where it means a SPEED rather than a ranking — see WALK_PACE_MS.
   */
  walking?: WalkingPreference
  /**
   * Lines behind their own fare gates at stations they share with other lines.
   * A change onto or off one of them at the same station crosses a gate line
   * even though no transfer leg is walked, so it takes the gated allowance.
   * Line codes only, like every other line set the engine takes.
   */
  gatedLines?: ReadonlySet<string>
  /**
   * How many trains to list per timed leg in `LegTiming.upcoming`, the caught
   * one included. Absent or below two lists nothing, so the field only appears
   * for a caller that asked.
   */
  upcomingPerLeg?: number
  /**
   * How far before the rider's clock at the first boarding to list trains in
   * `LegTiming.earlier`, in seconds. Absent or 0 lists nothing.
   */
  earlierWithinS?: number
  /**
   * For a ride leg no trip covers, an estimate of the wait at its boarding stop
   * and the ride, given the moment the rider is standing there. Absent, or
   * returning null, keeps the honest default: the leg and every leg after it
   * are untimed. Only estimateJourney passes it.
   */
  estimateUntimed?: (leg: Extract<RouteLeg, { type: 'RIDE' }>, atS: number) => { waitS: number, rideS: number } | null
  /**
   * The platform a train uses, keyed by `platformKey(station, line, next stop[, previous stop])`.
   * Field data, so most stations are absent; absent never means "different".
   */
  platforms?: ReadonlyMap<string, string>
}

/*
 * Can this pattern carry the whole leg, and where does it board?
 *
 * A leg is a run of hops the search merged because they share a line code
 * (see materialise.ts) — which is not the same as sharing a VEHICLE. The
 * pattern has to serve every stop of that run, in order and consecutively, or
 * the "trip" this would report is really two, and its departure time would be a
 * promise about a train the rider is not on.
 *
 * Returns the boarding index, or -1.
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

/*
 * Every pattern a rider on this leg could board.
 *
 * Not only the leg's own line. The search names ONE line per leg, but where
 * lines share a trunk any of them carries the rider the same way: Setiabudi to
 * Dukuh Atas is ridden on a Cibubur train exactly as on a Bekasi one, and
 * looking only at the named line hid every other train (the 18:45 CB left
 * before the 18:49 BK and was never offered). boardingIndexFor still requires
 * the pattern to serve the leg's stops in order and back to back, so a train
 * that branches off before the alighting stop is refused as before.
 *
 * Keyed on the boarding STOP, and station ids are operator-scoped, so this
 * never crosses to another operator. Separately gated lines never swap in or
 * out: KA Bandara shares KCI track but not its gates or its fare, so a leg on
 * one is not ridden on the other.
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

/*
 * Trains that change number partway along the leg and carry on (Full Racket at
 * Kampung Bandan), as one pattern over exactly the leg's stops. Built per leg,
 * never stored: a joined run can pass a station twice round a loop, which a
 * stored pattern's stopIndex cannot hold, while the leg's own stops never repeat.
 *
 * Each joined trip keeps the first trip's id (what the rider boards), the second
 * trip's headsign (where the train really goes), and the hand-over in
 * `continuesAs`. No change time is charged: nobody gets off.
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

/*
 * The time a rider is actually off the vehicle at `index`.
 *
 * `arrivalsS` where the feed records a real per-stop arrival, the departure
 * otherwise. KCI stores the TERMINUS arrival on every row of a trip, so the
 * generator drops those rather than let them read as per-stop times — and the
 * departure from the alighting stop is then the honest figure. Never subtract
 * one from the other to invent a dwell that was never measured.
 */
const alightTimeOf = (trip: Trip, index: number) =>
  trip.arrivalsS?.[index] ?? trip.departuresS[index]!

/*
 * Riding `trip` over a leg that boards at `boardIndex` on its pattern.
 *
 * The one place a trip becomes a departure, so the train caught and the list
 * beside it can never disagree about when either leaves or arrives.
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

/*
 * The first `limit` trains that serve the whole leg from `afterS`, across every
 * pattern a rider on it could board, soonest first.
 *
 * Up to `limit` from each pattern before merging, because the soonest overall
 * can all come from one of them. Deduplicated by trip: a full run and a
 * short-turn of one line can both resolve to the same vehicle, and that is one
 * train on the platform, not two.
 *
 * Past `limit`, the list runs on until it holds `limit` trains leaving at or
 * after `untilS`: the moment a rider on the previous leg's LAST listed train
 * reaches this platform. Four trains from the caught one is not enough on a
 * later leg once an earlier one can be picked later. From Cakung the 19.41 C
 * reached Dukuh Atas after the LRT list's own 19.57 ended, and read as having
 * no onward train at all while the line ran until 22.00. And one train past
 * `untilS` is not enough either: the web row shows only the trains a pick can
 * make, so whichever train is picked on the leg before, there must be `limit`
 * of them. UPCOMING_CAP_FACTOR bounds it on a trunk running every few minutes.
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
      // Behind a crossing a train leaving after the rider can still be one they cannot reach.
      const cutoff = gate?.cutoffOf(trip, board)
      if (cutoff && afterS > cutoff.cutoffS) continue
      const departure: LegDeparture = withConnectBy(departureOn(trip, pattern.lineCode, board, leg.stationIds.length), cutoff, gate)
      found.push(departure)
      if (departure.departureS >= untilS) pastUntil++
      if (++taken >= cap || (taken >= limit && pastUntil >= limit)) break
    }
  }
  /*
   * Stable, so on a tie the earlier-listed pattern wins exactly as it does in
   * the boarding scan, which keeps `[0]` the train resolveDepartures caught.
   */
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

/*
 * A leg boarded across a level crossing: each train's cutoff, and how far the
 * rider's clock at the crossing approach sits after the previous ride's
 * arrival, to restate a cutoff on that ride's scale for `connectByS`.
 */
interface CrossingGate {
  cutoffOf: (trip: Trip, boardIndex: number) => CrossingCutoff
  /** Null when no timed ride came before, so there is no arrival to restate it against. */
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

/** How far past `upcomingPerLeg` a later leg's list may run to reach `untilS`, as a multiple of it. */
const UPCOMING_CAP_FACTOR = 4

/*
 * The trains that serve the whole leg leaving in `[fromS, beforeS)`, soonest
 * first, across every pattern a rider on it could board. Deduplicated by trip
 * for the same reason upcomingDepartures is.
 */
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

/**
 * Put clock times on a journey's legs, as far as the timetable honestly reaches.
 *
 * Walks the legs in order, carrying a running clock: board the first trip on a
 * covering pattern at or after it, ride to the alighting stop, and cross a
 * transfer at walking pace.
 *
 * The moment a ride leg cannot be timed, the clock stops being known — a rider
 * whose second leg has no timetable has no idea when they reach the third — so
 * every later leg is null too. Returning a plausible time there would be
 * inventing one, which is the single thing this file must not do.
 */
export function resolveDepartures(
  legs: readonly RouteLeg[],
  trips: TripIndex,
  { departureS, dayMask, walking = 'AVERAGE', gatedLines, upcomingPerLeg = 1, earlierWithinS = 0, estimateUntimed, platforms }: ResolveDeparturesOptions
): (LegTiming | null)[] {
  const timings: (LegTiming | null)[] = []
  let clockS: number | null = departureS
  const paceMs = WALK_PACE_MS[walking]
  /*
   * Whether the leg just handled was a ride, so the next ride knows it is a
   * CHANGE rather than the start of the journey. Boarding the first vehicle
   * costs no change time — the rider is already standing on the platform.
   */
  let rodePrevious = false
  let previousLine: string | null = null
  // When the last timed ride arrived, for publishing the change into the next.
  let lastArrivalS: number | null = null
  // When the last train listed on that ride arrives, so this leg lists far enough.
  let lastListedArrivalS: number | null = null
  // When the earliest train listed on that ride arrives, earlier ones included,
  // so this leg's `earlier` reaches back far enough to connect from it.
  let earliestListedArrivalS: number | null = null
  // The level crossing the last transfer landed the rider in front of, for the next ride only.
  let crossingAhead: LevelCrossing | null = null
  // The station zone the last timed ride arrived in, when known (STATION_ZONES).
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

    /*
     * Two rides with no transfer between them is a change of vehicle at one
     * station — a different line off the same platform, or a service break
     * where the line code carries on but the train does not. `hopsToLegs` emits
     * no TRANSFER leg for either, so this is the only place that time can be
     * charged, and without it the rider "catches" a train leaving the instant
     * they step off the last one.
     */
    let stationWalk: StationWalk | undefined
    if (rodePrevious) {
      const change = changeSecondsAt(paceMs, crossesGate)
      // Changing zones costs the walk across the station, if longer.
      const station = leg.stationIds[0]!
      const boardZone = zoneOf(station, leg.lineCode, platformOf(platforms, station, leg.lineCode, leg.stationIds[1]))
      stationWalk = zoneWalk(station, arrivedZone, boardZone, change, paceMs)
      clockS += stationWalk?.walkS ?? change
    }
    // A plain number for the closures below, which TypeScript cannot narrow the loop's `clockS` into.
    const readyS: number = clockS

    /*
     * Boarding across a level crossing: a train is caught when the rider's
     * clock at the approach is no later than its cutoff, not merely when it
     * leaves after them. See crossing.ts.
     */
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
      /*
       * Earliest departure wins across patterns. A stop is often served by a
       * full run and a short-turn of the same line, and the rider takes
       * whichever comes first that goes far enough — `boardingIndexFor` has
       * already established both go far enough.
       */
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
      // An estimate has no earlier trains to connect from.
      earliestListedArrivalS = alightS
      rodePrevious = true
      continue
    }

    const { trip, pattern, boardIndex, departure, cutoff } = best
    // Platforms are keyed on where the train goes next, as the platform table is.
    const alightAt = leg.stationIds.at(-1)!
    const trainNext = pattern.stationIds[boardIndex + leg.stationIds.length]
    arrivedZone = zoneOf(alightAt, departure.lineCode,
      platformOf(platforms, alightAt, departure.lineCode, trainNext, leg.stationIds.at(-2)))
    /*
     * The previous leg's last listed train, plus the same change this leg was
     * boarded after. Nothing before the first ride, which has no list to cover.
     */
    const untilS: number = lastListedArrivalS === null || lastArrivalS === null
      ? Number.NEGATIVE_INFINITY
      : lastListedArrivalS + (clockS - lastArrivalS)
    const upcoming: LegDeparture[] | undefined = upcomingPerLeg > 1
      ? upcomingDepartures(trips, leg, clockS, dayMask, gatedLines, upcomingPerLeg, untilS, gate)
      : undefined
    /*
     * From the rider's clock less the window on the first ride; on a later one,
     * from the previous leg's earliest listed train plus the same change this
     * leg was boarded after, mirroring how `untilS` extends the end. Everything
     * before the clock is earlier than the caught train, which is the first at
     * or after it.
     *
     * Behind a level crossing it runs up to the caught train instead: a train
     * leaving after the rider reaches the crossing, but shut out by it, is still
     * on the platform, and staff at the crossing do sometimes wave people
     * through. It is listed as earlier, never caught, and its `connectByS` says
     * the timetable would not make it.
     */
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

/*
 * Where the night ends, for deciding whether a departure is "later tonight".
 *
 * A trip that crosses midnight stores its later stops past DAY_S, but one that
 * STARTS after midnight is stored as-is: a 00.13 departure is 780, not 87180.
 * Compared raw, it reads as this morning and a 23.50 boarding looks like the
 * last train when one more is coming. Times before this read as the night
 * before instead. 03.00 clears both the latest last train (01.07) and the
 * earliest first one (03.47) on this network; the web app's service-day
 * rollover uses the same hour.
 */
const NIGHT_END_S = 3 * 3600
const nightTime = (s: number) => (s < NIGHT_END_S ? s + DAY_S : s)

/*
 * Is there a later trip tonight that serves this leg?
 *
 * The same candidates the boarding scan considers, which is what makes "last"
 * honest: every pattern on any line sharing the run that goes far enough, on
 * the same days. A later short-turn that stops before the rider's alighting station
 * does not count, because boardingIndexFor already refuses it.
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

/**
 * When the journey ends, or null unless every ride leg was timed.
 *
 * All-or-nothing on purpose. A total that skipped an untimed leg would be an
 * arrival time for a journey nobody can promise, and it would read as more
 * certain than the legs it was built from — the same reason a leg after an
 * untimed one reports nothing.
 */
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

/** A journey's estimated arrival, and how long each estimated leg rides. */
export interface JourneyEstimate {
  arrivalS: number
  /** Index-aligned with the legs: seconds boarding to alighting on estimated legs, null elsewhere. */
  rideS: (number | null)[]
}

/**
 * When a journey probably arrives, timing what the timetable covers and asking
 * `estimateUntimed` for the rest (in practice TransJakarta, which has none).
 *
 * Kept apart from resolveDepartures' callers on purpose: these numbers are
 * estimates and must never be stamped onto legs as times. Null when any ride
 * leg stays untimed (no trip and no estimate, or a later train the estimated
 * clock misses), and when nothing was estimated at all — then the timetable
 * alone already answers and journeyArrivalS is the fact to use.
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

/** Seconds since local midnight as a same-day offset, for display. */
export const clockOf = (seconds: number) => ((seconds % DAY_S) + DAY_S) % DAY_S
