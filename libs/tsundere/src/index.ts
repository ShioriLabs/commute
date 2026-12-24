/*
 * @commute/tsundere: the routing engine. See README.md.
 *
 * Dependency-free by design. It knows nodes, arcs and distances; it does not
 * know operators, rupiah, or that station ids look like `${operator}-${code}`.
 * Everything Jakarta-specific stays in apps/api and is passed in. Importing
 * @commute/constants or a database type here would make this part of the API.
 */
export { loadGraph, Tsundere, type LoadGraphInput } from './tsundere'

/*
 * `Criteria` is the vector a journey is scored on (boardings, distance,
 * walking, waiting, fare), distinct from the web app's FareCriteria chosen by
 * the rider.
 */
export type { FareScorer, Journey, JourneyLabel, PlanOptions, WaitModel } from './planner/plan'

/*
 * Search counters: a measurement hook passed in by bench/audit scripts so the
 * engine's caps can be sized with numbers.
 */
export { newInstrument, type PlanInstrument } from './planner/instrument'
export {
  DEFAULT_RANK_WEIGHTS,
  WALKING_WEIGHTS,
  weightsForWalking,
  type Criteria,
  type RankWeights,
  type WalkingPreference
} from './planner/criteria'

/* Leg shapes. findRoute returns these, and the API's fare pipeline is written
 * against them. */
export type { RideLeg, RouteLeg, TransferLeg } from './router'

/*
 * Service windows: when a line runs, in seconds since local midnight. The
 * engine never learns which timezone "local" is; apps/api does that conversion
 * and passes numbers, so this stays as dependency-free as the rest.
 */
export {
  DAY_S,
  inWindow,
  windowFromDepartures,
  type ServiceWindow
} from './planner/service-hours'

/*
 * The timetable: which vehicles run each stop pattern, and when.
 *
 * Exported as the input shape only. The index built over it stays private, like
 * RouteGraph; callers supply patterns without querying them. Nothing in the
 * search reads this yet; see planner/trips.ts.
 */
export type { Trip, TripContinuation, TripPattern } from './planner/trips'

/*
 * Departure times, resolved onto a journey after the search.
 *
 * The function itself is not exported because it needs the private trip index;
 * callers reach it through `Tsundere.timeJourney`. Only the shapes that cross
 * the boundary are exported here.
 */
export { clockOf, platformKey, transferSeconds, untimedStationWalk, type StationWalk, type JourneyEstimate, type LegDeparture, type LegTiming, type ResolveDeparturesOptions } from './planner/departures'

/*
 * Graph inputs. Structural so apps/api can pass Kysely rows straight in; do not
 * add fields absent from database rows.
 */
export type { EdgeInput, FindRouteOptions, ServiceBreak, TransferInput } from './router'

// Same-line changes; the stop comes from `Tsundere.bestRideSplit`.
export { splitLegsAt, type ChangeHint, type RideSplit } from './planner/split'
