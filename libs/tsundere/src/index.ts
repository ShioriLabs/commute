/**
 * The routing engine. See README.md. Keep it dependency-free: never import @commute/constants or a
 * database type.
 */
export { loadGraph, Tsundere, type LoadGraphInput } from './tsundere'

// What a journey is scored on. Not the web app's FareCriteria.
export type { FareScorer, Journey, JourneyLabel, PlanOptions, WaitModel } from './planner/plan'
export type { PlaceWalk } from './planner/place-walks'

// Search counters, for benchmarks and audits.
export { newInstrument, type PlanInstrument } from './planner/instrument'
export {
  DEFAULT_RANK_WEIGHTS,
  WALKING_WEIGHTS,
  weightsForWalking,
  type Criteria,
  type RankWeights,
  type WalkingPreference
} from './planner/criteria'

// Leg shapes. The API's fare pipeline depends on them.
export type { RideLeg, RouteLeg, TransferLeg } from './router'

// Service windows, in seconds since local midnight. The caller handles the timezone.
export {
  DAY_S,
  inWindow,
  windowFromDepartures,
  type ServiceWindow
} from './planner/service-hours'

// The timetable's input shape. Keep the index private.
export type { Trip, TripContinuation, TripPattern } from './planner/trips'

// Shapes for timing a journey. Call `Tsundere.timeJourney` for the times.
export { clockOf, platformKey, transferSeconds, untimedStationWalk, type StationWalk, type JourneyEstimate, type LegDeparture, type LegTiming, type ResolveDeparturesOptions } from './planner/departures'

// Graph inputs. Never add a field that database rows lack; apps/api passes Kysely rows straight in.
export type { EdgeInput, FindRouteOptions, ServiceBreak, TransferInput } from './router'

// Same-line changes. Get the stop from `Tsundere.bestRideSplit`.
export { splitLegsAt, type ChangeHint, type RideSplit } from './planner/split'
