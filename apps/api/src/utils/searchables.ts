import { HUB_KIND_LABEL, HubKind, Operator, OPERATORS } from '@commute/constants'
import { Line } from 'models/line'
import { ALL_LINES } from 'utils/line'
import { lineKey } from 'utils/ids'
import { searchAliases } from 'utils/search-aliases'

// Build the search index for /_internal/searchables, in the web app's `Searchable` shape. Pure.

export type SearchableType = 'STATION' | 'LINE' | 'HUB'

/** Fields every entry carries. */
interface SearchableBase {
  title: string
  to: string
  /** Lowercased match targets, some of which the client can't derive. */
  keywords: string[]
  subtitle?: string
  data?: Record<string, string>
  /** Popularity. Omitted when 0. */
  score?: number
}

/** Keys such as "KCI:C", resolved in the response's `lines`. */
export interface SearchableStation extends SearchableBase {
  type: 'STATION'
  /** Send it, so clients don't parse it out of `to`. */
  operator: Operator
  lineKeys: string[]
}

export interface SearchableHub extends SearchableBase {
  type: 'HUB'
  /** No `operator`: a hub can span several. */
  lineKeys: string[]
}

export interface SearchableLineEntry extends SearchableBase {
  type: 'LINE'
  operator: Operator
  /** One key: a line entry is one line. */
  lineKey: string
}

export type Searchable = SearchableStation | SearchableHub | SearchableLineEntry

export interface SearchableLine {
  name: string
  /** Bare code, for the roundel. */
  lineCode: string
  colorCode: string
  operator: Operator
}

export interface SearchableIndex {
  lines: Record<string, SearchableLine>
  items: Searchable[]
}

/** What the builder needs of a station. */
export interface IndexableStation {
  id: string
  /** Display name. */
  name: string
  /** The operator's spelling, a search alias. */
  officialName: string
  code: string
  regionCode: string
  searchable: boolean
  score: number
  operator: Operator
  /** E.g. `KCI:C`. */
  lines: readonly string[]
}

export interface IndexableHub {
  slug: string
  name: string
  kind: HubKind
  score: number
  /** Keys carry the operator, so a hub can span several. */
  members: readonly {
    name: string
    officialName: string
    code: string
    operator: Operator
    lines: readonly string[]
  }[]
}

/** Fold "Arah" pairs into one result. Keep the union of their lines; the sides often differ. */
const ARAH_SUFFIX = /\s+Arah\s+(Utara|Selatan|Timur|Barat)$/i

/** "Kali Grogol Arah Utara" to "Kali Grogol". */
export function directionalBaseName(name: string): string {
  return name.replace(ARAH_SUFFIX, '')
}

function lowercasedKeywords(values: (string | null | undefined)[]): string[] {
  const seen = new Set<string>()
  for (const value of values) {
    if (!value) continue
    seen.add(value.toLowerCase())
  }
  return Array.from(seen)
}

// Fold directional pairs by operator and base name. Keeps input order.
/** Base name for an "Arah" halte, else the station's id. utils/places.ts must use this too. */
export function directionalGroupKey(station: { id: string, operator: string, officialName: string }): string {
  return ARAH_SUFFIX.test(station.officialName)
    ? `${station.operator}:${directionalBaseName(station.officialName)}`
    : `id:${station.id}`
}

function groupDirectionalStations(stations: IndexableStation[]): IndexableStation[][] {
  const groups = new Map<string, IndexableStation[]>()
  const order: string[] = []

  for (const station of stations) {
    const key = directionalGroupKey(station)

    let group = groups.get(key)
    if (!group) {
      group = []
      groups.set(key, group)
      order.push(key)
    }
    group.push(station)
  }

  return order
    .map(key => groups.get(key) ?? [])
    .filter(group => group.length > 0)
}

function stationToSearchable(group: IndexableStation[], directionalHubOf: ReadonlyMap<string, string>): SearchableStation | null {
  /** Lowest code first, for a stable URL. */
  const members = group.slice().sort((a, b) => a.code.localeCompare(b.code))
  const primary = members[0]
  if (!primary) return null

  const lineKeys: string[] = []
  const seenLines = new Set<string>()
  for (const member of members) {
    for (const key of member.lines) {
      if (seenLines.has(key)) continue
      seenLines.add(key)
      lineKeys.push(key)
    }
  }

  const title = directionalBaseName(primary.name)
  /** Keep every member's name and code searchable. */
  const keywords = lowercasedKeywords([
    ...members.flatMap(member => [member.name, member.officialName, member.code, ...searchAliases(member.id, directionalBaseName(member.name))]),
    title
  ])

  const score = Math.max(...members.map(member => member.score ?? 0))

  // Link a folded pair to its hub, but keep it a STATION entry: the fare picker needs its ids.
  const hubSlug = members.length > 1 ? directionalHubOf.get(primary.id) : undefined
  const sameHub = hubSlug !== undefined && members.every(member => directionalHubOf.get(member.id) === hubSlug)

  return {
    type: 'STATION',
    title,
    subtitle: OPERATORS[primary.operator].name,
    to: sameHub ? `/hubs/${hubSlug}?m=${encodeURIComponent(primary.id)}` : `/stations/${primary.operator}/${primary.code}`,
    keywords,
    lineKeys,
    data: {
      'station-id': primary.id,
      // Every member of a folded pair, primary first. Fares need the exact boarding point.
      ...(members.length > 1
        ? { 'station-ids': members.map(member => member.id).join(',') }
        : {}),
      ...(sameHub ? { 'hub-slug': hubSlug } : {})
    },
    operator: primary.operator,
    ...(score > 0 ? { score } : {})
  }
}

/** Include every member's name and code. */
function hubToSearchable(hub: IndexableHub): SearchableHub {
  const keywords = lowercasedKeywords([
    hub.name,
    ...hub.members.flatMap(member => [member.name, member.officialName, member.code, ...searchAliases(`${member.operator}-${member.code}`, member.name)])
  ])

  // Union of the members' lines, in order.
  const lineKeys: string[] = []
  const seenLines = new Set<string>()
  for (const member of hub.members) {
    for (const key of member.lines) {
      if (seenLines.has(key)) continue
      seenLines.add(key)
      lineKeys.push(key)
    }
  }

  return {
    type: 'HUB',
    title: hub.name,
    subtitle: HUB_KIND_LABEL[hub.kind],
    to: `/hubs/${hub.slug}`,
    keywords,
    lineKeys,
    data: { 'hub-id': hub.slug },
    ...(hub.score > 0 ? { score: hub.score } : {})
  }
}

/** No popularity data, so no score. */
function lineToSearchable(operator: { code: Operator, name: string }, line: Line): SearchableLineEntry {
  const name = line.name.toLowerCase()

  return {
    type: 'LINE',
    title: line.name,
    subtitle: operator.name,
    to: `/lines/${operator.code}/${line.lineCode}`,
    keywords: lowercasedKeywords([
      name,
      // Match "Lin Cikarang" by "cikarang" too.
      name.startsWith('lin ') ? name.slice(4) : null,
      line.lineCode
    ]),
    lineKey: lineKey(operator.code, line.lineCode),
    operator: operator.code
  }
}

/** Every line, from the full registry, so no key dangles. */
function buildLineDictionary(): Record<string, SearchableLine> {
  const dictionary: Record<string, SearchableLine> = {}

  for (const [operatorCode, lines] of Object.entries(ALL_LINES)) {
    const operator = operatorCode as Operator
    if (operator === 'NUL') continue

    for (const line of lines) {
      dictionary[lineKey(operator, line.lineCode)] = {
        name: line.name,
        lineCode: line.lineCode,
        colorCode: line.colorCode,
        operator
      }
    }
  }

  return dictionary
}

/** Build the index. Filter here, so /stations stays complete. */
export function buildSearchableIndex(
  stations: IndexableStation[],
  hubs: IndexableHub[]
): SearchableIndex {
  const items: Searchable[] = []

  const eligible = stations.filter(station =>
    // Jakarta area only.
    station.regionCode === 'CGK'
    // Skip unsearchable stops.
    && station.searchable
  )

  // Station id to the slug of its `directional` hub.
  const directionalHubOf = new Map<string, string>()
  for (const hub of hubs) {
    if (hub.kind !== 'directional') continue
    for (const member of hub.members) directionalHubOf.set(`${member.operator}-${member.code}`, hub.slug)
  }

  for (const group of groupDirectionalStations(eligible)) {
    const searchable = stationToSearchable(group, directionalHubOf)
    if (searchable) items.push(searchable)
  }

  // Already listed as a folded station.
  for (const hub of hubs) {
    if (hub.kind === 'directional') continue
    items.push(hubToSearchable(hub))
  }

  for (const operator of Object.values(OPERATORS)) {
    if (operator.code === 'NUL') continue
    // TJ has no line pages here.
    if (operator.code === 'TJ') continue

    for (const line of ALL_LINES[operator.code]) {
      items.push(lineToSearchable(operator, line))
    }
  }

  return { lines: buildLineDictionary(), items }
}
