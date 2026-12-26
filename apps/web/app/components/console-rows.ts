import type { Operator } from '@commute/constants'
import type { Searchable, SearchableLine } from '@commute/schemas'
import type { RecentEntry } from 'utils/recents'
import type { RoutePair } from '~/lib/open-place'
import { sortMixedLinesForDisplay } from '~/utils/lines'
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

export type ConsoleRow
  = | { kind: 'place', place: Searchable }
    | { kind: 'route', from: Searchable, to: Searchable }

const DESTINATIONS_SHOWN = 6
/** Other readings of the origin, such as `dka`, which two stations share. */
const ORIGINS_SHOWN = 3

function searchPlaces(searchables: readonly Searchable[], query: string): Searchable[] {
  return [...new Set([
    ...rankInOperator(searchables, query),
    ...searchables.filter(searchable => codeOf(searchable)?.toLowerCase() === query),
    ...rankSearchables(searchables, query)
  ])]
}

/** Only a station can be an end. */
const isStation = (searchable: Searchable) => searchable.type === 'STATION'

/** Stations named exactly by a code, with or without the operator. */
function stationsByCode(searchables: readonly Searchable[], token: string): Searchable[] {
  const [prefix, operators] = PREFIXES.find(([prefix]) => token.startsWith(prefix) && token !== prefix) ?? []
  return searchables.filter((searchable) => {
    if (searchable.type !== 'STATION') return false
    const code = codeOf(searchable)?.toLowerCase()
    return code === token || (!!prefix && !!operators?.includes(searchable.operator as Operator) && code === token.slice(prefix.length))
  })
}

/** The best origin with every destination, then the other origins with the best one. */
function pairUp(origins: readonly Searchable[], destinations: readonly Searchable[]): ConsoleRow[] {
  const pairs = [
    ...destinations.slice(0, DESTINATIONS_SHOWN).map(to => ({ from: origins[0], to })),
    ...origins.slice(1, ORIGINS_SHOWN).map(from => ({ from, to: destinations[0] }))
  ]
  return pairs.flatMap(({ from, to }) => (from && to && from !== to ? [{ kind: 'route' as const, from, to }] : []))
}

/** What the rider has searched and saved. */
export interface ConsoleMemory {
  recents: readonly RecentEntry[]
  saved: readonly string[]
  routes: readonly RoutePair[]
}

const startsWord = (keyword: string, query: string) => ` ${keyword}`.includes(` ${query}`)

/** Whether `query` is in the name, not a typo of it. The operator may come first. */
function isInName(place: Searchable, query: string): boolean {
  if (place.keywords.some(keyword => startsWord(keyword, query))) return true
  const [prefix, operators] = PREFIXES.find(([prefix]) => query.startsWith(prefix)) ?? []
  if (!prefix || !operators || place.type === 'HUB' || !operators.includes(place.operator as Operator)) return false
  const rest = query.slice(prefix.length).trim()
  return rest === '' || place.keywords.some(keyword => startsWord(keyword, rest))
}

/** `kci sud mrt blm` to `kcisud` and `mrtblm`. */
function toTokens(query: string): string[] {
  const tokens: string[] = []
  for (const word of query.split(/\s+/)) {
    const last = tokens.at(-1)
    if (last !== undefined && PREFIXES.some(([prefix]) => prefix === last)) tokens[tokens.length - 1] = last + word
    else tokens.push(word)
  }
  return tokens
}

/** One end typed without "ke". Never a typo, or any two words would make a route. */
function sureStations(searchables: readonly Searchable[], query: string): Searchable[] {
  const byCode = stationsByCode(searchables, query.replace(/\s+/g, ''))
  if (byCode.length > 0) return byCode
  return searchPlaces(searchables, query).filter(place => isStation(place) && isInName(place, query))
}

/** Past destinations from here, then saved, recent and popular stations. `letter` narrows them. */
function suggestDestinations(searchables: readonly Searchable[], origin: Searchable, letter: string, memory: ConsoleMemory): Searchable[] {
  const originId = origin.data?.['station-id']
  const byId = new Map(searchables.filter(isStation).map(place => [place.data?.['station-id'], place]))
  const known = [
    ...memory.routes.filter(route => route.from === originId).map(route => route.to),
    ...memory.saved,
    ...memory.recents.filter(entry => entry.type === 'STATION').map(entry => entry.id)
  ].flatMap(id => byId.get(id) ?? [])
  const popular = searchables.filter(isStation).sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
  return [...new Set([...known, ...popular])]
    .filter(place => place !== origin && place.title.toLowerCase().startsWith(letter))
    .slice(0, DESTINATIONS_SHOWN)
}

/** `cikini ke gondangdia`. */
function routeByKe(searchables: readonly Searchable[], query: string, memory: ConsoleMemory): ConsoleRow[] | null {
  const match = /^\s*(\S.+?)\s+(?:ke|->|→|>)(?:\s+(.*))?$/i.exec(query)
  if (!match) return null
  const origins = searchPlaces(searchables, match[1]!.toLowerCase()).filter(isStation)
  const destination = (match[2] ?? '').trim().toLowerCase()
  if (destination.length >= 2) return pairUp(origins, searchPlaces(searchables, destination).filter(isStation))
  return origins[0] ? pairUp(origins.slice(0, 1), suggestDestinations(searchables, origins[0], destination, memory)) : []
}

/** `kcisud mrtblm`, `cikini gondangdia` or `mri blok m`: the first split where both sides are stations. */
function routeBySplit(searchables: readonly Searchable[], query: string, memory: ConsoleMemory): ConsoleRow[] {
  const words = query.split(/\s+/)
  for (let at = 1; at < words.length; at++) {
    const from = words.slice(0, at).join(' ')
    const to = words.slice(at).join(' ')
    // An operator alone is not an origin.
    if (from.length < 2 || PREFIXES.some(([prefix]) => prefix === from)) continue
    const origins = sureStations(searchables, from)
    if (!origins[0]) continue
    const rows = to.length === 1
      ? pairUp(origins.slice(0, 1), suggestDestinations(searchables, origins[0], to, memory))
      : pairUp(origins, sureStations(searchables, to))
    if (rows.length > 0) return rows
  }
  return []
}

/** Best first. Under two letters: recent, then saved places. */
export function consoleRows(searchables: readonly Searchable[], query: string, memory: ConsoleMemory): ConsoleRow[] {
  const toRow = (place: Searchable): ConsoleRow => ({ kind: 'place', place })
  const trimmed = query.trim().toLowerCase()
  if (trimmed.length >= 2) {
    const places = searchPlaces(searchables, trimmed)
    // A real name always wins, half-typed too.
    if (places.some(place => isInName(place, trimmed))) return places.slice(0, ROWS_SHOWN).map(toRow)
    const byKe = routeByKe(searchables, query, memory)
    if (byKe) return byKe
    const routes = routeBySplit(searchables, trimmed, memory)
    // `tana abang` is more likely a typo than a route, unless it starts with a code.
    const byCode = stationsByCode(searchables, toTokens(trimmed)[0] ?? '').length > 0
    const rows = byCode ? [...routes, ...places.map(toRow)] : [...places.map(toRow), ...routes]
    return rows.slice(0, ROWS_SHOWN)
  }

  const byKey = new Map<string, Searchable>()
  for (const searchable of searchables) {
    const id = searchable.data?.['station-id'] ?? searchable.data?.['hub-id']
    if (id) byKey.set(`${searchable.type}:${id}`, searchable)
  }
  const keys = [...memory.recents.map(entry => `${entry.type}:${entry.id}`), ...memory.saved.map(id => `STATION:${id}`)]
  return [...new Set(keys)].flatMap(key => byKey.get(key) ?? []).map(toRow)
}

/** The airport line only carries airport trips, so it comes last. */
const AIRPORT_LINE = 'KCI:A'

/** A line both ends share, else the origin's first. */
export function routeLine(from: Searchable, to: Searchable): SearchableLine | undefined {
  const keyOf = (line: SearchableLine) => `${line.operator}:${line.lineCode}`
  const linesOf = (place: Searchable) => (place.type === 'LINE' ? [place.line] : sortMixedLinesForDisplay(place.lines))
  const there = new Set(linesOf(to).map(keyOf))
  const own = linesOf(from)
  const shared = own.filter(line => there.has(keyOf(line)))
  const city = (line: SearchableLine) => keyOf(line) !== AIRPORT_LINE
  return shared.find(city) ?? shared[0] ?? own.find(city) ?? own[0]
}

/** Rows grow up from the prompt, so ↑ goes to the next best. Stops at both ends. */
export function moveActive(key: string, active: number, count: number): number | null {
  if (count === 0) return null
  if (key === 'ArrowUp') return Math.min(active + 1, count - 1)
  if (key === 'ArrowDown') return Math.max(active - 1, 0)
  return null
}
