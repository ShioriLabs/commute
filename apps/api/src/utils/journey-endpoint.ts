import type { Context } from 'hono'
import type { FareContext } from '@commute/constants'
import type { Tsundere } from '@commute/tsundere'
import type { Bindings } from 'app'
import { KVRepository } from 'db/repositories/kv'
import { StationRepository } from 'db/repositories/stations'
import { departureSlot, isCutiBersama, serviceDay } from 'utils/fare'
import { stationNamer, type StationNamer, type StationNamerOptions } from 'utils/fare-journey'
import { Internal, NotFound, Ok } from 'utils/response'
import { ServerTiming } from 'utils/server-timing'
import { getTransferExitResolver, NO_EXITS, type TransferExitResolver } from 'utils/transfer-exits'
import { stripWalkHops } from 'utils/merge-walks'

/*
 * The request pipeline both journey endpoints run.
 *
 * /fares and /_internal/trips answer the same question with different shapes —
 * one route against several — but everything around the routing call is the
 * same: the SAME_STATION guard, the fare context, the phase timings, the KV
 * read-through, the endpoint existence check, the batched station hydration and
 * the error ladder. Holding that once is what stops the two drifting in their
 * error semantics, which is the failure a reader would never spot in review.
 *
 * What each endpoint still owns is the part that genuinely differs: which
 * routing call to make, and what shape to assemble from the result.
 */

/*
 * KV key for a journey answer.
 *
 * `prefix` separates the namespaces: the two endpoints return different shapes
 * for the same pair, and both stay warm at once — the app reads /trips while
 * the OG worker and shared links still read /fares — so a shared key would
 * serve a TripResult to a caller parsing a FareResult.
 *
 * Keyed on payment method because fare depends on it: the integrated-fare steps
 * must not share a cached body with single-tap stored value.
 *
 * The service day joins it because routing depends on that too: lines run on
 * different days and at different frequencies, so a Saturday answer served from
 * a Tuesday key would route onto a corridor that is not running.
 *
 * The time component is a 20-minute slot rather than the peak/off-peak bucket it
 * used to be. Two buckets could not express a departure time at all — every
 * instant in the morning peak was one entry — so a rider who picked 08:40 was
 * served whichever body happened to warm that window. See departureSlot for why
 * twenty minutes, and note that fare itself still buckets peak/off-peak: this
 * only narrows what the cache calls the same question.
 */
export function journeyCacheKey(
  prefix: 'fares' | 'trips' | 'otw',
  fromId: string,
  toId: string,
  context: FareContext,
  apiVersion: string,
  /*
   * What the rider excluded from routing, if anything.
   *
   * Part of the key because it changes the ANSWER, not just its presentation:
   * a rail-only search and an everything search for the same pair are two
   * different journeys, and a 20-hour cache entry that ignored this would serve
   * one rider the other's route. Absent for an unrestricted search so the
   * default key is byte-identical to the one before this existed, which keeps
   * every warm entry warm.
   */
  scope?: string
): string {
  const day = isCutiBersama(context.departureAt) ? 'CB' : serviceDay(context.departureAt)
  const base = `${prefix}:${fromId}:${toId}:${context.paymentMethod}:${day}:${departureSlot(context.departureAt)}:${apiVersion}`
  return scope ? `${base}:${scope}` : base
}

/*
 * How long a CLOSED answer stays cached.
 *
 * Kept short even though the key's 20-minute slot can now express a 05:00
 * opening, because a CLOSED body carries `nextServiceAt` — a countdown to a
 * moment, which goes stale inside its own slot. Worth revisiting alongside the
 * slot width, but not silently: this value is about the freshness of a promise,
 * not about what the key can distinguish.
 */
const CLOSED_CACHE_TTL_S = 5 * 60

/*
 * How long a body stays cached when something decorative failed to load while
 * it was built. The answer is still right, just missing a field, so it is worth
 * serving, but not worth freezing for 20 hours: the same TTL as CLOSED, long
 * enough to absorb a burst and short enough to heal on its own.
 */
const DEGRADED_CACHE_TTL_S = 5 * 60

/** What the endpoint-specific half is handed once the shared work is done. */
export interface JourneyBuildTools {
  router: Tsundere
  timing: ServerTiming
  context: FareContext
  fromId: string
  toId: string
  /** Batched name lookup. Call with every station id the answer references. */
  hydrate: (stationIds: string[], options?: StationNamerOptions) => Promise<StationNamer>
  /**
   * The doors pinned on transfer walks. Opt-in and lazy: /fares never calls it,
   * so its contract and its cost stay as they were.
   *
   * Never rejects. Doors are decoration, so a failed load yields a resolver that
   * names none, and the body is cached briefly instead of for the usual 20 hours.
   */
  transferExits: () => Promise<TransferExitResolver>
}

/*
 * A trip that no line can carry right now, but which a line could carry later.
 *
 * Distinct from "no route" on purpose: a rider standing at a halte at 03:00
 * needs to know the bus starts at 05:00, not that their trip is impossible.
 * Carrying the reopening time is what makes the answer actionable — "closed"
 * on its own leaves them with nothing to do.
 */
export interface ClosedOutcome {
  outcome: 'CLOSED'
  /** When the trip next becomes possible, as a local (WIB) ISO timestamp. */
  nextServiceAt: string
}

/** A body, `null` for no route at any time, or CLOSED for "not right now". */
export type JourneyOutcome<T> = T | null | ClosedOutcome

export function isClosed<T>(result: JourneyOutcome<T>): result is ClosedOutcome {
  return result !== null && typeof result === 'object' && 'outcome' in result && result.outcome === 'CLOSED'
}

export interface JourneyEndpointOptions<T> {
  keyPrefix: 'fares' | 'trips' | 'otw'
  /**
   * Extra key component for a request whose answer depends on something beyond
   * the pair and the fare context. See journeyCacheKey's `scope`.
   */
  scope?: (c: Context<{ Bindings: Bindings }>) => string | undefined
  /*
   * Apply request-time facts to a body on its way out, on BOTH the cache-hit
   * and the miss path.
   *
   * This is what lets a journey carry real clock times while staying cached for
   * 20 hours. The route a search returns does not change during the day —
   * measured, 162 of 162 rail pairs return the identical route at six different
   * hours — so the body is cacheable, but "the 07:14 train" is only true for
   * the moment asked about. Storing the untimed journey and timing it here is
   * what keeps a warm answer's times fresh rather than stale by hours.
   *
   * It must therefore be a pure function of (body, request) and must never be
   * applied before `kvRepository.set`, or the times are frozen into the entry.
   *
   * Async because it needs the loaded graph, which is memoised per isolate and
   * so is free after the first request — but awaiting it is what makes that a
   * fact rather than an assumption.
   */
  retime?: (body: T, c: Context<{ Bindings: Bindings }>) => Promise<T>
  /** The retimed body as sent, never cached. Defaults to stripWalkHops, which only knows bodies made of legs. */
  render?: (body: T, c: Context<{ Bindings: Bindings }>) => unknown
  /*
   * Build the response body, return null for "no route", or a ClosedOutcome
   * when a path exists but nothing serving it is running yet.
   *
   * Null rather than a thrown error because the two engines report it
   * differently — findRoute returns null, findRoutes an empty front — and both
   * mean a 404, not a 500.
   */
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

  /*
   * Phase timings, surfaced as Server-Timing on the response.
   *
   * The split is the point: routing is the part everyone assumes is expensive,
   * and off-worker measurement put it at ~0.5 ms against a 17-51 ms cold
   * request. This is how that gets confirmed on workerd rather than inferred
   * from a laptop benchmark.
   */
  const timing = new ServerTiming()

  const kvRepository = new KVRepository(c.env.KV)
  const kvKey = journeyCacheKey(keyPrefix, fromId, toId, context, c.env.API_VERSION, scope?.(c))

  const cached = await timing.measure('kv', () => kvRepository.get<JourneyOutcome<T>>(kvKey))
  if (cached) {
    // A hit is the whole request, so `kv` alone already tells the story: no
    // route was computed, and the absence of the other spans says so.
    c.header('Server-Timing', timing.header())
    // A cached CLOSED must replay as CLOSED. Handing it back through Ok would
    // serve `{outcome: 'CLOSED'}` to a caller parsing a journey list.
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
    // Timed on the way out, never on the way in — see `retime`.
    return c.json(Ok(render(retime ? await retime(cached, c) : cached, c)), 200)
  }

  const stationRepository = new StationRepository(c.env.DB)
  let degraded = false

  try {
    const endpoints = await timing.measure('endpoints', () => stationRepository.getByIds([fromId, toId]))
    if (endpoints.length < 2) {
      return c.json(NotFound('UNKNOWN_STATION', 'One or both stations do not exist.'), 404)
    }

    // Cached per isolate, so this is ~0 on every request after the first.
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

    /*
     * Closed is still a 404 — there is no journey to return — but a different
     * code, so a caller can tell "come back at 05:00" from "this pair is not
     * connected" without parsing prose.
     *
     * Cached briefly rather than for the usual 20 hours. The key carries the
     * peak/off-peak bucket, which is far coarser than a service-hour boundary:
     * 04:30 and 06:00 are both off-peak on a weekday, so a full-length cache
     * would keep serving "closed" long after the line opened. A short TTL fixes
     * that without widening the key and costing the OK path its hit rate.
     */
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

    /*
     * Cache the UNTIMED body. `retime` runs after this, on the value handed
     * back, so the entry stays true for its whole 20 hours while every rider
     * reading it gets times resolved against their own request.
     */
    c.executionCtx.waitUntil(degraded ? kvRepository.set(kvKey, result, DEGRADED_CACHE_TTL_S) : kvRepository.set(kvKey, result))

    c.header('Server-Timing', timing.header())
    return c.json(Ok(render(retime ? await retime(result, c) : result, c)), 200)
  } catch (error) {
    console.error(error)
    return c.json(Internal('DATABASE_ERROR', 'Can\'t connect to database, please try again later.'), 500)
  }
}
