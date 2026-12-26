import type { Line, OperatorCode, Searchable } from '@commute/schemas'
import { sortLineKeysForDisplay } from '~/utils/lines'

/**
 * A station for the fare picker, from the search index. Not a full `Station`, which needs fields
 * the index lacks.
 */
export interface PickableStation {
  /** `OPERATOR-CODE`. */
  id: string
  name: string
  operator: OperatorCode
  /** Already resolved. */
  lines: Line[]
  /** Sorted once here; sorting per row is slow. */
  sortedLines: Line[]
  /** How busy it is, 0 to 100. Absent means 0. */
  score?: number
  /** The other side of an "Arah" pair. See resolveStationId. */
  siblingIds?: string[]
  /** Lowercased by the server, both sides of a pair included. */
  keywords: string[]
}

/** The other ids of a folded pair. */
export function foldedSiblingIds(item: Searchable): string[] {
  const all = item.data?.['station-ids']
  if (!all) return []
  return all.split(',').slice(1).filter(Boolean)
}

/** Stations only; hubs and lines can't be an end. */
export function toPickableStations(items: Searchable[]): PickableStation[] {
  const stations: PickableStation[] = []
  for (const item of items) {
    if (item.type !== 'STATION') continue
    const id = item.data?.['station-id']
    if (!id) continue
    const siblings = foldedSiblingIds(item)
    stations.push({
      id,
      name: item.title,
      // Stations always have an operator.
      operator: item.operator,
      lines: item.lines,
      sortedLines: sortLinesForDisplay(item.lines, item.operator, sortLineKeysForDisplay),
      ...(item.score !== undefined ? { score: item.score } : {}),
      ...(siblings.length > 0 ? { siblingIds: siblings } : {}),
      keywords: item.keywords
    })
  }
  return stations
}

/** The order of sortLineKeysForDisplay, for lines already resolved. */
export function sortLinesForDisplay(
  lines: Line[],
  operator: OperatorCode,
  sortKeys: (keys: readonly string[], operator?: string) => string[]
): Line[] {
  const byKey = new Map(lines.map(line => [`${operator}:${line.lineCode}`, line]))
  return sortKeys([...byKey.keys()], operator)
    .map(key => byKey.get(key))
    .filter((line): line is Line => line !== undefined)
}

/** Find a station by id, folded ones too. Keep the id asked for: the two sides can have different fares. */
export function resolveStationId(
  stations: PickableStation[],
  id: string
): PickableStation | null {
  for (const station of stations) {
    if (station.id === id) return station
    if (station.siblingIds?.includes(id)) return { ...station, id }
  }
  return null
}
