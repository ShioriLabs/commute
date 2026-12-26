import type { FareResult, OtwJourney, OtwResult } from '@commute/schemas'
import { vocabFor } from './page-titles'

/**
 * The fare a shared link shows, for previews, bots and apps/opengraph. From the planner, never
 * `/fares`, whose price differs. Shared with Workers: relative or type-only imports.
 */
export interface SharedRide {
  line: string
  /** Several where they share a track. */
  lines: string[]
  operator: string
  from: string
  to: string
  headsign: string | null
}

export interface SharedFare {
  rides: SharedRide[]
  fare: number
  /** When it differs. Only LRT Jabodebek's does. */
  peakFare: number | null
}

/** TransJakarta's new fare. Same date as apps/api/src/operators/tj/fares.ts. */
const NEW_TARIFF_FROM = Date.parse('2027-01-02T00:00:00+07:00')

/** An ordinary Tuesday on today's tariff, so the answer varies only when prices do. */
const quoteDay = () => Date.now() >= NEW_TARIFF_FROM ? '2027-01-12' : '2026-12-08'

/** What changes the price. See utils/fare-criteria.ts. `at` isn't read from a link. */
const CRITERIA = ['paymentMethod', 'modes', 'walking']

/** The criteria and the route's key. */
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
    // The same train under a new number.
    if (staying && last) last.to = to
    else rides.push({ line: step.line, lines: step.serviceLines?.map(ref => ref.line) ?? [step.line], operator: step.operator, from, to, headsign: step.headsign ?? null })
    staying = false
  }
  return rides
}

/** In order: ["KRL", "MRT"]. */
export function modesOf(rides: SharedRide[]): string[] {
  return rides
    .map(ride => ride.line === 'KCI:A' ? 'KA Bandara' : vocabFor(ride.operator).mode)
    .filter((mode, i, all) => mode !== all[i - 1])
}

/** Null without a route, a known fare or a ride. "Rp0" would look free. */
export async function fetchSharedFare(base: string, fromId: string, toId: string, search: URLSearchParams): Promise<SharedFare | null> {
  const get = async <T>(path: string, params: URLSearchParams): Promise<T | null> => {
    try {
      // The Origin skips the API's rate limit.
      const res = await fetch(`${base}${path}?${params}`, { headers: { Origin: 'https://commute.shiorilabs.id' } })
      return res.ok ? (await res.json() as { data?: T }).data ?? null : null
    } catch {
      return null
    }
  }

  const params = sharedFareParams(search)
  params.delete('j')
  const day = quoteDay()
  params.set('at', `${day}T12:00:00+07:00`)
  const journeys = (await get<OtwResult>(`/_internal/otw/${encodeURIComponent(fromId)}/${encodeURIComponent(toId)}`, params))?.journeys ?? []
  const journey = journeys.find(({ key }) => key === search.get('j')) ?? journeys[0]
  if (!journey || journey.totalFare === null) return null
  const rides = ridesOf(journey.steps)
  if (rides.length === 0) return null

  /** Price each LRT ride alone; the planner drops this route at rush hour. */
  const extras = await Promise.all(journey.segments.filter(segment => segment.operator === 'LRTJBDB').map(async ({ from, to, fare }) => {
    const alone = await get<FareResult>(`/fares/${from.id}/${to.id}`, new URLSearchParams({ at: `${day}T08:00:00+07:00` }))
    const peak = alone?.segments.length === 1 ? alone.segments[0]?.fare ?? null : null
    return peak === null || fare === null ? 0 : peak - fare
  }))
  const extra = extras.reduce((sum, each) => sum + each, 0)
  return { rides, fare: journey.totalFare, peakFare: extra === 0 ? null : journey.totalFare + extra }
}
