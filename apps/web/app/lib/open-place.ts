import type { Searchable } from '@commute/schemas'

/** Asks the page to show a place where it is. The map takes it; elsewhere the link opens. */
export const OPEN_PLACE_EVENT = 'commute:open-place'

export type Place
  = | { kind: 'station', id: string }
    | { kind: 'hub', slug: string }
    | { kind: 'line', key: string }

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
