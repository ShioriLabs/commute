import { fareQueryParams, type FareCriteria } from './fare-criteria'

/** Always build the link from the pair, never from the current URL. Only /fare has previews. */
export function buildFareShareUrl(
  fromId: string | null | undefined,
  toId: string | null | undefined,
  origin: string,
  criteria?: FareCriteria,
  journeyKey?: string | null
): string | null {
  const path = buildFarePath(fromId, toId, criteria, journeyKey)
  if (!path) return null
  return new URL(path, origin).toString()
}

/** For links inside the app. Use <Link>, never <a>, which reloads everything. */
export function buildFarePath(
  fromId: string | null | undefined,
  toId: string | null | undefined,
  criteria?: FareCriteria,
  // The open route, only in shared links. Never put it in the address bar.
  journeyKey?: string | null
): string | null {
  if (!fromId || !toId) return null
  // Encodes ids too.
  const params = new URLSearchParams({ from: fromId, to: toId })
  // So the link shows the same fare. Defaults add nothing.
  if (criteria) {
    for (const [key, value] of fareQueryParams(criteria)) params.set(key, value)
  }
  if (journeyKey) params.set('j', journeyKey)
  return `/fare?${params.toString()}`
}

/** Only the destination; /fare then asks for the origin. Never share this. */
export function buildFareDestinationPath(toId: string | null | undefined): string | null {
  if (!toId) return null
  return `/fare?${new URLSearchParams({ to: toId }).toString()}`
}

/** Only the origin; /fare then asks for the destination. Never share this. */
export function buildFareOriginPath(fromId: string | null | undefined): string | null {
  if (!fromId) return null
  return `/fare?${new URLSearchParams({ from: fromId }).toString()}`
}
