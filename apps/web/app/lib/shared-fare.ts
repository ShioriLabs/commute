import type { FareResult, OtwJourney, OtwResult } from '@commute/schemas'
import { vocabFor } from './page-titles'

/*
 * The one fare a shared link stands for: what link previews, bots and the OG
 * image (apps/opengraph) quote. From the app's own planner, never `/fares`,
 * which knows a single route and priced it differently from the page it opened.
 * Shared with Workers, so keep the imports relative or type-only.
 */
export interface SharedRide {
  line: string
  /** Every line the ride can be taken on: more than one where they share a track. */
  lines: string[]
  operator: string
  from: string
  to: string
  headsign: string | null
}

export interface SharedFare {
  rides: SharedRide[]
  fare: number
  /** The rush hour fare, when it differs. Only LRT Jabodebek's does. */
  peakFare: number | null
}

// An ordinary Tuesday, so the answer never depends on when a bot came by.
const OFF_PEAK_AT = '2026-12-08T12:00:00+07:00'
const PEAK_AT = '2026-12-08T08:00:00+07:00'

// What changes the answer in a shared link (utils/fare-criteria.ts). `at` is
// left out: the app doesn't read it back from a link either.
const CRITERIA = ['paymentMethod', 'modes', 'walking']

/** The params of a shared link that pick its price: the criteria and the route's key. */
export function sharedFareParams(search: URLSearchParams): URLSearchParams {
  return new URLSearchParams([...CRITERIA, 'j'].flatMap((name) => {
    const value = search.get(name)
    return value ? [[name, value]] : []
  }))
}

export function ridesOf(steps: OtwJourney['steps']): SharedRide[] {
  const rides: SharedRide[] = []
  let staying = false
  for (const step of steps) {
    if (step.type === 'STAY') staying = true
    if (step.type !== 'RIDE') continue
    const from = step.stops[0]?.name ?? ''
    const to = step.stops.at(-1)?.name ?? ''
    const last = rides.at(-1)
    // The same train under a new number: the rider never gets off.
    if (staying && last) last.to = to
    else rides.push({ line: step.line, lines: step.serviceLines?.map(ref => ref.line) ?? [step.line], operator: step.operator, from, to, headsign: step.headsign ?? null })
    staying = false
  }
  return rides
}

/** What the rider boards, in order: ["KRL", "MRT"]. */
export function modesOf(rides: SharedRide[]): string[] {
  return rides
    .map(ride => ride.line === 'KCI:A' ? 'KA Bandara' : vocabFor(ride.operator).mode)
    .filter((mode, i, all) => mode !== all[i - 1])
}

/** Null when there is nothing to quote: no route, no known fare, or only a walk ("Rp0" reads as a free train). */
export async function fetchSharedFare(base: string, fromId: string, toId: string, search: URLSearchParams): Promise<SharedFare | null> {
  const get = async <T>(path: string, params: URLSearchParams): Promise<T | null> => {
    try {
      // The Origin exempts us from the API's rate limit, which one busy bot would use up.
      const res = await fetch(`${base}${path}?${params}`, { headers: { Origin: 'https://commute.shiorilabs.id' } })
      return res.ok ? (await res.json() as { data?: T }).data ?? null : null
    } catch {
      return null
    }
  }

  const params = sharedFareParams(search)
  params.delete('j')
  params.set('at', OFF_PEAK_AT)
  const journeys = (await get<OtwResult>(`/_internal/otw/${encodeURIComponent(fromId)}/${encodeURIComponent(toId)}`, params))?.journeys ?? []
  const journey = journeys.find(({ key }) => key === search.get('j')) ?? journeys[0]
  if (!journey || journey.totalFare === null) return null
  const rides = ridesOf(journey.steps)
  if (rides.length === 0) return null

  // Each LRT ride priced alone: at rush hour the planner often drops this route for others.
  const extras = await Promise.all(journey.segments.filter(segment => segment.operator === 'LRTJBDB').map(async ({ from, to, fare }) => {
    const alone = await get<FareResult>(`/fares/${from.id}/${to.id}`, new URLSearchParams({ at: PEAK_AT }))
    const peak = alone?.segments.length === 1 ? alone.segments[0]?.fare ?? null : null
    return peak === null || fare === null ? 0 : peak - fare
  }))
  const extra = extras.reduce((sum, each) => sum + each, 0)
  return { rides, fare: journey.totalFare, peakFare: extra === 0 ? null : journey.totalFare + extra }
}
