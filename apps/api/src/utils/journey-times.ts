/** Add clock times and estimates to a finished answer. Run on every response, never before the KV write. */

import { platformKey, type ChangeHint, type JourneyEstimate, type LegDeparture, type LegTiming, type RouteLeg, type Tsundere, type WalkingPreference } from '@commute/tsundere'
import type { FareJourney, FareJourneyDeparture, FareResultLeg, TripResult } from '@commute/schemas'
import { atSecondsOfDay, isCutiBersama, serviceDay, secondsSinceLocalMidnight, wibIsoString } from 'utils/fare'
import { DAY_MASK, DAY_MASK_CUTI_BERSAMA } from 'db/schemas/schedules'
import { PLATFORM_CODES, SEPARATELY_GATED_LINES, type FareContext } from '@commute/constants'
import { lineCodeOf } from 'utils/ids'
import { hopsOf } from 'utils/merge-walks'
import type { NotedRideLeg } from 'utils/journey-notes'
import type { RuntimesMode } from 'utils/observedFlag'
import { budgetTjLeg, estimateTjLeg, type RuntimeStatistic, type TjBudgetInputs, type TjEstimateInputs } from 'utils/observedRuntimes'
import { carPositionAt, isUsefulMask } from 'utils/car-position'

/** The day mask for the rider's day. */
export const dayMaskFor = (at: Date): number => isCutiBersama(at) ? DAY_MASK_CUTI_BERSAMA : DAY_MASK[serviceDay(at)]

/** The engine uses bare codes, SEPARATELY_GATED_LINES `operator:code`. */
export const GATED_LINE_CODES: ReadonlySet<string> = new Set([...SEPARATELY_GATED_LINES].map(key => key.split(':')[1]!))

/** PLATFORM_CODES by full station ids. */
const PLATFORMS: ReadonlyMap<string, string> = new Map(Object.entries(PLATFORM_CODES).map(([key, platform]) => {
  const [stationId, lineCode, hops] = key.split(':') as [string, string, string]
  const operator = stationId.slice(0, stationId.indexOf('-'))
  const [nextCode, prevCode] = hops.split('<') as [string, string | undefined]
  return [platformKey(stationId, lineCode, `${operator}-${nextCode}`, prevCode === undefined ? undefined : `${operator}-${prevCode}`), platform]
}))

// Rebuild engine legs from the response, so the cache holds nothing request-specific.
/** Engine legs, and where each wire leg landed. */
export interface EngineRoute {
  legs: RouteLeg[]
  /** The engine leg each wire leg became; its first hop for a merged walk. */
  engineIndexOf: number[]
}

export function toRouteLegs(legs: readonly FareResultLeg[]): EngineRoute {
  const route: EngineRoute = { legs: [], engineIndexOf: [] }
  for (const leg of legs) {
    route.engineIndexOf.push(route.legs.length)
    if (leg.type === 'RIDE') {
      route.legs.push({
        type: 'RIDE',
        // The engine wants the bare code.
        lineCode: lineCodeOf(leg.line),
        operator: leg.operator,
        fromStationId: leg.from.id,
        toStationId: leg.to.id,
        stationIds: leg.stops.map(s => s.id),
        distanceM: leg.distanceM
      })
      continue
    }
    // Time a merged walk hop by hop, so each pays the change floor.
    for (const distanceM of hopsOf(leg) ?? [leg.distanceM]) {
      route.legs.push({ type: 'TRANSFER', fromStationId: leg.from.id, toStationId: leg.to.id, distanceM, noTap: false })
    }
  }
  return route
}

/** How far ahead to list a route's other boardings, and how many. */
export const MORE_WINDOW_S = 3600
const MAX_MORE_DEPARTURES = 8

/** Trains per timed leg, the caught one included. */
const DEPARTURES_PER_LEG = 4

/** How far back to list trains already due; they often run late. */
const EARLIER_WITHIN_S = 5 * 60

/** When a journey boards and arrives, without building the answer. */
export function clockOnce(
  route: EngineRoute,
  router: Tsundere,
  context: FareContext,
  afterS: number,
  walking?: WalkingPreference
): { departureS: number, arrivalS: number | null } | null {
  const timings = router.timeJourney(route.legs, {
    departureS: afterS,
    dayMask: dayMaskFor(context.departureAt),
    gatedLines: GATED_LINE_CODES,
    platforms: PLATFORMS,
    ...(walking === undefined ? {} : { walking })
  })
  const first = timings.find(t => t)
  return first ? { departureS: first.departureS, arrivalS: router.journeyArrival(route.legs, timings) } : null
}

/** A journey timed for one boarding. */
export interface TimedJourney {
  journey: FareJourney
  departureS: number
  arrivalS: number | null
  tripId: string
}

/** Time a journey for one boarding. Null when nothing runs. */
export function timeOnce(
  journey: FareJourney,
  route: EngineRoute,
  router: Tsundere,
  context: FareContext,
  afterS: number,
  walking?: WalkingPreference
): TimedJourney | null {
  const timings = router.timeJourney(route.legs, {
    departureS: afterS,
    dayMask: dayMaskFor(context.departureAt),
    gatedLines: GATED_LINE_CODES,
    platforms: PLATFORMS,
    upcomingPerLeg: DEPARTURES_PER_LEG,
    earlierWithinS: EARLIER_WITHIN_S,
    ...(walking === undefined ? {} : { walking })
  })
  const stamp = (seconds: number) => wibIsoString(atSecondsOfDay(context.departureAt, seconds))

  const legs = journey.legs.map((leg, index): FareResultLeg => {
    const timing: LegTiming | null = timings[route.engineIndexOf[index]!] ?? null
    if (leg.type !== 'RIDE' || !timing) return leg
    // Prefer the train's own headsign over the derived one. Never cache it.
    // The line of the train caught; shared trunks board whichever comes first.
    const prefix = leg.line.slice(0, leg.line.indexOf(':') + 1)
    const boardedLine = timing.lineCode === undefined ? leg.line : `${prefix}${timing.lineCode}`
    const toWire = (departure: LegDeparture) => ({
      departureAt: stamp(departure.departureS),
      arrivalAt: stamp(departure.arrivalS),
      tripId: departure.tripId,
      line: `${prefix}${departure.lineCode}`,
      ...(departure.headsign === undefined ? {} : { headsign: departure.headsign }),
      ...(departure.connectByS === undefined ? {} : { connectBy: stamp(departure.connectByS) })
    })
    const upcoming = timing.upcoming?.map(toWire)
    const earlier = timing.earlier?.map(toWire)
    return {
      ...leg,
      ...(boardedLine === leg.line ? {} : { line: boardedLine }),
      departureAt: stamp(timing.departureS),
      arrivalAt: stamp(timing.arrivalS),
      // Belongs to the train caught.
      stopTimes: timing.stopsS.map(stamp),
      tripId: timing.tripId,
      // The engine's change allowance, so clients re-time by the same rule.
      ...(timing.changeBeforeS === undefined ? {} : { minChangeS: timing.changeBeforeS }),
      ...(timing.headsign === undefined ? {} : { headsign: timing.headsign }),
      ...continuesAsOf(leg, timing.continuesAs),
      // Depends on the train caught.
      ...(timing.lastOfDay ? { lastService: true as const } : {}),
      // Depends on the clock.
      ...(timing.crossing ? { crossingVia: timing.crossing.via } : {}),
      ...(timing.crossing && (leg as NotedRideLeg).segment !== undefined ? { crossingWalkS: timing.crossing.walkS } : {}),
      ...(timing.stationWalk && (leg as NotedRideLeg).segment !== undefined ? { stationWalk: timing.stationWalk } : {}),
      ...(upcoming === undefined ? {} : { upcomingDepartures: upcoming }),
      ...(earlier === undefined ? {} : { earlierDepartures: earlier })
    }
  })

  const arrivalS = router.journeyArrival(route.legs, timings)
  const timed = { ...journey, legs, ...(arrivalS === null ? {} : { arrivalAt: stamp(arrivalS) }) }

  const first = timings.find(t => t)
  return first ? { journey: timed, departureS: first.departureS, arrivalS, tripId: first.tripId } : null
}

/** A route on its best boarding, with later ones in `moreDepartures`. Untimed routes come back unchanged. */
function boardingsOf(
  journey: FareJourney,
  router: Tsundere,
  context: FareContext,
  walking?: WalkingPreference
): FareJourney {
  const route = toRouteLegs(journey.legs)
  const boardings: TimedJourney[] = []
  const seenTrips = new Set<string>()
  const atS = secondsSinceLocalMidnight(context.departureAt)
  let afterS = atS

  while (boardings.length <= MAX_MORE_DEPARTURES) {
    const timed = timeOnce(journey, route, router, context, afterS, walking)
    // No timetable, or service is over.
    if (!timed) break
    // Always offer the first boarding, however far off.
    if (boardings.length > 0 && timed.departureS >= atS + MORE_WINDOW_S) break
    // Two patterns can be the same train; offer it once.
    if (!seenTrips.has(timed.tripId)) {
      seenTrips.add(timed.tripId)
      boardings.push(timed)
    }
    afterS = timed.departureS + 60
  }

  /** Drop boardings that leave earlier but arrive no sooner. Keep the first: it always leads the card. */
  const offered = boardings.filter((boarding, i) => i === 0
    || boarding.arrivalS === null
    || !boardings.slice(i + 1).some(later => later.arrivalS !== null && later.arrivalS <= boarding.arrivalS!))

  const [row, ...more] = offered
  if (row) {
    return more.length === 0
      ? row.journey
      : { ...row.journey, moreDepartures: more.map(boarding => departureOf(boarding, context)) }
  }

  // Try the next service day, to tell a closed route from an untimed one.
  const tomorrow = nextServiceDay(context)
  const resumes = timeOnce(journey, route, router, tomorrow, SERVICE_DAY_START_S, walking)
  return resumes
    ? { ...journey, resumesAt: wibIsoString(atSecondsOfDay(tomorrow.departureAt, resumes.departureS)) }
    : journey
}

/**
 * Same-line changes as extra cards, when they gain SPLIT_MIN_GAIN_S or replace an untimed rail
 * card. Skips journeys with TJ. See docs/same-line-changes.md.
 */
export const SPLIT_MIN_GAIN_S = 5 * 60
export const LOOP_WINDOW_S = 20 * 60

export const hasTjRide = (journey: FareJourney) => journey.legs.some(l => l.type === 'RIDE' && l.operator === 'TJ')

/** Two boardings of one route share this. */
export const routeKeyOf = (j: FareJourney) => j.legs
  .map(l => (l.type === 'RIDE' ? `${l.operator}:${l.from.id}>${l.to.id}` : `~${l.to.id}`))
  .join('|')

const arrivalMs = (j: FareJourney): number | null => (j.arrivalAt === undefined ? null : Date.parse(j.arrivalAt))

/** Counts later boardings too. */
function earliestArrivalMs(j: FareJourney): number | null {
  const all = [j.arrivalAt, ...(j.moreDepartures ?? []).map(d => d.arrivalAt)]
    .filter((a): a is string => a !== undefined)
    .map(a => Date.parse(a))
  return all.length === 0 ? null : Math.min(...all)
}

/** A ride without times or `resumesAt`. */
const isUntimedRail = (j: FareJourney) =>
  j.arrivalAt === undefined && j.resumesAt === undefined
  && j.legs.some(l => l.type === 'RIDE' && l.departureAt === undefined)

/** The number change on this leg, named as the leg does. */
function continuesAsOf(leg: FareResultLeg, continuesAs: LegTiming['continuesAs']) {
  if (!continuesAs || leg.type !== 'RIDE') return {}
  const station = leg.stops.find(stop => stop.id === continuesAs.stationId)
  return station ? { continuesAs: { tripId: continuesAs.tripId, station } } : {}
}

/**
 * The wire version of `splitLegsAt`. Drop `serviceLines`; platform goes to the first half, car
 * position to the second.
 */
function splitWireLegs(legs: readonly FareResultLeg[], legIndex: number, changeIndex: number, hint: ChangeHint | undefined): FareResultLeg[] {
  const leg = legs[legIndex]!
  if (leg.type !== 'RIDE') return [...legs]
  const { platformCode, carPosition, carPositionFor, carPositionWindows, ...base } = leg
  delete base.serviceLines
  const stops = leg.stops
  const firstM = Math.round(leg.distanceM * changeIndex / (stops.length - 1))
  const first: FareResultLeg = {
    ...base,
    ...(platformCode === undefined ? {} : { platformCode }),
    to: stops[changeIndex]!,
    stops: stops.slice(0, changeIndex + 1),
    stationCount: changeIndex + 1,
    distanceM: firstM
  }
  const second: FareResultLeg = {
    ...base,
    from: stops[changeIndex]!,
    stops: stops.slice(changeIndex),
    stationCount: stops.length - changeIndex,
    distanceM: leg.distanceM - firstM,
    ...(carPosition === undefined ? {} : { carPosition }),
    ...(carPositionFor === undefined ? {} : { carPositionFor }),
    ...(carPositionWindows === undefined ? {} : { carPositionWindows }),
    ...(hint === undefined ? {} : { changeHint: hint })
  }
  return [...legs.slice(0, legIndex), first, second, ...legs.slice(legIndex + 1)]
}

/** The card with its fastest same-line change from `atS`, untimed, or null. */
export function splitRoute(
  journey: FareJourney,
  router: Tsundere,
  context: FareContext,
  atS: number,
  walking?: WalkingPreference
): FareJourney | null {
  const route = toRouteLegs(journey.legs)
  const options = {
    departureS: atS,
    dayMask: dayMaskFor(context.departureAt),
    gatedLines: GATED_LINE_CODES,
    platforms: PLATFORMS,
    ...(walking === undefined ? {} : { walking })
  }

  let best: { legIndex: number, changeIndex: number, arrivalS: number, hint?: ChangeHint } | null = null
  for (const [legIndex, leg] of journey.legs.entries()) {
    if (leg.type !== 'RIDE') continue
    const split = router.bestRideSplit(route.legs, route.engineIndexOf[legIndex]!, options)
    if (split && (!best || split.arrivalS < best.arrivalS)) best = { legIndex, ...split }
  }
  if (!best) return null
  const { legIndex, changeIndex, hint } = best

  const legs = splitWireLegs(journey.legs, legIndex, changeIndex, hint)
  const card: FareJourney = { ...journey, legs, boardings: journey.boardings + 1, labels: [] }
  delete card.moreDepartures
  return card
}

/** The fastest same-line change on a card, timed, or null. */
function splitCard(
  journey: FareJourney,
  router: Tsundere,
  context: FareContext,
  walking?: WalkingPreference
): FareJourney | null {
  const atS = secondsSinceLocalMidnight(context.departureAt)
  const card = splitRoute(journey, router, context, atS, walking)
  if (!card) return null
  const timed = timeOnce(card, toRouteLegs(card.legs), router, context, atS, walking)
  return timed?.journey.arrivalAt === undefined ? null : timed.journey
}

/** `cached[i]` is the unstamped body behind `rows[i]`. */
export function withRideSplits(
  cached: readonly FareJourney[],
  rows: readonly FareJourney[],
  router: Tsundere,
  context: FareContext,
  walking?: WalkingPreference
): FareJourney[] {
  const out: FareJourney[] = []
  const loopCards = new Set<FareJourney>()
  const added = new Set<FareJourney>()
  const unsplittable = new Set<FareJourney>()

  rows.forEach((row, i) => {
    const journey = cached[i]!
    if (hasTjRide(journey)) {
      out.push(row)
      return
    }
    const untimed = isUntimedRail(row)
    const split = splitCard(journey, router, context, walking)
    if (untimed) {
      if (split) {
        out.push(split)
        loopCards.add(split)
      } else {
        out.push(row)
        unsplittable.add(row)
      }
      return
    }
    out.push(row)
    const baseline = earliestArrivalMs(row)
    const arrival = split ? arrivalMs(split) : null
    if (split && arrival !== null && baseline !== null && arrival <= baseline - SPLIT_MIN_GAIN_S * 1000) {
      out.push(split)
      added.add(split)
    }
  })

  /** One card per route; BK and CB can give the same split. */
  const seen = new Set(out.filter(j => !added.has(j)).map(routeKeyOf))
  let kept = out.filter((j) => {
    if (!added.has(j)) return true
    const key = routeKeyOf(j)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  // Drop a split another card matches without more boardings.
  kept = kept.filter(j => !added.has(j) || !kept.some(k => k !== j
    && arrivalMs(k) !== null && arrivalMs(k)! <= arrivalMs(j)! && k.boardings <= j.boardings))

  const timedArrivals = kept.map(arrivalMs).filter((a): a is number => a !== null)
  const earliest = timedArrivals.length === 0 ? null : Math.min(...timedArrivals)
  const tooLong = (j: FareJourney) => loopCards.has(j) && earliest !== null && arrivalMs(j)! > earliest + LOOP_WINDOW_S * 1000
  const pruned = kept.filter(j => !tooLong(j) && !unsplittable.has(j))
  kept = pruned.length > 0 ? pruned : kept
  return kept
}

/** A boarding for `moreDepartures`. */
export function departureOf(
  { journey, departureS }: TimedJourney,
  context: FareContext
): FareJourneyDeparture {
  return {
    departureAt: wibIsoString(atSecondsOfDay(context.departureAt, departureS)),
    ...(journey.arrivalAt === undefined ? {} : { arrivalAt: journey.arrivalAt })
  }
}

/** 03:00, as the web's boards use. */
export const SERVICE_DAY_START_S = 3 * 3600

/** The start of the next service day. Carry the date, so the day mask is right. */
function nextServiceDay(context: FareContext): FareContext {
  const nowS = secondsSinceLocalMidnight(context.departureAt)
  const startS = nowS < SERVICE_DAY_START_S ? SERVICE_DAY_START_S : SERVICE_DAY_START_S + 24 * 3600
  return { ...context, departureAt: atSecondsOfDay(context.departureAt, startS) }
}

/** How much sooner an estimate must arrive to pass a journey ranked higher. Estimates are off by minutes. */
export const ESTIMATE_OVERTAKE_S = 180

/** What estimates need, per request. */
export interface EstimateOptions extends Omit<TjEstimateInputs, 'statistic'> {
  mode: RuntimesMode
  /** What sort mode orders by. `estimate` is always the median. */
  sortStatistic?: RuntimeStatistic
}

type EstimateLeg = Parameters<Tsundere['estimateJourney']>[1]['estimateUntimed']

/** Estimated arrival of a journey the timetable can't finish, setting off at `afterS`, or null. */
function estimateOnce(
  route: EngineRoute,
  router: Tsundere,
  context: FareContext,
  afterS: number,
  walking: WalkingPreference | undefined,
  estimateUntimed: EstimateLeg
): JourneyEstimate | null {
  return router.estimateJourney(route.legs, {
    departureS: afterS,
    dayMask: dayMaskFor(context.departureAt),
    gatedLines: GATED_LINE_CODES,
    platforms: PLATFORMS,
    ...(walking === undefined ? {} : { walking }),
    estimateUntimed
  })
}

/** `clockOnce` for a journey with TransJakarta, allowing for a slow bus. `departureS` is `afterS` when a bus comes first. */
export function budgetOnce(
  route: EngineRoute,
  router: Tsundere,
  context: FareContext,
  afterS: number,
  walking: WalkingPreference | undefined,
  inputs: TjBudgetInputs
): { departureS: number, arrivalS: number } | null {
  const budget = estimateOnce(route, router, context, afterS, walking, (leg, atS) => budgetTjLeg(leg, atS, inputs))
  if (!budget) return null
  return { departureS: clockOnce(route, router, context, afterS, walking)?.departureS ?? afterS, arrivalS: budget.arrivalS }
}

/** The wire `estimate` for setting off at `atS`, boarding the first train at `departureS`. */
export function estimateOf(
  journey: FareJourney,
  route: EngineRoute,
  router: Tsundere,
  context: FareContext,
  { atS, departureS }: { atS: number, departureS: number },
  walking: WalkingPreference | undefined,
  inputs: TjEstimateInputs
): NonNullable<FareJourney['estimate']> | null {
  const median = estimateOnce(route, router, context, atS, walking, (leg, s) => estimateTjLeg(leg, s, { ...inputs, statistic: 'median' }))
  if (!median) return null
  return {
    durationS: median.arrivalS - atS,
    fromS: Math.max(0, Math.round(departureS - atS)),
    // A merged walk spans several engine legs, a ride never does.
    rideS: journey.legs.map((leg, i) => (leg.type === 'RIDE' ? median.rideS[route.engineIndexOf[i]!] ?? null : null))
  }
}

/** Attach `estimate`, and the arrival to sort by. */
export function withEstimate(
  journey: FareJourney,
  router: Tsundere,
  context: FareContext,
  walking: WalkingPreference | undefined,
  options: EstimateOptions
): { journey: FareJourney, sortArrivalS: number | null } {
  if (journey.arrivalAt !== undefined || !hasTjRide(journey)) return { journey, sortArrivalS: null }
  const route = toRouteLegs(journey.legs)
  const atS = secondsSinceLocalMidnight(context.departureAt)
  /** Count from the first timed boarding, or from `at` when a bus comes first. */
  const firstRide = journey.legs.find(leg => leg.type === 'RIDE')
  const boardsInS = firstRide?.type === 'RIDE' && firstRide.departureAt
    ? (Date.parse(firstRide.departureAt) - context.departureAt.getTime()) / 1000
    : 0
  const estimate = estimateOf(journey, route, router, context, { atS, departureS: atS + boardsInS }, walking, options)
  if (!estimate) return { journey, sortArrivalS: null }
  const sortS = options.sortStatistic === 'p75'
    ? estimateOnce(route, router, context, atS, walking, (leg, s) => estimateTjLeg(leg, s, { ...options, statistic: 'p75' }))?.arrivalS ?? null
    : atS + estimate.durationS
  return { journey: { ...journey, estimate }, sortArrivalS: sortS }
}

/** Pick each timed leg's window by its arrival. */
export function withCarPositions(journey: FareJourney): FareJourney {
  if (!journey.legs.some(l => l.type === 'RIDE' && l.carPositionWindows && l.arrivalAt)) return journey
  return {
    ...journey,
    legs: journey.legs.map((leg) => {
      if (leg.type !== 'RIDE' || !leg.carPositionWindows || !leg.arrivalAt) return leg
      const { carPositionWindows, carPositionFor, ...rest } = leg
      const mask = carPositionAt(carPositionWindows, new Date(leg.arrivalAt))
      // /otw keeps windows; the rider may pick a later train.
      const windows = (leg as NotedRideLeg).segment === undefined ? {} : { carPositionWindows }
      return isUsefulMask(mask) ? { ...rest, ...windows, carPosition: mask, ...(carPositionFor === undefined ? {} : { carPositionFor }) } : rest
    })
  }
}

// Time every journey in an answer.
/** Same route on the same vehicles is one choice. Keep the first. */
export function dropRepeatedRows(journeys: FareJourney[]): FareJourney[] {
  const seen = new Set<string>()
  return journeys.filter((j) => {
    const boards = j.legs.map(l => (l.type === 'RIDE' ? l.departureAt ?? '' : '')).join(',')
    const key = `${routeKeyOf(j)}@${boards}>${j.arrivalAt ?? ''}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function retimeTrips(
  result: TripResult,
  router: Tsundere,
  context: FareContext,
  walking?: WalkingPreference,
  estimates?: EstimateOptions
): TripResult {
  const rows = withRideSplits(
    result.journeys,
    result.journeys.map(j => boardingsOf(j, router, context, walking)),
    router,
    context,
    walking
  ).map(withCarPositions)
  if (!estimates || estimates.mode === 'off') return { ...result, journeys: relabel(dropRepeatedRows(byArrival(rows))) }

  const estimated = rows.map(row => withEstimate(row, router, context, walking, estimates))
  const journeys = estimated.map(e => e.journey)
  if (estimates.mode !== 'sort') return { ...result, journeys: relabel(dropRepeatedRows(byArrival(journeys))) }

  const sortArrival = new Map<FareJourney, number>()
  const base = context.departureAt.getTime() - secondsSinceLocalMidnight(context.departureAt) * 1000
  estimated.forEach((e) => {
    if (e.sortArrivalS !== null) sortArrival.set(e.journey, base + e.sortArrivalS * 1000)
  })
  return { ...result, journeys: relabel(dropRepeatedRows(byArrival(journeys, j => sortArrival.get(j)))) }
}

/**
 * Recompute badges per route, not per row; a tie wins nothing. SHORTEST_WAIT can't be recomputed,
 * so drop it.
 */
export function relabel(journeys: FareJourney[]): FareJourney[] {
  const stripped = journeys.map(j => ({ ...j, labels: [] as FareJourney['labels'] }))
  if (stripped.length < 2) return stripped

  // The first row per route. Key on the operator, since a trunk boarding can change line.
  const routeKey = routeKeyOf
  const firstOfRoute = new Map<string, number>()
  stripped.forEach((j, i) => {
    const key = routeKey(j)
    if (!firstOfRoute.has(key)) firstOfRoute.set(key, i)
  })
  const representatives = [...firstOfRoute.values()]
  if (representatives.length < 2) return stripped

  /** Index of the sole minimum, or -1. */
  const winner = (values: (number | null)[]): number => {
    let bestIndex = -1
    let best = Infinity
    let tied = false
    for (let i = 0; i < values.length; i++) {
      const value = values[i]
      if (value === null || value === undefined) continue
      if (value < best) {
        best = value
        bestIndex = i
        tied = false
      } else if (value === best) {
        tied = true
      }
    }
    return tied ? -1 : bestIndex
  }

  /** Map back from `representatives` to the row. */
  const assign = (index: number, label: FareJourney['labels'][number]) => {
    if (index >= 0) stripped[representatives[index]!]!.labels.push(label)
  }
  const axis = (read: (j: FareJourney) => number | null) =>
    representatives.map(i => read(stripped[i]!))

  assign(winner(axis(j => j.boardings)), 'FEWEST_CHANGES')
  assign(winner(axis(j => j.walkDistanceM)), 'LEAST_WALKING')
  assign(winner(axis(j => j.totalFare)), 'CHEAPEST')

  return stripped
}

/**
 * Sort by earliest arrival, with untimed rows after in the engine's order. An estimate must win by
 * ESTIMATE_OVERTAKE_S; timetabled arrivals always keep their exact order. Measure against the
 * earliest remaining, since pairwise margins can contradict.
 */
export function byArrival(
  journeys: FareJourney[],
  estimatedArrivalMs?: (journey: FareJourney) => number | undefined
): FareJourney[] {
  if (journeys.length < 2) return journeys
  const arrivalOf = (j: FareJourney) => (j.arrivalAt !== undefined ? Date.parse(j.arrivalAt) : estimatedArrivalMs?.(j))
  const timed = journeys.filter(j => arrivalOf(j) !== undefined)
  const untimed = journeys.filter(j => arrivalOf(j) === undefined)
  if (timed.length < 2) return journeys
  if (!estimatedArrivalMs) {
    return [
      ...[...timed].sort((a, b) => arrivalOf(a)! - arrivalOf(b)!),
      ...untimed
    ]
  }

  const marginMs = (a: FareJourney, b: FareJourney) =>
    (a.arrivalAt === undefined || b.arrivalAt === undefined ? ESTIMATE_OVERTAKE_S * 1000 : 0)
  const remaining = [...timed]
  const ordered: FareJourney[] = []
  while (remaining.length > 0) {
    let lead = remaining[0]!
    for (const j of remaining) if (arrivalOf(j)! < arrivalOf(lead)!) lead = j
    const trainAhead = (j: FareJourney) => j.arrivalAt !== undefined
      && remaining.some(k => k.arrivalAt !== undefined && arrivalOf(k)! < arrivalOf(j)!)
    /** Always found: the earliest arrival qualifies. */
    const next = remaining.findIndex((j) => {
      const behind = arrivalOf(j)! - arrivalOf(lead)!
      return (behind <= 0 || behind < marginMs(j, lead)) && !trainAhead(j)
    })
    ordered.push(...remaining.splice(next, 1))
  }
  return [...ordered, ...untimed]
}
