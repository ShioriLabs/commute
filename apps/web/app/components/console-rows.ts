import type { Searchable } from '@commute/schemas'
import type { RecentEntry } from 'utils/recents'
import { rankSearchables } from './search-sheet/rank-searchables'

const ROWS_SHOWN = 30

/** Best first. Under two letters: recent, then saved places. */
export function consoleRows(searchables: readonly Searchable[], query: string, recents: readonly RecentEntry[], saved: readonly string[]): Searchable[] {
  const trimmed = query.trim()
  if (trimmed.length >= 2) return rankSearchables(searchables, trimmed).slice(0, ROWS_SHOWN)

  const byKey = new Map<string, Searchable>()
  for (const searchable of searchables) {
    const id = searchable.data?.['station-id'] ?? searchable.data?.['hub-id']
    if (id) byKey.set(`${searchable.type}:${id}`, searchable)
  }
  const keys = [...recents.map(entry => `${entry.type}:${entry.id}`), ...saved.map(id => `STATION:${id}`)]
  return [...new Set(keys)].flatMap(key => byKey.get(key) ?? [])
}

/** Rows grow up from the prompt, so ↑ goes to the next best. Stops at both ends. */
export function moveActive(key: string, active: number, count: number): number | null {
  if (count === 0) return null
  if (key === 'ArrowUp') return Math.min(active + 1, count - 1)
  if (key === 'ArrowDown') return Math.max(active - 1, 0)
  return null
}
