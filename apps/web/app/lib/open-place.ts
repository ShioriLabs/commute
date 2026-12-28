import type { Searchable } from '@commute/schemas'
import type { Location } from 'react-router'
import type { FareCriteria } from 'utils/fare-criteria'

/** Asks the page to show a place or a route where it is. When no page takes it, navigate. */
export const OPEN_PLACE_EVENT = 'commute:open-place'

export interface RoutePair {
  from: string
  to: string
  /** The option to open, and which of its trains. Temukan only. */
  journey?: string
  boardsAt?: string
  /** The time to ask for, this once. Left out, the rider's own. */
  when?: Pick<FareCriteria, 'fareTime' | 'timeMode'>
}

/** What Temukan opens on: a route, or one end of it. */
export type RouteAsk = Partial<RoutePair>

/** Null on an entry that asks for nothing. */
export function routeAskOf(location: Location): RouteAsk | null {
  return (location.state as { route?: RouteAsk } | null)?.route ?? null
}

export type Place
  = | { kind: 'station', id: string }
    | { kind: 'hub', slug: string }
    | { kind: 'line', key: string }
    | { kind: 'route', pair: RoutePair }

export function placeOf(searchable: Searchable): Place | null {
  if (searchable.type === 'LINE') return { kind: 'line', key: `${searchable.operator}:${searchable.line.lineCode}` }
  if (searchable.type === 'HUB') {
    const slug = searchable.data?.['hub-id']
    return slug ? { kind: 'hub', slug } : null
  }
  const id = searchable.data?.['station-id']
  return id ? { kind: 'station', id } : null
}

/** True when the page took it. */
export function requestPlace(place: Place): boolean {
  return !window.dispatchEvent(new CustomEvent<Place>(OPEN_PLACE_EVENT, { detail: place, cancelable: true }))
}
