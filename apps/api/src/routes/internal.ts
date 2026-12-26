import { Hono, type Context, type MiddlewareHandler } from 'hono'
import type { FareContext } from '@commute/constants'
import { Bindings } from 'app'
import { HubRepository } from 'db/repositories/hubs'
import { StationRepository } from 'db/repositories/stations'
import type { TripResult } from '@commute/schemas'
import { weightsForWalking, type RankWeights, type Tsundere, type WalkingPreference } from '@commute/tsundere'
import { estimateInputs, getRouter, linesOf, nextServiceAt, parseFareContext, timeOptions } from 'routes/fares'
import { serviceDay, wibIsoString } from 'utils/fare'
import { assembleJourney, planJourney } from 'utils/fare-journey'
import { arriveByContext, arriveByTrips, parseArriveBy } from 'utils/arrive-by'
import { handleJourneyRequest, journeyCacheKey, type JourneyEndpointOptions } from 'utils/journey-endpoint'
import { retimeTrips } from 'utils/journey-times'
import { toOtwResult } from 'utils/otw-steps'
import { observedHeadwaysEnabledFor, observedRuntimesModeFor } from 'utils/observedFlag'
import { summarizeFares } from 'utils/fare-summary'
import { ridesAirportPairsOnly, withAirportExclusion } from 'utils/airport'
import { endpointsFor, getPlaceIndex, type PlaceIndex } from 'utils/places'
import { mergeInterlinedLegs } from 'utils/interlining'
import { runsOn } from 'utils/service-days'
import { BadRequest, Ok } from 'utils/response'
import { readThrough } from 'utils/read-through'
import { TRACK_SHAPES } from 'db/data/trackShapes.generated'
import { buildSearchableIndex } from 'utils/searchables'

/** Endpoints for our own app. Public, but they may change at any time. */
const app = new Hono<{ Bindings: Bindings }>()

/** Shared with cache.ts and sync.ts. */
export const searchablesKVKey = (apiVersion: string) => `searchables:${apiVersion}`

// The whole search index in one response, in the client's `Searchable` shape.
app.get('/searchables', async (c) => {
  const stationRepository = new StationRepository(c.env.DB)
  const hubRepository = new HubRepository(c.env.DB)

  return readThrough(
    c,
    searchablesKVKey(c.env.API_VERSION),
    async () => {
      const [stations, hubs] = await Promise.all([
        stationRepository.getAll(),
        hubRepository.getAllIncludingDirectional()
      ])

      return buildSearchableIndex(stations, hubs)
    },
    index => index.items.length > 0
  )
})

// Hop shapes for Android trip mode. See docs/track-shapes.md.
app.get('/track-shapes', c => c.json(Ok(TRACK_SHAPES), 200))

/** KV key for a trip answer. */
export const tripCacheKey = (fromId: string, toId: string, context: FareContext, apiVersion: string): string =>
  journeyCacheKey('trips', fromId, toId, context, apiVersion)

// Several priced journeys for a pair, from findRoutes. Separate from /fares, whose answer must not move.
/**
 * Lines to exclude: TransJakarta with `?modes=rail`, and KA Bandara unless an end is the airport.
 * Ignore unknown values.
 */
function excludedLines(
  modesRaw: string | undefined,
  { originIds, targetIds }: { originIds: ReadonlySet<string>, targetIds: ReadonlySet<string> }
): ReadonlySet<string> {
  return withAirportExclusion(originIds, targetIds, modesRaw === 'rail' ? linesOf('TJ') : undefined)
}

const WALKING_PREFERENCES: ReadonlySet<string> = new Set(['BRISK', 'AVERAGE', 'SLOW', 'SLOWEST'])

/** Walking speed from the query. `AVOID` is a retired value; read it as SLOWEST. */
function walkingPreference(walkingRaw?: string): WalkingPreference | undefined {
  if (walkingRaw === 'AVOID') return 'SLOWEST'
  return walkingRaw !== undefined && WALKING_PREFERENCES.has(walkingRaw)
    ? walkingRaw as WalkingPreference
    : undefined
}

/** Rank weights for a walking speed. Undefined for the default. */
function walkingWeights(walking?: WalkingPreference): RankWeights | undefined {
  return walking === undefined || walking === 'AVERAGE' ? undefined : weightsForWalking(walking)
}

/** The trips search, shared with the route regression suite. */
export function searchTrips(
  router: Tsundere,
  fromId: string,
  toId: string,
  { places, context, modes, walking, observed }: {
    places: PlaceIndex
    context: FareContext
    modes?: string
    walking?: WalkingPreference
    observed: boolean
  }
) {
  // Search whole places, such as both sides of an "Arah" halte.
  const endpoints = endpointsFor(places, fromId, toId)
  const excluded = excludedLines(modes, endpoints)
  const runs = runsOn(serviceDay(context.departureAt))
  const journeys = router.findRoutes(fromId, toId, {
    ...endpoints,
    // Decides which lines run, and how often.
    ...timeOptions(context, observed),
    // Applies to boarding only.
    excludeLines: excluded,
    // Reorders the front, never prunes it.
    weights: walkingWeights(walking),
    // Price merged legs, as planJourney does, or labels and shown fares disagree.
    scoreFare: legs => summarizeFares(mergeInterlinedLegs([...legs], runs), context).totalFare
  }).filter(journey => ridesAirportPairsOnly(journey.legs))
  return { endpoints, excluded, journeys }
}

type JourneyContext = Context<{ Bindings: Bindings }>

/** The moment to search at: `at`, now, or shortly before `arriveBy`. */
function contextOf(c: JourneyContext): FareContext {
  const deadline = parseArriveBy(c.req.query('arriveBy'))
  const context = parseFareContext(c.req.query('paymentMethod'), c.req.query('at'))
  return deadline ? arriveByContext(deadline, context.paymentMethod) : context
}

/** Reject a bad deadline. Never answer for now instead. */
const checkArriveBy: MiddlewareHandler<{ Bindings: Bindings }> = async (c, next) => {
  const raw = c.req.query('arriveBy')
  if (raw !== undefined && (c.req.query('at') !== undefined || !parseArriveBy(raw))) {
    return c.json(BadRequest('INVALID_ARRIVE_BY', 'Use one ISO 8601 time, without `at`, e.g. arriveBy=2026-12-28T08:30:00+07:00.'), 400)
  }
  return next()
}

/** Options shared by /trips and /otw. `notes` keeps what the steps need on cached legs. */
const tripsOptions = (c: JourneyContext, { notes }: { notes: boolean }): Omit<JourneyEndpointOptions<TripResult>, 'keyPrefix'> => ({
  contextOf,
  // Add clock times here, never in `build`: they must not be cached.
  retime: async (result, c) => {
    const context = contextOf(c)
    const deadline = parseArriveBy(c.req.query('arriveBy'))
    const router = await getRouter(c.env.DB)
    // The walking speed decides which connections the rider makes.
    const walking = walkingPreference(c.req.query('walking'))
    // Match the mode and waits the search used.
    const estimates = {
      mode: observedRuntimesModeFor(c.req.raw),
      ...estimateInputs(context, observedHeadwaysEnabledFor(c.req.raw))
    }
    return deadline
      ? arriveByTrips(result, router, context, deadline, walking, estimates)
      : retimeTrips(result, router, context, walking, estimates)
  },
  // These change the answer, so they join the key. Undefined for a default search.
  scope: (c) => {
    const walking = walkingPreference(c.req.query('walking'))
    const parts = [
      c.req.query('modes') === 'rail' ? 'rail' : null,
      walking === 'AVERAGE' ? null : walking,
      // The flag changes the answer, so it joins the key.
      observedHeadwaysEnabledFor(c.req.raw) ? null : 'obs-off'
    ].filter(Boolean)
    return parts.length > 0 ? parts.join('+') : undefined
  },
  // Time the phases, as /fares does.
  build: async ({ router, timing, context, fromId, toId, hydrate, transferExits }) => {
    // The value the cache key used.
    const observed = observedHeadwaysEnabledFor(c.req.raw)
    const [placeIndex, exitsOf] = await Promise.all([getPlaceIndex(c.env.DB), transferExits()])
    const { endpoints, excluded, journeys: routed } = timing.measureSync('route', () => searchTrips(router, fromId, toId, {
      places: placeIndex,
      context,
      modes: c.req.query('modes'),
      walking: walkingPreference(c.req.query('walking')),
      observed
    }))
    // An empty front means no route, or everything is closed. Probe only when the search was time-filtered.
    if (routed.length === 0) {
      const reopening = timing.measureSync('reopen', () => nextServiceAt(router, fromId, toId, context, excluded, endpoints, observed))
      if (!reopening) return null
      return {
        outcome: 'CLOSED' as const,
        nextServiceAt: wibIsoString(reopening.at)
      }
    }

    const plans = timing.measureSync('plan', () => routed.map(journey => planJourney(journey.legs, journey.criteria, journey.labels, context)))

    // Include the asked-for ends; an answer may end elsewhere in the same place. Send coordinates;
    // trip mode can't get them elsewhere for unlisted haltes.
    const namer = hydrate([...new Set([fromId, toId, ...plans.flatMap(p => p.stationIds)])], { coordinates: true })

    return timing.measureSync('assemble', () => ({
      from: namer.ref(fromId),
      to: namer.ref(toId),
      journeys: plans.map(plan => assembleJourney(plan, namer, context, exitsOf, { notes }))
    }))
  }
})

app.get('/trips/:from/:to', checkArriveBy, async c => handleJourneyRequest<TripResult>(c, getRouter, parseFareContext, {
  keyPrefix: 'trips',
  ...tripsOptions(c, { notes: false })
}))

// The same journeys as steps for OTW. `inside=1` changes only the first steps, so it isn't in the
// key. See docs/trip-events.md.
app.get('/otw/:from/:to', checkArriveBy, async c => handleJourneyRequest<TripResult>(c, getRouter, parseFareContext, {
  keyPrefix: 'otw',
  ...tripsOptions(c, { notes: true }),
  render: (result, c) => toOtwResult(result, {
    inside: c.req.query('inside') === '1',
    walking: walkingPreference(c.req.query('walking'))
  })
}))

export default app
