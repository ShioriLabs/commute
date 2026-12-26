import { fareQueryParams, type FareCriteria } from 'utils/fare-criteria'

// The fare request, shared by /fare, the search sheet and the map, so SWR sends it once.

export const FARE_SWR_CONFIG = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: false,
  shouldRetryOnError: false
}

/**
 * Null without two different ends. The criteria are part of the key. Never use the public `/fares`,
 * which others embed.
 */
export function tripApiUrl(
  fromId: string | null | undefined,
  toId: string | null | undefined,
  criteria?: FareCriteria
): string | null {
  if (!fromId || !toId || fromId === toId) return null
  const query = criteria ? fareQueryParams(criteria).toString() : ''
  return new URL(
    `/_internal/otw/${fromId}/${toId}${query ? `?${query}` : ''}`,
    import.meta.env.VITE_API_BASE_URL
  ).href
}
