import type { ColumnType, Insertable, Selectable, Updateable } from 'kysely'

// A named group of stations forming one interchange. See docs/transit-hubs.md.
/**
 * `hub`: several stations in one complex. `integrated`: one place to a rider. `directional`: one
 * halte split by direction, where crossing needs a tap-out.
 */
export type HubKind = 'hub' | 'integrated' | 'directional'

/** Kinds that are one place to a rider. See utils/places.ts. */
export const PLACE_HUB_KINDS: readonly HubKind[] = ['integrated', 'directional']

export interface HubSchema {
  id: string // stable PK, e.g. 'HUB-DKA'
  slug: string // URL key, mutable, e.g. 'dukuh-atas'
  name: string
  kind: ColumnType<HubKind, HubKind | undefined, HubKind | undefined>
  description: ColumnType<string | null, string | null, string | null>
  heroImage: ColumnType<string | null, string | null, string | null>
  latitude: ColumnType<number | null, number | null, number | null>
  longitude: ColumnType<number | null, number | null, number | null>
  score: ColumnType<number, number | undefined, number | undefined>
  createdAt: ColumnType<Date, string | undefined, never>
  updatedAt: ColumnType<Date, string | undefined, string | undefined>
}

export type Hub = Selectable<HubSchema>
export type NewHub = Insertable<HubSchema>
export type UpdatingHub = Updateable<HubSchema>

/** A station's place in a hub, ordered by `position`. */
export interface HubStationSchema {
  id: string // `${hubId}:${stationId}`
  hubId: string
  stationId: string
  position: ColumnType<number, number | undefined, number | undefined>
  createdAt: ColumnType<Date, string | undefined, never>
  updatedAt: ColumnType<Date, string | undefined, string | undefined>
}

export type HubStation = Selectable<HubStationSchema>
export type NewHubStation = Insertable<HubStationSchema>
export type UpdatingHubStation = Updateable<HubStationSchema>
