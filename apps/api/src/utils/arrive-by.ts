/** Time an answer backwards from a deadline. Run on every response, never before the KV write. */

import { transferSeconds, type RouteLeg, type Tsundere, type WalkingPreference } from '@commute/tsundere'
import type { FareJourney, FareLegDeparture, TripResult } from '@commute/schemas'
import { OPERATORS, type FareContext, type PaymentMethod } from '@commute/constants'
import { atSecondsOfDay, calculateSegmentFare, secondsSinceLocalMidnight, wibIsoString } from 'utils/fare'
import {
  clockOnce, dayMaskFor, departureOf, dropRepeatedRows, GATED_LINE_CODES, hasTjRide, LOOP_WINDOW_S, MORE_WINDOW_S, relabel,
  routeKeyOf, SERVICE_DAY_START_S, SPLIT_MIN_GAIN_S, splitRoute, timeOnce, toRouteLegs, withCarPositions, withEstimate,
  type EstimateOptions, type TimedJourney
} from 'utils/journey-times'

const HOUR_S = 3600

/** Search this long before the deadline, inside hours when every line runs. */
const SEARCH_BEFORE_S = HOUR_S
const SEARCH_FROM_S = 6 * HOUR_S
const SEARCH_UNTIL_S = 21 * HOUR_S

/** Earlier trains to offer besides the latest. */
const MAX_EARLIER = 3

/** How much before the first train to try setting off, for one behind a level crossing. */
const CROSSING_LEAD_S = 10 * 60

/** Null when missing or invalid. */
export function parseArriveBy(raw?: string): Date | null {
  const parsed = raw ? new Date(raw) : null
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null
}

/** The moment to search and price at. Always on the deadline's service day, which ends at 03:00. */
export function arriveByContext(deadline: Date, paymentMethod: PaymentMethod): FareContext {
  const clockS = secondsSinceLocalMidnight(deadline)
  const deadlineS = clockS < SERVICE_DAY_START_S ? clockS + 24 * HOUR_S : clockS
  const atS = Math.min(Math.max(deadlineS - SEARCH_BEFORE_S, SEARCH_FROM_S), SEARCH_UNTIL_S)
  return { paymentMethod, departureAt: atSecondsOfDay(deadline, atS - (deadlineS - clockS)) }
}

const walkS = (legs: readonly RouteLeg[], walking?: WalkingPreference) =>
  legs.reduce((sum, leg) => sum + (leg.type === 'TRANSFER' ? transferSeconds(leg, walking) : 0), 0)

/** The latest boardings that make it, latest first. When none does, the day's first train, marked late. */
function boardingsBefore(
  journey: FareJourney,
  router: Tsundere,
  context: FareContext,
  deadlineS: number,
  walking?: WalkingPreference
): { boardings: TimedJourney[], late: boolean, arriveS: number } {
  const route = toRouteLegs(journey.legs)
  const firstRide = route.legs.findIndex(leg => leg.type === 'RIDE')
  const first = route.legs[firstRide]
  if (first?.type !== 'RIDE') return { boardings: [], late: false, arriveS: deadlineS }
  const lastRide = route.legs.findLastIndex(leg => leg.type === 'RIDE')
  const leadS = walkS(route.legs.slice(0, firstRide), walking)
  // `arrivalS` is when the last train arrives, so leave room for the walk after it.
  const arriveS = deadlineS - walkS(route.legs.slice(lastRide + 1), walking)

  /** When to set off for the train at `departureS`, and the arrival. Earlier when a crossing asks for it. */
  const board = (departureS: number): { startS: number, arrivalS: number } | null => {
    for (let extraS = 0; extraS <= CROSSING_LEAD_S; extraS += 60) {
      const startS = departureS - leadS - extraS
      const timed = clockOnce(route, router, context, startS, walking)
      if (!timed || timed.departureS < departureS || timed.arrivalS === null) return null
      if (timed.departureS === departureS) return { startS, arrivalS: timed.arrivalS }
    }
    return null
  }

  const trains = router.departuresBetween(first, {
    fromS: SERVICE_DAY_START_S,
    beforeS: arriveS,
    dayMask: dayMaskFor(context.departureAt),
    gatedLines: GATED_LINE_CODES
  })
  const boardings: TimedJourney[] = []
  for (const { departureS } of trains.reverse()) {
    const latest = boardings[0]
    if (latest && (boardings.length > MAX_EARLIER || departureS < latest.departureS - MORE_WINDOW_S)) break
    const previous = boardings.at(-1)
    if (previous?.departureS === departureS) continue
    const found = board(departureS)
    if (found === null || found.arrivalS > arriveS) continue
    // Drop one that leaves earlier but arrives no sooner.
    if (previous && found.arrivalS >= previous.arrivalS!) continue
    boardings.push(timeOnce(journey, route, router, context, found.startS, walking)!)
  }
  if (boardings.length > 0) return { boardings, late: false, arriveS }

  const opening = timeOnce(journey, route, router, context, SERVICE_DAY_START_S, walking)
  return { boardings: opening && opening.arrivalS !== null ? [opening] : [], late: true, arriveS }
}

/**
 * List on each ride only trains that make it: the offered boardings on the first ride, arrivals by
 * the deadline on the last. Clients work out what connects in between.
 */
function withSafeTrains(boardings: readonly TimedJourney[], arriveBy: string): FareJourney {
  const { journey } = boardings[0]!
  const firstRide = journey.legs.findIndex(leg => leg.type === 'RIDE')
  const lastRide = journey.legs.findLastIndex(leg => leg.type === 'RIDE')
  const offered = new Set(boardings.map(({ journey }) => {
    const ride = journey.legs[firstRide]!
    return ride.type === 'RIDE' ? ride.tripId : undefined
  }))
  const legs = journey.legs.map((leg, index) => {
    if (leg.type !== 'RIDE' || !leg.upcomingDepartures) return leg
    const trains = new Map<string, FareLegDeparture>()
    for (const boarding of boardings) {
      const same = boarding.journey.legs[index]!
      if (same.type === 'RIDE') same.upcomingDepartures?.forEach(train => trains.set(train.tripId, train))
    }
    const upcoming = [...trains.values()]
      .filter(train => (index !== lastRide || train.arrivalAt <= arriveBy) && (index !== firstRide || offered.has(train.tripId)))
      .sort((a, b) => a.departureAt.localeCompare(b.departureAt))
    const earliest = boardings.at(-1)!.journey.legs[index]!
    const listed = { ...leg, upcomingDepartures: upcoming }
    delete listed.earlierDepartures
    if (earliest.type === 'RIDE' && earliest.earlierDepartures) listed.earlierDepartures = earliest.earlierDepartures
    return listed
  })
  return { ...journey, legs }
}

/** Price each LRT Jabodebek segment at its own boarding. Its rush-hour cap is the only fare that moves within a day. */
function withBoardingFares(journey: FareJourney, context: FareContext): FareJourney {
  let extra = 0
  const segments = journey.segments.map((segment) => {
    const ride = journey.legs.find(leg => leg.type === 'RIDE' && leg.operator === segment.operator && leg.from.id === segment.from.id)
    if (segment.operator !== OPERATORS.LRTJBDB.code || segment.fare === null || ride?.type !== 'RIDE' || !ride.departureAt) return segment
    const fare = calculateSegmentFare({
      operator: segment.operator,
      lineCode: '',
      distanceM: 0,
      fromStationCode: segment.from.id.slice(segment.operator.length + 1),
      toStationCode: segment.to.id.slice(segment.operator.length + 1)
    }, { ...context, departureAt: new Date(ride.departureAt) })
    if (fare === null || fare === segment.fare) return segment
    extra += fare - segment.fare
    return { ...segment, fare }
  })
  return extra === 0 ? journey : { ...journey, segments, totalFare: journey.totalFare === null ? null : journey.totalFare + extra }
}

interface Row {
  journey: FareJourney
  /** Null when untimed. */
  departureS: number | null
  arrivalS: number | null
  late: boolean
  /** A same-line change that stands in for a ride no single train covers. */
  loop?: true
}

/**
 * The counterpart of `retimeTrips`: each rail route on its latest train that arrives by `deadline`,
 * with earlier ones in `moreDepartures`. Journeys with TransJakarta get no clock times.
 */
export function arriveByTrips(
  result: TripResult,
  router: Tsundere,
  context: FareContext,
  deadline: Date,
  walking?: WalkingPreference,
  estimates?: EstimateOptions
): TripResult {
  const deadlineS = (deadline.getTime() - atSecondsOfDay(context.departureAt, 0).getTime()) / 1000
  const atS = secondsSinceLocalMidnight(context.departureAt)

  const rowOf = (journey: FareJourney): Row => {
    const { boardings, late, arriveS } = boardingsBefore(journey, router, context, deadlineS, walking)
    const [latest, ...earlier] = boardings
    if (!latest) return { journey, departureS: null, arrivalS: null, late: false }
    const listed = late ? latest.journey : withSafeTrains(boardings, wibIsoString(atSecondsOfDay(context.departureAt, arriveS)))
    return {
      journey: withCarPositions({
        ...withBoardingFares(listed, context),
        ...(earlier.length === 0 ? {} : { moreDepartures: earlier.map(boarding => departureOf(boarding, context)) }),
        ...(late ? { late: true as const } : {})
      }),
      departureS: latest.departureS,
      arrivalS: latest.arrivalS,
      late
    }
  }

  const rows: Row[] = []
  const splits: Row[] = []
  const uncovered: Row[] = []
  for (const journey of result.journeys) {
    if (hasTjRide(journey)) {
      rows.push({ journey: busEstimate(journey, router, context, atS, walking, estimates), departureS: null, arrivalS: null, late: false })
      continue
    }
    const row = rowOf(journey)
    // A walk needs no train.
    if (!journey.legs.some(leg => leg.type === 'RIDE')) {
      rows.push(row)
      continue
    }
    if (row.departureS !== null) rows.push(row)
    const card = splitRoute(journey, router, context, row.departureS !== null && !row.late ? row.departureS + 60 : atS, walking)
    const split = card ? rowOf(card) : null
    if (row.departureS === null) {
      if (split && split.departureS !== null) rows.push({ ...split, loop: true })
      else uncovered.push(row)
    } else if (split && split.departureS !== null && !split.late
      && (row.late || split.departureS >= row.departureS + SPLIT_MIN_GAIN_S)) {
      splits.push(split)
    }
  }

  // Keep a split only when no other card leaves as late with as few boardings.
  const seen = new Set(rows.map(row => routeKeyOf(row.journey)))
  for (const split of splits) {
    const key = routeKeyOf(split.journey)
    if (seen.has(key) || [...rows, ...splits].some(other => other !== split && !other.late && other.departureS !== null
      && other.departureS >= split.departureS! && other.journey.boardings <= split.journey.boardings
      && !(splits.includes(other) && routeKeyOf(other.journey) === key))) continue
    seen.add(key)
    rows.push(split)
  }

  const latestS = Math.max(...rows.filter(row => !row.late && row.departureS !== null).map(row => row.departureS!))
  const kept = rows.filter(row => !row.loop || row.late || row.departureS! >= latestS - LOOP_WINDOW_S)

  const onTime = kept.filter(row => row.departureS !== null && !row.late)
    .sort((a, b) => b.departureS! - a.departureS! || a.arrivalS! - b.arrivalS!)
  const late = kept.filter(row => row.late).sort((a, b) => a.arrivalS! - b.arrivalS!)
  const untimed = kept.filter(row => row.departureS === null)
  const ordered = [...onTime, ...late, ...untimed]
  return {
    ...result,
    journeys: relabel(dropRepeatedRows((ordered.length > 0 ? ordered : uncovered).map(row => row.journey))),
    arriveBy: wibIsoString(deadline)
  }
}

/** Attach the estimate only. A bus has no timetable to work back from. */
function busEstimate(
  journey: FareJourney,
  router: Tsundere,
  context: FareContext,
  atS: number,
  walking?: WalkingPreference,
  estimates?: EstimateOptions
): FareJourney {
  if (!estimates || estimates.mode === 'off') return journey
  // Time a train ahead of the bus, so the estimate counts from boarding it.
  const timed = timeOnce(journey, toRouteLegs(journey.legs), router, context, atS, walking)?.journey ?? journey
  const { estimate } = withEstimate(timed, router, context, walking, estimates).journey
  return estimate ? { ...journey, estimate } : journey
}
