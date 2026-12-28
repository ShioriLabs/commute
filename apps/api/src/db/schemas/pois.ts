import type { ColumnType, Insertable, Selectable, Updateable } from 'kysely'

/** A named place that can be a trip's end, never a stop. See docs/points-of-interest.md. */
export interface PoiSchema {
  id: string // stable PK, e.g. 'POI-GBK'
  name: string
  keywords: ColumnType<string | null, string | null | undefined, string | null | undefined> // JSON array of lowercase nicknames
  category: ColumnType<string | null, string | null | undefined, string | null | undefined>
  note: ColumnType<string | null, string | null | undefined, string | null | undefined>
  latitude: ColumnType<number | null, number | null | undefined, number | null | undefined>
  longitude: ColumnType<number | null, number | null | undefined, number | null | undefined>
  score: ColumnType<number, number | undefined, number | undefined>
  createdAt: ColumnType<Date, string | undefined, never>
  updatedAt: ColumnType<Date, string | undefined, string | undefined>
}

export type Poi = Selectable<PoiSchema>
export type NewPoi = Insertable<PoiSchema>
export type UpdatingPoi = Updateable<PoiSchema>

/** `FIELD`: walked on site. `OSM`: measured on OpenStreetMap data (ODbL). */
export type PoiDistanceSource = 'FIELD' | 'OSM'

/** A station to use for a POI. `distance` and `source` are both null when it is too far to walk. */
export interface PoiStationSchema {
  id: string // `${poiId}:${stationId}`
  poiId: string
  stationId: string
  exitId: ColumnType<string | null, string | null | undefined, string | null | undefined>
  entrance: ColumnType<string | null, string | null | undefined, string | null | undefined>
  distance: ColumnType<number | null, number | null | undefined, number | null | undefined> // metres, exit to entrance
  source: ColumnType<PoiDistanceSource | null, PoiDistanceSource | null | undefined, PoiDistanceSource | null | undefined>
  createdAt: ColumnType<Date, string | undefined, never>
  updatedAt: ColumnType<Date, string | undefined, string | undefined>
}

export type PoiStation = Selectable<PoiStationSchema>
export type NewPoiStation = Insertable<PoiStationSchema>
export type UpdatingPoiStation = Updateable<PoiStationSchema>
