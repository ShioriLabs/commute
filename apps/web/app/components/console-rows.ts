import type { Operator } from '@commute/constants'
import type { Searchable } from '@commute/schemas'
import type { RecentEntry } from 'utils/recents'
import { rankSearchables } from './search-sheet/rank-searchables'

const ROWS_SHOWN = 30

/** What can go before a code, as in `kcisud`. Longest first, so LRTJBDB isn't read as LRTJ. */
const PREFIXES: [string, Operator[]][] = [
  ['lrtjbdb', ['LRTJBDB']],
  ['apcgk', ['APCGK']],
  ['mrtj', ['MRTJ']],
  ['lrtj', ['LRTJ']],
  ['kci', ['KCI']],
  ['krl', ['KCI']],
  ['mrt', ['MRTJ']],
  ['lrt', ['LRTJ', 'LRTJBDB']],
  ['tj', ['TJ']]
]

/** A station's or line's code. Hubs have none. */
export function codeOf(searchable: Searchable): string | undefined {
  if (searchable.type === 'LINE') return searchable.line.lineCode
  if (searchable.type === 'HUB') return undefined
  return searchable.data?.['station-id']?.split('-')[1]
}

/** Exact codes first, then codes that start with `query`, then names. */
function rankByCode(searchables: readonly Searchable[], query: string): Searchable[] {
  const code = (searchable: Searchable) => codeOf(searchable)?.toLowerCase()
  return [
    ...searchables.filter(searchable => code(searchable) === query),
    ...searchables.filter(searchable => code(searchable)?.startsWith(query)),
    ...rankSearchables(searchables, query)
  ]
}

/** `kcisud`, `kci sud` or `mrt blok m`: within that operator. Empty without a prefix. */
function rankInOperator(searchables: readonly Searchable[], query: string): Searchable[] {
  const [prefix, operators] = PREFIXES.find(([prefix]) => query.startsWith(prefix)) ?? []
  if (!prefix || !operators) return []
  const own = searchables.filter(searchable => searchable.type !== 'HUB' && operators.includes(searchable.operator as Operator))
  return rankByCode(own, query.slice(prefix.length).replace(/^[\s-]+/, ''))
}

/** Best first. Under two letters: recent, then saved places. */
export function consoleRows(searchables: readonly Searchable[], query: string, recents: readonly RecentEntry[], saved: readonly string[]): Searchable[] {
  const trimmed = query.trim()
  if (trimmed.length >= 2) {
    const lower = trimmed.toLowerCase()
    const rows = [
      ...rankInOperator(searchables, lower),
      ...searchables.filter(searchable => codeOf(searchable)?.toLowerCase() === lower),
      ...rankSearchables(searchables, trimmed)
    ]
    return [...new Set(rows)].slice(0, ROWS_SHOWN)
  }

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
