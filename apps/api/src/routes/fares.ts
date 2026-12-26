import { Hono } from 'hono'
import { FareContext, Operator, PAYMENT_METHODS, PaymentMethod } from '@commute/constants'
import { Bindings } from 'app'
import { EdgeRepository } from 'db/repositories/edges'
import { assembleJourney, planJourney } from 'utils/fare-journey'
import { handleJourneyRequest, journeyCacheKey } from 'utils/journey-endpoint'
import { SERVICE_BREAKS, TOPOLOGY } from 'db/data/topology'
import { loadGraph, type LoadGraphInput, type RouteLeg, type ServiceWindow, type Tsundere, type WaitModel } from '@commute/tsundere'
import { HEADWAYS_S, STOP_HEADWAYS_S } from 'db/data/headways'
import { SERVICE_HOURS, type ServiceDay } from 'db/data/service-hours'
import { TRIP_PATTERNS } from 'db/data/trips'
import { buildContinuations } from 'utils/continuations'
import { airportExclusion } from 'utils/airport'
import { secondsSinceLocalMidnight, serviceDay } from 'utils/fare'
import { doc, pathParam, queryParam } from 'schemas/describe'
import { FareResultSchema, type FareResult } from '@commute/schemas'
import { memoize } from 'utils/memo'
import { linesOffOn, runsOn, withCutiBersama, type ServiceDayName } from 'utils/service-days'
import { findInterliningLineCodes } from 'utils/interlining'
import { stationCodeOf } from 'utils/ids'
import { plannerHeadways } from 'utils/observedHeadways'
import { observedHeadwaysEnabled } from 'utils/observedFlag'
import { DEFAULT_HEADWAY_S, expectedWaitS } from 'utils/tjWaits'

const app = new Hono<{ Bindings: Bindings }>()

/** One engine per isolate, shared with /_internal/trips. Inputs change only on deploy or reseed. */
let cachedRouter: Tsundere | null = null
export async function getRouter(d1: D1Database): Promise<Tsundere> {
  if (cachedRouter) return cachedRouter
  cachedRouter = routerFromInputs(await new EdgeRepository(d1).getGraphInputs())
  return cachedRouter
}

/** Build the engine from graph rows. The regression suite uses it too. */
export function routerFromInputs({ edges, transfers }: Pick<LoadGraphInput, 'edges' | 'transfers'>): Tsundere {
  /** Turn station codes into DB ids. */
  const serviceBreaks = SERVICE_BREAKS.map(b => ({
    lineCode: b.lineCode,
    viaStationId: `${b.operator}-${b.via}`,
    fromStationId: `${b.operator}-${b.from}`,
    toStationId: `${b.operator}-${b.to}`
  }))
  return loadGraph({
    edges,
    transfers,
    // Used by findRoutes only.
    serviceBreaks,
    // Expected wait per boarding: `lineCode@stationId`, else `lineCode`.
    headwaysS: new Map([...Object.entries(HEADWAYS_S), ...Object.entries(STOP_HEADWAYS_S)]),
    // When each line runs.
    serviceHours: serviceHoursMap(),
    // The timetable.
    trips: TRIP_PATTERNS.map(pattern => ({
      lineCode: pattern.line,
      stationIds: pattern.stations,
      trips: pattern.trips.map(trip => ({
        id: trip.t,
        dayMask: withCutiBersama(trip.d, pattern.stations[0]!.split('-')[0]!),
        // The only thing telling two departures of a line apart.
        headsign: trip.f,
        departuresS: trip.s,
        arrivalsS: trip.a
      }))
    })),
    // Full Racket trains continue past Kampung Bandan under a new number.
    continuations: buildContinuations(TRIP_PATTERNS)
  })
}

/** Matches no time of day. */
const NEVER_OPEN: ServiceWindow = [-1, -1]

/** Service windows for a day, cached per isolate. */
const serviceHoursCache = new Map<ServiceDay, Map<string, ServiceWindow>>()
function serviceHoursMap(day: ServiceDay = 'ALL'): Map<string, ServiceWindow> {
  return memoize(serviceHoursCache, day, () => {
    const resolved = new Map<string, ServiceWindow>()
    for (const [line, byDay] of Object.entries(SERVICE_HOURS)) {
      // Prefer the day, then ALL. Close a line with neither; the engine reads a missing one as open.
      const window = day === 'ALL' ? byDay.ALL : byDay[day] ?? byDay.ALL ?? NEVER_OPEN
      if (window) resolved.set(line, window)
    }
    return resolved
  })
}

/** Headways for a day and hour: the schedule, with observed TransJakarta values on top. */
function headwaysFor(day: ServiceDay, hour: number, enabled: boolean): Map<string, number> {
  return plannerHeadways(day, hour, enabled)
}

const hourOf = (seconds: number) => Math.floor(seconds / 3600) % 24

/** Every moment a line opens, sorted. Leaves out lines that never close. */
const openingTimesCache = new Map<ServiceDay, number[]>()
function openingTimes(day: ServiceDay): number[] {
  return memoize(openingTimesCache, day, () => {
    const opens = new Set<number>()
    for (const window of serviceHoursMap(day).values()) {
      if (window[0] > 0) opens.add(window[0])
    }
    return [...opens].sort((a, b) => a - b)
  })
}

/** The next opening today that makes this pair routable, or null. */
const MAX_REOPEN_PROBES = 8
export function nextServiceAt(
  router: Tsundere,
  fromId: string,
  toId: string,
  context: FareContext,
  // Must match the failed search's exclusions.
  excludeLines?: ReadonlySet<string>,
  // Must match the failed search's endpoints.
  endpoints?: { originIds: ReadonlySet<string>, targetIds: ReadonlySet<string> },
  // The flag the failed search ran under.
  observed: boolean = observedHeadwaysEnabled()
): { departureS: number, at: Date } | null {
  const day = serviceDay(context.departureAt)
  const from = secondsSinceLocalMidnight(context.departureAt)
  const candidates = openingTimes(day).filter(t => t > from).slice(0, MAX_REOPEN_PROBES)

  for (const departureS of candidates) {
    const found = router.findRoutes(fromId, toId, {
      departureS,
      serviceHours: serviceHoursMap(day),
      headwaysS: headwaysFor(day, hourOf(departureS), observed),
      excludeLines,
      ...endpoints
    })
    if (found.length > 0) {
      // Same calendar day, at the opening.
      const at = new Date(context.departureAt)
      at.setUTCSeconds(at.getUTCSeconds() + (departureS - from))
      return { departureS, at }
    }
  }
  return null
}

/** An operator's lines, from the topology. Cached per isolate. */
const linesByOperator = new Map<string, ReadonlySet<string>>()
export function linesOf(operator: Operator): ReadonlySet<string> {
  const cached = linesByOperator.get(operator)
  if (cached) return cached
  const lines = new Set(TOPOLOGY.filter(t => t.operator === operator).map(t => t.lineCode))
  linesByOperator.set(operator, lines)
  return lines
}

/** Expected waits for a day and hour. Cached per isolate. */
const waitModels = new Map<string, WaitModel>()
function waitModelFor(day: ServiceDay, hour: number, observed: boolean): WaitModel {
  return memoize(waitModels, `${day}:${hour}:${observed}`, () => {
    const ctx = { day, clockS: hour * 3600, headways: headwaysFor(day, hour, observed), observed }
    const memo = new Map<string, number>()
    return (lines, stop, next) => {
      const key = `${stop}>${next}|${lines.join(',')}`
      let waitS = memo.get(key)
      if (waitS === undefined) {
        // Fall back rather than return NaN.
        waitS = expectedWaitS(lines, stop, next, ctx, DEFAULT_HEADWAY_S) ?? DEFAULT_HEADWAY_S / 2
        memo.set(key, waitS)
      }
      return waitS
    }
  })
}

/** Planner options that depend on the time of travel. */
export function timeOptions(context: FareContext, observed: boolean = observedHeadwaysEnabled()): {
  departureS: number
  serviceHours: Map<string, ServiceWindow>
  headwaysS: Map<string, number>
  waitS: WaitModel
} {
  const day = serviceDay(context.departureAt)
  const departureS = secondsSinceLocalMidnight(context.departureAt)
  return {
    departureS,
    serviceHours: serviceHoursMap(day),
    headwaysS: headwaysFor(day, hourOf(departureS), observed),
    waitS: waitModelFor(day, hourOf(departureS), observed)
  }
}

/** Inputs for TransJakarta estimates: day, headways and service windows, on the search's wait model. */
export function estimateInputs(context: FareContext, observed: boolean = observedHeadwaysEnabled()): {
  day: ServiceDay
  headways: Map<string, number>
  serviceHours: Map<string, ServiceWindow>
  observed: boolean
} {
  const day = serviceDay(context.departureAt)
  const { serviceHours, headwaysS } = timeOptions(context, observed)
  return { day, headways: headwaysS, serviceHours, observed }
}

/** Read the fare context from the query. Unknown values fall back to stored value, now. */
export function parseFareContext(paymentMethodRaw?: string, atRaw?: string): FareContext {
  const paymentMethod: PaymentMethod
    = paymentMethodRaw && paymentMethodRaw in PAYMENT_METHODS
      ? paymentMethodRaw as PaymentMethod
      : 'STORED_VALUE'
  const parsed = atRaw ? new Date(atRaw) : null
  const departureAt = parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date()
  return { paymentMethod, departureAt }
}

/** Key on payment method and time bucket; both change the fare. */
export function fareCacheKey(fromId: string, toId: string, context: FareContext, apiVersion: string): string {
  return journeyCacheKey('fares', fromId, toId, context, apiVersion)
}

/**
 * The shortest route, for /fares. Keep its path when another line covers a ride whose own line is
 * off that day; planJourney names that line. Else search again without the lines off.
 */
export function findFareRoute(router: Tsundere, fromId: string, toId: string, day: ServiceDayName): RouteLeg[] | null {
  /** KA Bandara only for airport journeys. */
  const excludeLines = airportExclusion(fromId, toId)
  const legs = router.findRoute(fromId, toId, { excludeLines })
  const runs = runsOn(day)
  const covered = legs?.every(leg => leg.type !== 'RIDE'
    || runs(leg.lineCode)
    || findInterliningLineCodes(leg.operator as Operator, leg.stationIds.map(id => stationCodeOf(leg.operator, id)), runs).length > 0)
  if (!legs || covered) return legs
  return router.findRoute(fromId, toId, { excludeLines: new Set([...excludeLines, ...linesOffOn(day)]) }) ?? legs
}

app.get(
  '/:from/:to',
  doc({
    summary: 'Tarif dan rute antara dua stasiun',
    description: 'Rute dan tarifnya. `legs` buat perjalanannya, `segments` buat cara tarifnya dihitung',
    tag: 'Tarif',
    data: FareResultSchema,
    parameters: [
      pathParam('from', 'Station ID asal', 'KCI-SUD'),
      pathParam('to', 'Station ID tujuan', 'MRTJ-LBB'),
      queryParam('paymentMethod', '`STORED_VALUE` kartu uang elektronik (default), `JAKLINGKO` tarif integrasi, atau `QRIS_TAP`. Mulai 2 Januari 2027 `STORED_VALUE` juga dapat tarif integrasi'),
      queryParam('at', 'Waktu perjalanan, ISO 8601. Dipakai buat tarif peak dan off-peak. Default-nya sekarang', '2026-07-28T08:00:00Z')
    ],
    errors: {
      404: 'Stasiun atau rutenya tidak ditemukan, atau asal dan tujuannya sama (`SAME_STATION`)',
      500: 'Tarif gagal dihitung (`DATABASE_ERROR`)'
    }
  }),
  async c => handleJourneyRequest<FareResult>(c, getRouter, parseFareContext, {
    keyPrefix: 'fares',
    build: async ({ router, timing, context, fromId, toId, hydrate }) => {
      // Keep findRoute here: shared links, OG cards and the FDTJ embed rely on its answer.
      // findRoutes can pick another route.
      const rawLegs = timing.measureSync('route', () => findFareRoute(router, fromId, toId, serviceDay(context.departureAt)))
      if (!rawLegs) return null

      /** A single answer has no labels. */
      const plan = timing.measureSync('plan', () => planJourney(rawLegs, null, [], context))
      // Include the asked-for ends; a route may end elsewhere in the same place.
      const namer = hydrate([...new Set([fromId, toId, ...plan.stationIds])])
      const journey = timing.measureSync('assemble', () => assembleJourney(plan, namer, context))

      return {
        from: namer.ref(fromId),
        to: namer.ref(toId),
        legs: journey.legs,
        segments: journey.segments,
        totalFare: journey.totalFare,
        totalDistanceM: journey.totalDistanceM,
        transferCount: journey.transferCount
        // No `journeys`: this endpoint returns one route.
      }
    }
  })
)

export default app
