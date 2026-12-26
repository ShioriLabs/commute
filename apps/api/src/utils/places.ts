import { HubRepository } from 'db/repositories/hubs'

/**
 * Stations that are one place to a rider: `integrated` and `directional` hubs, never `hub`
 * complexes. Overlapping groups are joined; a station in none is its own place.
 */
export type PlaceIndex = ReadonlyMap<string, ReadonlySet<string>>

export function buildPlaceIndex(placeHubs: readonly (readonly string[])[]): PlaceIndex {
  // Join groups that share a member.
  const index = new Map<string, Set<string>>()
  for (const members of placeHubs) {
    if (members.length < 2) continue
    const merged = new Set(members)
    for (const id of members) for (const other of index.get(id) ?? []) merged.add(other)
    for (const id of merged) index.set(id, merged)
  }
  return index
}

export function placeOf(index: PlaceIndex, stationId: string): ReadonlySet<string> {
  return index.get(stationId) ?? new Set([stationId])
}

/** Cached per isolate. Cache the index, never the promise: Workers can't await another request's I/O. */
let cachedIndex: PlaceIndex | null = null
export async function getPlaceIndex(d1: D1Database): Promise<PlaceIndex> {
  if (cachedIndex) return cachedIndex
  const index = buildPlaceIndex(await new HubRepository(d1).getPlaceMemberIds())
  cachedIndex = index
  return index
}

/** Each side's place, or the exact stations when the two overlap. */
export function endpointsFor(index: PlaceIndex, fromId: string, toId: string): { originIds: ReadonlySet<string>, targetIds: ReadonlySet<string> } {
  const originIds = placeOf(index, fromId)
  const targetIds = placeOf(index, toId)
  if ([...originIds].some(id => targetIds.has(id))) {
    return { originIds: new Set([fromId]), targetIds: new Set([toId]) }
  }
  return { originIds, targetIds }
}
