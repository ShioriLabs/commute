import type { ColumnType, Insertable, Selectable, Updateable } from 'kysely'

/**
 * A station's exit. Keep `ref` as signed on site. `source` is required, so OSM rows (ODbL) can be
 * handled as a set.
 */
export type StationExitSource = 'FIELD' | 'OPERATOR' | 'OSM'

export interface StationExitSchema {
  id: string // `${stationId}:${ref}`, e.g. 'MRTJ-IST:B'
  stationId: string
  ref: string
  name: ColumnType<string | null, string | null | undefined, string | null | undefined>
  latitude: ColumnType<number | null, number | null | undefined, number | null | undefined>
  longitude: ColumnType<number | null, number | null | undefined, number | null | undefined>
  signs: ColumnType<string | null, string | null | undefined, string | null | undefined> // JSON array of ExitSign
  source: StationExitSource
  createdAt: ColumnType<Date, string | undefined, never>
  updatedAt: ColumnType<Date, string | undefined, string | undefined>
}

export type StationExit = Selectable<StationExitSchema>
export type NewStationExit = Insertable<StationExitSchema>
export type UpdatingStationExit = Updateable<StationExitSchema>
