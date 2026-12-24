import type { StationWalk } from '@commute/tsundere'
import type { ExitRef } from 'db/repositories/station-exits'
import type { FareResultLeg, FareResultRideLeg, FareResultStation, FareResultTransferLeg } from '@commute/schemas'

/*
 * Facts the wire legs drop but /_internal/otw needs to say when a rider taps and
 * leaves (see otw-steps.ts). They ride along on the cached legs, like `hopsM`.
 * Only written when assembleJourney is asked for them, so /trips never sends one.
 */

/** One stretch of a paid corridor. `from` equals `to` for the part inside the gated station. */
export interface CorridorWalk {
  from: FareResultStation
  to: FareResultStation
  distanceM: number
  fromExit?: ExitRef
  toExit?: ExitRef
}

export interface RideNotes {
  /** Index into the journey's `segments`. */
  segment?: number
  /** The walk to the platform behind a level crossing. Per request, never cached. */
  crossingWalkS?: number
  /** The change into this ride goes across the station. Per request, never cached. */
  stationWalk?: StationWalk
}

export interface WalkNotes {
  /** Every hop stays inside the paid area. */
  noTap?: true
  corridor?: { gatedStationId: string, walks: CorridorWalk[] }
}

export type NotedRideLeg = FareResultRideLeg & RideNotes
export type NotedWalkLeg = FareResultTransferLeg & WalkNotes
export type NotedLeg = NotedRideLeg | NotedWalkLeg

export const notedLegs = (legs: readonly FareResultLeg[]) => legs as readonly NotedLeg[]
