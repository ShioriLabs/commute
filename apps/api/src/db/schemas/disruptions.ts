import type { ColumnType, Insertable, Selectable, Updateable } from 'kysely'

/** One notice, whoever it came from. See docs/disruptions.md. */
export interface DisruptionSchema {
  id: string // random UUID
  source: string // 'MAINTAINER'; later 'NETWORK' or an automated source's name
  sourceRef: ColumnType<string | null, string | null | undefined, never> // the source's own ID for the problem, never a person's
  type: ColumnType<string | null, string | null | undefined, string | null | undefined>
  note: ColumnType<string | null, string | null | undefined, string | null | undefined>
  link: ColumnType<string | null, string | null | undefined, string | null | undefined>
  publishedAt: ColumnType<number | null, number | null | undefined, number | null | undefined> // null = draft
  confirmedAt: number // Unix seconds, like the other times here
  expiresAt: number
  endedAt: ColumnType<number | null, number | null | undefined, number | null | undefined>
  createdAt: ColumnType<Date, string | undefined, never>
}

export type Disruption = Selectable<DisruptionSchema>
export type NewDisruption = Insertable<DisruptionSchema>
export type UpdatingDisruption = Updateable<DisruptionSchema>

/**
 * Where a notice applies. Null `lineCode`: every line. `stationId` with `toStationId`: the stretch
 * between them, both directions.
 */
export interface DisruptionScopeSchema {
  id: ColumnType<number, number | undefined, never>
  disruptionId: string
  operator: string
  lineCode: ColumnType<string | null, string | null | undefined, string | null | undefined>
  stationId: ColumnType<string | null, string | null | undefined, string | null | undefined>
  toStationId: ColumnType<string | null, string | null | undefined, string | null | undefined>
}

export type DisruptionScope = Selectable<DisruptionScopeSchema>
export type NewDisruptionScope = Insertable<DisruptionScopeSchema>
export type UpdatingDisruptionScope = Updateable<DisruptionScopeSchema>
