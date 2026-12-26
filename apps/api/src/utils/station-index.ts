import { StationRepository } from 'db/repositories/stations'

/** What a journey shows of a station. */
export interface IndexedStation {
  id: string
  name: string
  latitude: number | null
  longitude: number | null
}

/** Every station by id, unsearchable ones too. */
export type StationIndex = ReadonlyMap<string, IndexedStation>

/** Cached per isolate, like the graph. Cache the index, never the promise. See places.ts. */
let cachedIndex: StationIndex | null = null
export async function getStationIndex(d1: D1Database): Promise<StationIndex> {
  if (cachedIndex) return cachedIndex
  const stations = await new StationRepository(d1).getIndexed()
  cachedIndex = new Map(stations.map(station => [station.id, station]))
  return cachedIndex
}
