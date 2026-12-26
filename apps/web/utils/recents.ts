const STORAGE_KEY = 'recently-searched'
const MAX_ENTRIES = 8

export interface RecentEntry {
  type: 'STATION' | 'HUB'
  id: string // station.id, or hub.slug
  /** Missing on old entries. */
  at?: number
}

/** Old entries are plain ids, so read them as stations. */
export function readRecents(): RecentEntry[] {
  const raw = localStorage.getItem(STORAGE_KEY) ?? '[]'
  try {
    const parsed = JSON.parse(raw) as Array<string | RecentEntry>
    return parsed
      .map(entry => typeof entry === 'string' ? { type: 'STATION' as const, id: entry } : entry)
      .filter(entry => entry && typeof entry.id === 'string')
  } catch {
    return []
  }
}

export function recordRecent(entry: RecentEntry): void {
  const recents = [
    { type: entry.type, id: entry.id, at: Date.now() },
    ...readRecents().filter(item => !(item.type === entry.type && item.id === entry.id))
  ].slice(0, MAX_ENTRIES)

  localStorage.setItem(STORAGE_KEY, JSON.stringify(recents))
}

export function clearRecents(): void {
  localStorage.setItem(STORAGE_KEY, '[]')
}

/** Apart, so routes never push stations out. A to B and B to A are two entries. */
const ROUTES_STORAGE_KEY = 'recent-routes'
const MAX_ROUTE_ENTRIES = 5

export interface RecentRoute {
  from: string
  to: string
  /** See RecentEntry.at. */
  at?: number
}

export function readRecentRoutes(): RecentRoute[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(ROUTES_STORAGE_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is RecentRoute =>
      typeof entry === 'object' && entry !== null
      && typeof (entry as RecentRoute).from === 'string'
      && typeof (entry as RecentRoute).to === 'string')
  } catch {
    return []
  }
}

export function recordRecentRoute(route: RecentRoute): void {
  try {
    const routes = [
      { from: route.from, to: route.to, at: Date.now() },
      ...readRecentRoutes().filter(item => !(item.from === route.from && item.to === route.to))
    ].slice(0, MAX_ROUTE_ENTRIES)
    localStorage.setItem(ROUTES_STORAGE_KEY, JSON.stringify(routes))
  } catch {
    // Storage failed; it doesn't matter here.
  }
}

export function clearRecentRoutes(): void {
  localStorage.setItem(ROUTES_STORAGE_KEY, '[]')
}

export function clearHistory(): void {
  clearRecents()
  clearRecentRoutes()
}

/** Both lists, newest first. Entries without a time go last. */
export type HistoryItem
  = | { kind: 'place', entry: RecentEntry }
    | { kind: 'route', route: RecentRoute }

const stampOf = (item: HistoryItem) => (item.kind === 'place' ? item.entry.at : item.route.at)

export function mergeHistory(recents: RecentEntry[], routes: RecentRoute[]): HistoryItem[] {
  const items: HistoryItem[] = [
    ...recents.map(entry => ({ kind: 'place' as const, entry })),
    ...routes.map(route => ({ kind: 'route' as const, route }))
  ]
  // The sort is stable, so these keep their order.
  return items.sort((a, b) => {
    const atA = stampOf(a)
    const atB = stampOf(b)
    if (atA === undefined && atB === undefined) return 0
    if (atA === undefined) return 1
    if (atB === undefined) return -1
    return atB - atA
  })
}
