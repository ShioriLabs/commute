import type { StationWalk } from '@commute/tsundere'
import type { ExitRef } from 'db/repositories/station-exits'
import type { FareResultLeg, FareResultRideLeg, FareResultStation, FareResultTransferLeg } from '@commute/schemas'

// Facts /_internal/otw needs that wire legs drop. See otw-steps.ts.

/** One stretch of a paid corridor. `from` equals `to` inside the gated station. */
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
  /** Walk past a level crossing. Never cached. */
  crossingWalkS?: number
  /** This change crosses the station. Never cached. */
  stationWalk?: StationWalk
}

export interface WalkNotes {
  /** The walk stays inside the paid area. */
  noTap?: true
  corridor?: { gatedStationId: string, walks: CorridorWalk[] }
}

export type NotedRideLeg = FareResultRideLeg & RideNotes
export type NotedWalkLeg = FareResultTransferLeg & WalkNotes
export type NotedLeg = NotedRideLeg | NotedWalkLeg

export const notedLegs = (legs: readonly FareResultLeg[]) => legs as readonly NotedLeg[]
