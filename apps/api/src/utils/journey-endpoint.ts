import type { Context } from 'hono'
import type { FareContext } from '@commute/constants'
import type { Tsundere } from '@commute/tsundere'
import type { Bindings } from 'app'
import { KVRepository } from 'db/repositories/kv'
import { StationRepository } from 'db/repositories/stations'
import { departureSlot, isCutiBersama, serviceDay, tjTariffAt } from 'utils/fare'
import { stationNamer, type StationNamer, type StationNamerOptions } from 'utils/fare-journey'
import { Internal, NotFound, Ok } from 'utils/response'
import { ServerTiming } from 'utils/server-timing'
import { getTransferExitResolver, NO_EXITS, type TransferExitResolver } from 'utils/transfer-exits'
import { stripWalkHops } from 'utils/merge-walks'

// The request pipeline shared by /fares and /_internal/trips. Each endpoint only picks the routing
// call and the shape.

/**
 * KV key for a journey: endpoint, payment method, service day, 20-minute slot and tariff. The day has
 * no date, so without the tariff an old fare would outlive a price change.
 */
export function journeyCacheKey(
  prefix: 'fares' | 'trips' | 'otw',
  fromId: string,
  toId: string,
  context: FareContext,
  apiVersion: string,
  // Anything else that changes the answer, such as exclusions. Leave out for a default search.
  scope?: string
): string {
  const day = isCutiBersama(context.departureAt) ? 'CB' : serviceDay(context.departureAt)
  const tariff = tjTariffAt(context.departureAt).from
  const base = `${prefix}:${fromId}:${toId}:${context.paymentMethod}:${day}:${departureSlot(context.departureAt)}:${apiVersion}`
  return [base, tariff, scope].filter(Boolean).join(':')
}

/** Keep short: the body carries `nextServiceAt`. */
const CLOSED_CACHE_TTL_S = 5 * 60

/** For answers missing something decorative. Short, so they heal. */
const DEGRADED_CACHE_TTL_S = 5 * 60

/** What `build` gets. */
export interface JourneyBuildTools {
  router: Tsundere
  timing: ServerTiming
  context: FareContext
  fromId: string
  toId: string
  /** Look up names. Pass every station id used. */
  hydrate: (stationIds: string[], options?: StationNamerOptions) => Promise<StationNamer>
  /** Doors on transfer walks. Loaded on demand, never rejects. */
  transferExits: () => Promise<TransferExitResolver>
}

/** Nothing runs now, but something will later. Not the same as no route. */
export interface ClosedOutcome {
  outcome: 'CLOSED'
  /** Local (WIB) ISO time. */
  nextServiceAt: string
}

/** A body, null for no route, or CLOSED for "not now". */
export type JourneyOutcome<T> = T | null | ClosedOutcome

export function isClosed<T>(result: JourneyOutcome<T>): result is ClosedOutcome {
  return result !== null && typeof result === 'object' && 'outcome' in result && result.outcome === 'CLOSED'
}

export interface JourneyEndpointOptions<T> {
  keyPrefix: 'fares' | 'trips' | 'otw'
  /** See journeyCacheKey's `scope`. */
  scope?: (c: Context<{ Bindings: Bindings }>) => string | undefined
  /**
   * Add request-time facts to a body, cached or fresh. Never call before `kvRepository.set`, or the
   * times freeze.
   */
  retime?: (body: T, c: Context<{ Bindings: Bindings }>) => Promise<T>
  /** The body as sent. Defaults to stripWalkHops. */
  render?: (body: T, c: Context<{ Bindings: Bindings }>) => unknown
  /** Build the body. Null means no route, ClosedOutcome means not running yet. */
  build: (tools: JourneyBuildTools) => Promise<JourneyOutcome<T>>
}

export async function handleJourneyRequest<T>(
  c: Context<{ Bindings: Bindings }>,
  getRouter: (db: D1Database) => Promise<Tsundere>,
  parseContext: (paymentMethodRaw?: string, atRaw?: string) => FareContext,
  { keyPrefix, scope, retime, render = stripWalkHops, build }: JourneyEndpointOptions<T>
) {
  const fromId = c.req.param('from')!
  const toId = c.req.param('to')!
  if (fromId === toId) {
    return c.json(NotFound('SAME_STATION', 'Origin and destination are the same station.'), 404)
  }

  const context = parseContext(c.req.query('paymentMethod'), c.req.query('at'))

  // Phase timings, sent as Server-Timing.
  const timing = new ServerTiming()

  const kvRepository = new KVRepository(c.env.KV)
  const kvKey = journeyCacheKey(keyPrefix, fromId, toId, context, c.env.API_VERSION, scope?.(c))

  const cached = await timing.measure('kv', () => kvRepository.get<JourneyOutcome<T>>(kvKey))
  if (cached) {
    // On a hit, only `kv` shows.
    c.header('Server-Timing', timing.header())
    // Replay a cached CLOSED as CLOSED, never as Ok.
    if (isClosed(cached)) {
      return c.json(
        {
          status: 404,
          error: {
            code: 'CLOSED',
            message: 'No service on this route at that time.',
            nextServiceAt: cached.nextServiceAt
          }
        },
        404
      )
    }
    // Time on the way out. See `retime`.
    return c.json(Ok(render(retime ? await retime(cached, c) : cached, c)), 200)
  }

  const stationRepository = new StationRepository(c.env.DB)
  let degraded = false

  try {
    const endpoints = await timing.measure('endpoints', () => stationRepository.getByIds([fromId, toId]))
    if (endpoints.length < 2) {
      return c.json(NotFound('UNKNOWN_STATION', 'One or both stations do not exist.'), 404)
    }

    /** Cached per isolate. */
    const router = await timing.measure('graph', () => getRouter(c.env.DB))

    const result = await build({
      router,
      timing,
      context,
      fromId,
      toId,
      hydrate: async (stationIds, options) => {
        const stations = await timing.measure('hydrate', () => stationRepository.getByIds(stationIds))
        return stationNamer(stations, options)
      },
      transferExits: () => timing.measure('exits', () => getTransferExitResolver(c.env.DB)).catch((error: unknown) => {
        console.error(error)
        degraded = true
        return NO_EXITS
      })
    })

    if (result === null) {
      return c.json(NotFound('NO_ROUTE', 'No route between these stations.'), 404)
    }

    // Still a 404, with its own code. Cache briefly, since a line may open inside the slot.
    if (isClosed(result)) {
      c.executionCtx.waitUntil(kvRepository.set(kvKey, result, CLOSED_CACHE_TTL_S))
      c.header('Server-Timing', timing.header())
      return c.json(
        {
          status: 404,
          error: {
            code: 'CLOSED',
            message: 'No service on this route at that time.',
            nextServiceAt: result.nextServiceAt
          }
        },
        404
      )
    }

    // Cache the untimed body.
    c.executionCtx.waitUntil(degraded ? kvRepository.set(kvKey, result, DEGRADED_CACHE_TTL_S) : kvRepository.set(kvKey, result))

    c.header('Server-Timing', timing.header())
    return c.json(Ok(render(retime ? await retime(result, c) : result, c)), 200)
  } catch (error) {
    console.error(error)
    return c.json(Internal('DATABASE_ERROR', 'Can\'t connect to database, please try again later.'), 500)
  }
}
