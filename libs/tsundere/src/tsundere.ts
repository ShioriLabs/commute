import { plan, type Journey, type PlanOptions } from './planner/plan'
import type { ServiceWindow } from './planner/service-hours'
import { buildTripIndex, type TripContinuation, type TripIndex, type TripPattern } from './planner/trips'
import {
  departuresBetween,
  estimateJourney,
  journeyArrivalS,
  resolveDepartures,
  type JourneyEstimate,
  type LegDeparture,
  type LegTiming,
  type ResolveDeparturesOptions
} from './planner/departures'
import { bestRideSplit, type RideSplit } from './planner/split'
import {
  buildGraph,
  findRoute,
  type FindRouteOptions,
  type EdgeInput,
  type ServiceBreak,
  type RouteGraph,
  type RouteLeg,
  type TransferInput
} from './router'

/**
 * The loaded network: call `loadGraph(...)` once, then query. Add features as methods here, never
 * as functions that take a RouteGraph.
 */
export interface LoadGraphInput {
  edges: EdgeInput[]
  transfers: TransferInput[]
  /**
   * Seconds between vehicles, per line or `lineCode@stopId`. Only for `findRoutes`. Without it,
   * every line gets one default.
   */
  headwaysS?: Map<string, number>
  /** Turns that change vehicle on one line. Only for `findRoutes`; see RouteGraph.serviceBreaks. */
  serviceBreaks?: ServiceBreak[]
  /**
   * When each line runs, in seconds since local midnight. Without it, nothing is filtered by
   * service hours.
   */
  serviceHours?: Map<string, ServiceWindow>
  /** The timetable. Never read by the search. See planner/trips.ts and docs/go-mode.md. */
  trips?: TripPattern[]
  /** Trips that run on under a new number. Only read with `trips`. */
  continuations?: TripContinuation[]
}

export class Tsundere {
  /** Keep private, with no getter. Add a method instead. */
  readonly #graph: RouteGraph
  readonly #headwaysS: Map<string, number> | undefined
  readonly #serviceHours: Map<string, ServiceWindow> | undefined
  readonly #trips: TripIndex | undefined

  constructor(
    graph: RouteGraph,
    headwaysS?: Map<string, number>,
    serviceHours?: Map<string, ServiceWindow>,
    trips?: TripIndex
  ) {
    this.#graph = graph
    this.#headwaysS = headwaysS
    this.#serviceHours = serviceHours
    this.#trips = trips
  }

  /** Node count, to check a reseed. */
  get stopCount(): number {
    return this.#graph.adjacency.size
  }

  /** Number of trips, or 0 without a timetable. To check a reseed. */
  get tripCount(): number {
    return this.#trips?.tripCount ?? 0
  }

  get patternCount(): number {
    return this.#trips?.patterns.length ?? 0
  }

  /**
   * The single shortest route, or null when unreachable. Keep its output stable; `findRoutes` is
   * checked against it.
   */
  findRoute(fromStationId: string, toStationId: string, options?: FindRouteOptions): RouteLeg[] | null {
    return findRoute(this.#graph, fromStationId, toStationId, options)
  }

  /**
   * Clock times for a journey, null where the timetable can't say. Never cache them with the route.
   * See planner/departures.ts.
   */
  timeJourney(legs: readonly RouteLeg[], options: ResolveDeparturesOptions): (LegTiming | null)[] {
    if (!this.#trips) return legs.map(() => null)
    // Ignore an estimate hook here; these times are facts.
    return resolveDepartures(legs, this.#trips, { ...options, estimateUntimed: undefined })
  }

  /** Every train that serves a ride leg in `[fromS, beforeS)`, soonest first. Empty without a timetable. */
  departuresBetween(
    leg: Extract<RouteLeg, { type: 'RIDE' }>,
    options: { fromS: number, beforeS: number } & Pick<ResolveDeparturesOptions, 'dayMask' | 'gatedLines'>
  ): LegDeparture[] {
    return this.#trips ? departuresBetween(leg, this.#trips, options) : []
  }

  /**
   * When a journey probably arrives, with estimates for rides no timetable covers. Null when
   * nothing was estimated or a ride has no time. See planner/departures.ts.
   */
  estimateJourney(
    legs: readonly RouteLeg[],
    options: ResolveDeparturesOptions & Required<Pick<ResolveDeparturesOptions, 'estimateUntimed'>>
  ): JourneyEstimate | null {
    return estimateJourney(legs, this.#trips ?? buildTripIndex([]), options)
  }

  /** Where to change trains along ride `legIndex`, or null. See planner/split.ts. */
  bestRideSplit(legs: readonly RouteLeg[], legIndex: number, options: ResolveDeparturesOptions): RideSplit | null {
    if (!this.#trips) return null
    return bestRideSplit(legs, legIndex, this.#trips, options)
  }

  /** When a journey ends, or null unless every ride leg was timed. */
  journeyArrival(legs: readonly RouteLeg[], timings: readonly (LegTiming | null)[]): number | null {
    return journeyArrivalS(legs, timings)
  }

  /**
   * Several journeys worth considering, best first, each with its criteria. Empty when none fits in
   * `maxRounds` boardings.
   */
  findRoutes(fromStationId: string, toStationId: string, options: PlanOptions = {}): Journey[] {
    return plan(this.#graph, fromStationId, toStationId, {
      headwaysS: this.#headwaysS,
      serviceHours: this.#serviceHours,
      ...options
    })
  }
}

/**
 * Build the engine over a network. Pass Kysely rows straight in, and service breaks as
 * `${operator}-${code}` ids. Ids are opaque, except in planner/materialise.ts.
 */
export function loadGraph({
  edges,
  transfers,
  serviceBreaks,
  headwaysS,
  serviceHours,
  trips,
  continuations
}: LoadGraphInput): Tsundere {
  return new Tsundere(
    buildGraph(edges, transfers, serviceBreaks),
    headwaysS,
    serviceHours,
    trips ? buildTripIndex(trips, continuations) : undefined
  )
}
