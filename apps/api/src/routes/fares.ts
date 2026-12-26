import { Hono } from 'hono'
import { FareContext, Operator, PAYMENT_METHODS, PaymentMethod } from '@commute/constants'
import { Bindings } from 'app'
import { EdgeRepository } from 'db/repositories/edges'
import { assembleJourney, planJourney } from 'utils/fare-journey'
import { handleJourneyRequest, journeyCacheKey } from 'utils/journey-endpoint'
import { SERVICE_BREAKS, TOPOLOGY } from 'db/data/topology'
import { loadGraph, type LoadGraphInput, type ServiceWindow, type Tsundere, type WaitModel } from '@commute/tsundere'
import { HEADWAYS_S, STOP_HEADWAYS_S } from 'db/data/headways'
import { SERVICE_HOURS, type ServiceDay } from 'db/data/service-hours'
import { TRIP_PATTERNS } from 'db/data/trips'
import { buildContinuations } from 'utils/continuations'
import { airportExclusion } from 'utils/airport'
import { secondsSinceLocalMidnight, serviceDay } from 'utils/fare'
import { doc, pathParam, queryParam } from 'schemas/describe'
import { FareResultSchema, type FareResult } from '@commute/schemas'
import { memoize } from 'utils/memo'
import { withCutiBersama } from 'utils/service-days'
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

/** Service windows for a day, cached per isolate. */
const serviceHoursCache = new Map<ServiceDay, Map<string, ServiceWindow>>()
function serviceHoursMap(day: ServiceDay = 'ALL'): Map<string, ServiceWindow> {
  return memoize(serviceHoursCache, day, () => {
    const resolved = new Map<string, ServiceWindow>()
    for (const [line, byDay] of Object.entries(SERVICE_HOURS)) {
      // Prefer the day, then ALL. A line with neither is always boardable.
      const window = (day === 'ALL' ? undefined : byDay[day]) ?? byDay.ALL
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
      if (window[0] !== 0) opens.add(window[0])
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

app.get(
  '/:from/:to',
  doc({
    summary: 'Tarif dan rute antara dua stasiun',
    description: 'Mencari rute perjalanan sekaligus menghitung tarifnya. `legs` adalah perjalanan dari sisi penumpang: naik apa saja dan jalan kaki di mana saja. `segments` adalah cara tarifnya dihitung, yang bisa berbeda karena tiap operator menagih per perjalanan di jaringan mereka sendiri. Tarif integrasi sudah dihitung di `totalFare`.',
    tag: 'Tarif',
    data: FareResultSchema,
    parameters: [
      pathParam('from', 'Station id asal, `{operator}-{code}`.', 'KCI-SUD'),
      pathParam('to', 'Station id tujuan.', 'MRTJ-LBB'),
      queryParam('paymentMethod', 'Menentukan tarif mana yang dipakai. Default-nya tarif kartu uang elektronik biasa.'),
      queryParam('at', 'Timestamp ISO 8601 buat perjalanannya, dipakai buat menentukan tarif peak atau off-peak. Default-nya waktu sekarang.', '2026-07-28T08:00:00Z')
    ],
    errors: {
      404: 'Salah satu stasiunnya tidak ditemukan, tidak ada rute di antara keduanya, atau asal dan tujuannya sama (`SAME_STATION`).',
      500: 'Perhitungan tarif gagal (`DATABASE_ERROR`).'
    }
  }),
  async c => handleJourneyRequest<FareResult>(c, getRouter, parseFareContext, {
    keyPrefix: 'fares',
    build: async ({ router, timing, context, fromId, toId, hydrate }) => {
      // Keep findRoute here: shared links, OG cards and the FDTJ embed rely on its answer.
      // findRoutes can pick another route.
      /** KA Bandara only for airport journeys. */
      const rawLegs = timing.measureSync('route', () => router.findRoute(fromId, toId, {
        excludeLines: airportExclusion(fromId, toId)
      }))
      if (!rawLegs) return null

      /** A single answer has no labels. */
      const plan = timing.measureSync('plan', () => planJourney(rawLegs, null, [], context))
      // Include the asked-for ends; a route may end elsewhere in the same place.
      const namer = await hydrate([...new Set([fromId, toId, ...plan.stationIds])])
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
