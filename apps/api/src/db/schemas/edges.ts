import type { ColumnType, Insertable, Selectable, Updateable } from 'kysely'

/**
 * Directed ride between two stations on a line, one row per direction. Changes between operators
 * live in `transfers`.
 */
export interface EdgeSchema {
  id: string // `${lineCode}:${fromStationId}->${toStationId}`
  lineCode: string
  fromStationId: string
  toStationId: string
  distance: number // metres
  durationSeconds: ColumnType<number | null, number | null, number | null>
  createdAt: ColumnType<Date, string | undefined, never>
  updatedAt: ColumnType<Date, string | undefined, string | undefined>
}

export type Edge = Selectable<EdgeSchema>
export type NewEdge = Insertable<EdgeSchema>
export type UpdatingEdge = Updateable<EdgeSchema>
