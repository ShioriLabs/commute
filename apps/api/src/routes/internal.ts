import { Hono, type Context } from 'hono'
import type { FareContext } from '@commute/constants'
import { Bindings } from 'app'
import { HubRepository } from 'db/repositories/hubs'
import { StationRepository } from 'db/repositories/stations'
import type { TripResult } from '@commute/schemas'
import { weightsForWalking, type RankWeights, type Tsundere, type WalkingPreference } from '@commute/tsundere'
import { estimateInputs, getRouter, linesOf, nextServiceAt, parseFareContext, timeOptions } from 'routes/fares'
import { wibIsoString } from 'utils/fare'
import { assembleJourney, planJourney } from 'utils/fare-journey'
import { handleJourneyRequest, journeyCacheKey, type JourneyEndpointOptions } from 'utils/journey-endpoint'
import { retimeTrips } from 'utils/journey-times'
import { toOtwResult } from 'utils/otw-steps'
import { observedHeadwaysEnabledFor, observedRuntimesModeFor } from 'utils/observedFlag'
import { summarizeFares } from 'utils/fare-summary'
import { ridesAirportPairsOnly, withAirportExclusion } from 'utils/airport'
import { endpointsFor, getPlaceIndex, type PlaceIndex } from 'utils/places'
import { mergeInterlinedLegs } from 'utils/interlining'
import { Ok } from 'utils/response'
import { readThrough } from 'utils/read-through'
import { TRACK_SHAPES } from 'db/data/trackShapes.generated'
import { buildSearchableIndex } from 'utils/searchables'

/*
 * Endpoints shaped for commute.shiorilabs.id specifically.
 *
 * `_internal` is a deliberate label, not access control: everything here is as
 * reachable as the rest of the API. It means "this response is shaped around one
 * consumer's screen and carries no compatibility promise" — it may change shape
 * whenever the web app's needs change. Anything you'd want to build against
 * belongs on a public route instead.
 */
const app = new Hono<{ Bindings: Bindings }>()

/** KV key for the prebuilt search index. Shared with cache.ts and sync.ts. */
export const searchablesKVKey = (apiVersion: string) => `searchables:${apiVersion}`

/*
 * The search sheet's entire index in one response: stations (directional halte
 * pairs pre-folded), hubs, and rail lines, already in the client's `Searchable`
 * shape. Replaces a /stations + /hubs + /operators fan-out that shipped ~257 KB
 * of mostly-unused station columns and re-derived this index on every mount.
 */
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

/*
 * The real shape of every hop a ride leg can contain, for the Android trip
 * mode to place a rider on track rather than on the straight line between two
 * stops. Prebaked by db/scripts/generateTrackShapes.ts and compiled in, so
 * there is nothing to look up: see docs/track-shapes.md.
 */
app.get('/track-shapes', c => c.json(Ok(TRACK_SHAPES), 200))

/** KV key for a trip answer. Distinct namespace from `fares:` — different shape. */
export const tripCacheKey = (fromId: string, toId: string, context: FareContext, apiVersion: string): string =>
  journeyCacheKey('trips', fromId, toId, context, apiVersion)

/*
 * Several journeys for one station pair, each priced.
 *
 * The multi-criteria answer, kept here rather than on `/fares/:from/:to` because
 * the two genuinely differ: findRoutes weighs a saved boarding against a longer
 * ride, so it picks a different primary on some pairs (Bogor -> Lebak Bulus
 * becomes a one-transfer Rp 20.000 route where /fares returns the
 * three-transfer Rp 17.500 one). /fares is the shared URL, the OG card and the
 * TransportForJakarta embed, so its answer does not move for anyone who has not
 * asked for this one.
 *
 * This is what the app renders, everywhere. The split survives anyway, because
 * the two endpoints answer different questions honestly: /fares is a frozen
 * public contract for the OG card, shared links and the embed, and a mode flag
 * on it would have made one URL mean two different things.
 *
 * Rendering is identical either way: both go through utils/fare-journey.ts, so
 * a leg looks the same on both endpoints. Only the number of journeys differs.
 */
/*
 * Which operators the rider is willing to use.
 *
 * Only one exclusion is offered today — `?modes=rail` drops TransJakarta — and
 * it is deliberately an enum rather than a free list of operators. TJ is 61% of
 * the searchable network and the only bridge to LRT Jakarta, so "rail only" is
 * a genuinely different product rather than one filter among many; letting a
 * caller exclude arbitrary operators would promise a matrix nobody has checked.
 *
 * Anything unrecognised means no exclusion, matching how parseFareContext
 * treats a malformed value: a query param the rider did not knowingly set must
 * not silently shrink their network.
 *
 * KA Bandara is folded in on top, for every request: it is only offered when
 * the journey touches the airport (utils/airport.ts) — judged on each endpoint's
 * whole place, so Kalayang's SHIA stop counts as the airport too.
 */
function excludedLines(
  modesRaw: string | undefined,
  { originIds, targetIds }: { originIds: ReadonlySet<string>, targetIds: ReadonlySet<string> }
): ReadonlySet<string> {
  return withAirportExclusion(originIds, targetIds, modesRaw === 'rail' ? linesOf('TJ') : undefined)
}

const WALKING_PREFERENCES: ReadonlySet<string> = new Set(['BRISK', 'AVERAGE', 'SLOW', 'SLOWEST'])

/*
 * How fast the rider walks, read from the `walking` param.
 *
 * `AVOID` is the retired fourth level ("males jalan"), from before the setting
 * became a pure speed. It carried the same rank weight SLOWEST does now, so it
 * reads as SLOWEST: shared links and stored settings keep their ordering, and
 * both spellings land on one cache scope. An unrecognised value falls back to
 * the default — an unknown preference must not silently retime a journey.
 */
function walkingPreference(walkingRaw?: string): WalkingPreference | undefined {
  if (walkingRaw === 'AVOID') return 'SLOWEST'
  return walkingRaw !== undefined && WALKING_PREFERENCES.has(walkingRaw)
    ? walkingRaw as WalkingPreference
    : undefined
}

/*
 * The same speed, as rank weights: a slower walker pays more per metre, so a
 * 600m transfer stops beating an extra boarding.
 *
 * Undefined for the default, so the search runs on DEFAULT_RANK_WEIGHTS exactly
 * as it did before this existed. AVERAGE is that default, so it is spelled the
 * same way an absent param is.
 */
function walkingWeights(walking?: WalkingPreference): RankWeights | undefined {
  return walking === undefined || walking === 'AVERAGE' ? undefined : weightsForWalking(walking)
}

/*
 * The trips search itself: endpoints, exclusions, time, walking and fares
 * resolved exactly as /_internal/trips resolves them, then the engine.
 *
 * Exported for the route regression suite (routes/trips.regression.test.ts),
 * which has to ask the question the app asks. A copy of these options in the
 * test would drift the first time one of them changed here.
 */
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
  /*
   * Each endpoint as the whole place it belongs to (utils/places.ts): a rider
   * asking for LRT Rasuna Said has arrived at the TJ halte stacked on it, and
   * either side of an "Arah" halte is the same stop.
   */
  const endpoints = endpointsFor(places, fromId, toId)
  const excluded = excludedLines(modes, endpoints)
  const journeys = router.findRoutes(fromId, toId, {
    ...endpoints,
    /*
     * When the rider is travelling, which decides both which lines are
     * running at all and how often they come. Omitting these is what the
     * search did before service hours existed.
     */
    ...timeOptions(context, observed),
    /*
     * Lines the rider will not board. Boarding-only, so a walk between two
     * haltes is still offered and a ride already under way is never cut.
     */
    excludeLines: excluded,
    /*
     * Reorders the front; never prunes it. A rider who walks slowly still
     * gets the footbridge route offered, just ranked below the alternatives.
     */
    weights: walkingWeights(walking),
    /*
     * Pricing the journeys is what makes the CHEAPEST label reachable at all —
     * without a scorer every journey's `fare` criterion is null and the axis
     * is skipped as incomparable.
     *
     * The legs are merged first, exactly as planJourney merges them, so the
     * fare a label was decided on and the fare the rider sees are computed
     * over the same decomposition. Scoring raw legs would let them disagree.
     */
    scoreFare: legs => summarizeFares(mergeInterlinedLegs([...legs]), context).totalFare
  }).filter(journey => ridesAirportPairsOnly(journey.legs))
  return { endpoints, excluded, journeys }
}

type JourneyContext = Context<{ Bindings: Bindings }>

/*
 * How /trips and /otw answer, the same but for the shape sent: one search, one
 * cache scope and one timing pass, so the two can never disagree about a trip.
 * `notes` keeps what the steps are built from on the cached legs.
 */
const tripsOptions = (c: JourneyContext, { notes }: { notes: boolean }): Omit<JourneyEndpointOptions<TripResult>, 'keyPrefix'> => ({
  /*
   * Both params change the ANSWER — one excludes lines, the other reorders the
   * front — so both join the key, or a rider is served someone else's route
   * from a 20-hour entry. Undefined for a default search, which keeps that key
   * byte-identical to the one before either existed and every warm entry warm.
   */
  /*
   * Clock times go on here, not in `build` — so they are applied to a cached
   * body as well as a fresh one, and never written into KV. The route is the
   * cacheable half; the vehicle you catch is the per-request half.
   */
  retime: async (result, c) => {
    const context = parseFareContext(c.req.query('paymentMethod'), c.req.query('at'))
    return retimeTrips(
      result,
      await getRouter(c.env.DB),
      context,
      /*
       * The same preference the search ranks by, used here as a SPEED: how fast
       * this rider crosses a station decides which connections they make, and so
       * how long the journey takes. Already part of the cache scope below, so a
       * slow rider's timings can never be served to a brisk one.
       */
      walkingPreference(c.req.query('walking')),
      /*
       * TransJakarta estimates, per request like the times: the mode this
       * request started with (utils/observedFlag.ts), and the waits the search
       * itself charged, under the same observed-headway regime.
       */
      {
        mode: observedRuntimesModeFor(c.req.raw),
        ...estimateInputs(context, observedHeadwaysEnabledFor(c.req.raw))
      }
    )
  },
  scope: (c) => {
    const walking = walkingPreference(c.req.query('walking'))
    const parts = [
      c.req.query('modes') === 'rail' ? 'rail' : null,
      walking === 'AVERAGE' ? null : walking,
      /*
       * The observed-headway kill switch changes the ANSWER (waits, and with
       * them which route wins), so it is part of the key. Absent while the
       * values are on, which is the normal case, so flipping the switch off
       * sends requests to a separate namespace and flipping it back finds the
       * warm entries again instead of 20 hours of the wrong regime.
       */
      observedHeadwaysEnabledFor(c.req.raw) ? null : 'obs-off'
    ].filter(Boolean)
    return parts.length > 0 ? parts.join('+') : undefined
  },
  /*
   * The same phase timings as /fares, and the more interesting of the two: this
   * is the multi-criteria search, roughly ten times the work of findRoute. If
   * routing is ever going to dominate a request, it is here rather than there.
   */
  build: async ({ router, timing, context, fromId, toId, hydrate, transferExits }) => {
    // The same captured value the cache scope above keyed this body on.
    const observed = observedHeadwaysEnabledFor(c.req.raw)
    const placeIndex = await getPlaceIndex(c.env.DB)
    const { endpoints, excluded, journeys: routed } = timing.measureSync('route', () => searchTrips(router, fromId, toId, {
      places: placeIndex,
      context,
      modes: c.req.query('modes'),
      walking: walkingPreference(c.req.query('walking')),
      observed
    }))
    /*
     * findRoutes reports "no route" as an empty front, where findRoute returns
     * null. An empty front has two very different causes, and the rider needs
     * them told apart: either nothing connects these stations at all, or
     * everything that does is shut right now.
     *
     * The second is only worth asking about when the search was time-filtered
     * in the first place, and only costs anything when the answer was empty —
     * so the probe sits behind both conditions rather than on the hot path.
     */
    if (routed.length === 0) {
      const reopening = timing.measureSync('reopen', () => nextServiceAt(router, fromId, toId, context, excluded, endpoints, observed))
      if (!reopening) return null
      return {
        outcome: 'CLOSED' as const,
        nextServiceAt: wibIsoString(reopening.at)
      }
    }

    const plans = timing.measureSync('plan', () => routed.map(journey => planJourney(journey.legs, journey.criteria, journey.labels, context)))

    /*
     * One batched lookup across every journey, which is why planJourney reports
     * the ids it needs instead of resolving names itself. Journeys between the
     * same pair overlap heavily, so the union is barely larger than a single
     * journey's set, and a query per journey would cost more than the search
     * that produced them.
     */
    /*
     * With coordinates, which /fares leaves off: the app's trip mode confirms a
     * rider's stop from a fix near it, and routing-only haltes are absent from
     * `/stations`, so this answer is the only place their coordinates reach it.
     */
    const [namer, exitsOf] = await Promise.all([
      // The asked-for ends too: an answer may end at a place-equivalent member
      // (TJ Kota for KCI-JAKK) and never pass the station the title names.
      hydrate([...new Set([fromId, toId, ...plans.flatMap(p => p.stationIds)])], { coordinates: true }),
      transferExits()
    ])

    return timing.measureSync('assemble', () => ({
      from: namer.ref(fromId),
      to: namer.ref(toId),
      journeys: plans.map(plan => assembleJourney(plan, namer, context, exitsOf, { notes }))
    }))
  }
})

app.get('/trips/:from/:to', async c => handleJourneyRequest<TripResult>(c, getRouter, parseFareContext, {
  keyPrefix: 'trips',
  ...tripsOptions(c, { notes: false })
}))

/*
 * The same journeys as the steps a rider takes, for OTW on the web and Android.
 * See docs/trip-events.md. `inside=1` (already past the origin's gates) only
 * changes the opening steps, so it is read here and never joins the cache key.
 */
app.get('/otw/:from/:to', async c => handleJourneyRequest<TripResult>(c, getRouter, parseFareContext, {
  keyPrefix: 'otw',
  ...tripsOptions(c, { notes: true }),
  render: (result, c) => toOtwResult(result, {
    inside: c.req.query('inside') === '1',
    walking: walkingPreference(c.req.query('walking'))
  })
}))

export default app
