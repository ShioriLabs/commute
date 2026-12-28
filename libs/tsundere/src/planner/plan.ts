import { serviceBreakKey, type GraphEdge, type RouteGraph, type RouteLeg } from '../router'
import { Bag, type Label } from './bag'
import { inWindow, type ServiceWindow } from './service-hours'
import {
  DEFAULT_RANK_WEIGHTS,
  DISTANCE_BUCKET_M,
  WAIT_BUCKET_S,
  bucket,
  effectiveWalkM,
  rankScore,
  type Criteria,
  type RankWeights
} from './criteria'
import type { PlanInstrument } from './instrument'
import { hopsToLegs, traceToHops, type Trace } from './materialise'
import { withPlaceWalks, type PlaceWalk } from './place-walks'

/**
 * In-station walking that surveyed transfers leave out, since they are gate to gate. A flat
 * estimate; the engine knows no platform layouts. `noTap` transfers skip the gate line, so they
 * cost less.
 */
export const GATED_TRANSFER_WALK_M = 250
export const PAID_ZONE_TRANSFER_WALK_M = 100

const concourseWalkFor = (edge: GraphEdge) =>
  (edge.noTap ? PAID_ZONE_TRANSFER_WALK_M : GATED_TRANSFER_WALK_M)

/** The fare for a whole journey, or null when unknown. Null is never free. */
export type FareScorer = (legs: readonly RouteLeg[]) => number | null

/** See PlanOptions.waitS. `lines[0]` is the line boarded. */
export type WaitModel = (lines: readonly string[], stop: string, next: string) => number

/**
 * A ride on a stretch several lines share, while two or more still run it. `waitS` is what it was
 * charged so far, so narrowing charges only the difference.
 */
interface SharedRide {
  board: string
  first: string
  lines: readonly string[]
  waitS: number
}

/** The back-pointer, plus the shared ride if any. */
type PlanTrace = Trace & { ride?: SharedRide }

export interface PlanOptions {
  /** Most vehicle boardings to allow. */
  maxRounds?: number
  /** Labels to keep per (stop, round). See Bag for what a full one loses. */
  maxBagSize?: number
  /** Most journeys to return. */
  maxResults?: number
  weights?: RankWeights
  /** lineCode to seconds between vehicles. */
  headwaysS?: Map<string, number>
  /** For lines with no headway. */
  defaultHeadwayS?: number
  /**
   * The wait for a set of lines a rider could take, boarded line first, at a stop and towards the
   * next. Called again as lines leave the stretch, and must never decrease then. Without it, every
   * boarding waits half its line's headway.
   */
  waitS?: WaitModel
  /** When the rider sets off, in seconds since local midnight. Omit to ignore service hours. */
  departureS?: number
  /** lineCode to when it runs. Only read with `departureS`. */
  serviceHours?: Map<string, ServiceWindow>
  /**
   * Lines the rider won't board, such as all of TransJakarta. Only stops boarding; walks and rides
   * under way are unaffected.
   */
  excludeLines?: ReadonlySet<string>
  /**
   * Stations that count as the origin or destination, itself included, such as the two sides of an
   * "Arah" halte. The caller decides which. Defaults to the one station.
   */
  originIds?: ReadonlySet<string>
  targetIds?: ReadonlySet<string>
  /** Walks from the origin, when it is a place and not a station. */
  accessWalks?: readonly PlaceWalk[]
  /** Walks to the destination, when it is a place and not a station. */
  egressWalks?: readonly PlaceWalk[]
  scoreFare?: FareScorer
  /** Search counters. See PlanInstrument. */
  instrument?: PlanInstrument
}

/** What a journey alone is best at. Only axes a rider would name. */
export type JourneyLabel = 'FEWEST_CHANGES' | 'LEAST_WALKING' | 'CHEAPEST' | 'SHORTEST_WAIT'

export interface Journey {
  legs: RouteLeg[]
  criteria: Criteria
  /** Labels only this journey earns. Often empty; never invent one. */
  labels: JourneyLabel[]
}

/**
 * How often a stop may be re-queued in a round. A safety net, not a quality setting: a full bag can
 * cycle forever.
 */
const MAX_SAME_ROUND_REVISITS = 32

/**
 * maxBagSize 8 is a latency budget: p95 50 ms, against 22 ms at 4 and 82 ms at 12 (300 pairs,
 * 2026-09-05). Wider finds more journeys, 2.4 per pair at 4 and 3.0 at 8. Never cut maxRounds to 3;
 * MRTJ-LBB to LRTJBDB-JTM needs three boardings. Profile before tuning.
 */
const DEFAULTS = {
  maxRounds: 4,
  maxBagSize: 8,
  maxResults: 5,
  // The median TJ headway. Long enough that an unknown line never beats a measured one.
  defaultHeadwayS: 900
} as const

/**
 * Half the headway, for a rider arriving at random, when there is no wait model. Look up the stop
 * first (`lineCode@stopId`), then the line: short-turns serve only a corridor's inner haltes.
 */
function expectedWaitS(
  lineCode: string,
  stopId: string,
  headwaysS: Map<string, number> | undefined,
  fallback: number
): number {
  if (headwaysS !== undefined) {
    const perStop = headwaysS.get(`${lineCode}@${stopId}`)
    if (perStop !== undefined) return perStop / 2
  }
  return (headwaysS?.get(lineCode) ?? fallback) / 2
}

/**
 * Multi-criteria search: RAPTOR's rounds, one per boarding, with a Pareto bag per (stop, round).
 * The boarded line is part of the label. Never add TRANSFER_PENALTY_M or LINE_CHANGE_PENALTY_M
 * here; boardings and waiting already cover them.
 */
export function plan(
  graph: RouteGraph,
  fromStationId: string,
  toStationId: string,
  options: PlanOptions = {}
): Journey[] {
  const {
    maxRounds = DEFAULTS.maxRounds,
    maxBagSize = DEFAULTS.maxBagSize,
    maxResults = DEFAULTS.maxResults,
    weights = DEFAULT_RANK_WEIGHTS,
    headwaysS,
    defaultHeadwayS = DEFAULTS.defaultHeadwayS,
    waitS: waitModel,
    departureS,
    serviceHours,
    excludeLines,
    accessWalks,
    egressWalks,
    scoreFare,
    instrument
  } = options
  const originIds = [...(options.originIds ?? [fromStationId])]
  const targetIds = options.targetIds ?? new Set([toStationId])

  const { adjacency, serviceBreaks, breakStops } = withPlaceWalks(graph, fromStationId, toStationId, accessWalks, egressWalks)
  /**
   * Between two places, a walk by way of a station isn't the real walk, so it is never an answer.
   * Keep it in the bag until the end: it beats riding out and straight back.
   */
  const mustRide = Boolean(accessWalks?.length && egressWalks?.length)
  const origins = originIds.filter(id => adjacency.has(id))
  if (origins.length === 0 || ![...targetIds].some(id => adjacency.has(id))) return []

  /** Whether a line can be boarded now. A line with no window is always open. */
  const inService = departureS === undefined || serviceHours === undefined
    ? () => true
    : (lineCode: string): boolean => {
        const window = serviceHours.get(lineCode)
        return window === undefined || inWindow(departureS, window)
      }

  /** Skip lines the rider excluded, the same way as closed ones. */
  const canBoard = excludeLines === undefined || excludeLines.size === 0
    ? inService
    : (lineCode: string): boolean => !excludeLines.has(lineCode) && inService(lineCode)

  // The boardable lines on a hop, boarded line first. Keyed by object identity, since string keys
  // cost +70% time. The arrays are interned, so one can key its own wait.
  const hopLines = new Map<GraphEdge, readonly string[]>()
  const linesOnHop = (from: string, edge: GraphEdge): readonly string[] => {
    // One edge object per (from, to, line), so it works as the key.
    let lines = hopLines.get(edge)
    if (!lines) {
      const boarded = edge.lineCode!
      const others: string[] = []
      for (const e of adjacency.get(from) ?? []) {
        if (e.to === edge.to && e.lineCode !== null && e.lineCode !== boarded && canBoard(e.lineCode) && !others.includes(e.lineCode)) others.push(e.lineCode)
      }
      lines = others.length === 0 ? [boarded] : [boarded, ...others.sort()]
      hopLines.set(edge, lines)
    }
    return lines
  }

  // A shared set narrowed to the lines that also run `from -> to`. The same array when none leave.
  const narrowed = new Map<readonly string[], Map<string, Map<string, readonly string[]>>>()
  const narrow = (lines: readonly string[], from: string, to: string): readonly string[] => {
    let byFrom = narrowed.get(lines)
    if (!byFrom) narrowed.set(lines, byFrom = new Map())
    let byTo = byFrom.get(from)
    if (!byTo) byFrom.set(from, byTo = new Map())
    let kept = byTo.get(to)
    if (!kept) {
      const running = (line: string) => (adjacency.get(from) ?? []).some(e => e.to === to && e.lineCode === line)
      const filtered = lines.filter(running)
      kept = filtered.length === lines.length ? lines : filtered
      byTo.set(to, kept)
    }
    return kept
  }

  const waits = new Map<readonly string[], number>()
  const sharedWait = (lines: readonly string[], board: string, first: string): number => {
    let w = waits.get(lines)
    if (w === undefined) {
      w = waitModel!(lines, board, first)
      waits.set(lines, w)
    }
    return w
  }

  // One map per round. A joined string key is slow to build and hash.
  const bagsByRound: Map<string, Bag<PlanTrace | null>>[] = []
  const getBag = (stop: string, round: number): Bag<PlanTrace | null> => {
    const bags = bagsByRound[round] ??= new Map()
    let bag = bags.get(stop)
    if (!bag) {
      bag = new Bag<PlanTrace | null>({ maxSize: maxBagSize, weights, instrument })
      bags.set(stop, bag)
    }
    return bag
  }

  const origin: Label<PlanTrace | null> = {
    criteria: { boardings: 0, rideDistanceM: 0, walkDistanceM: 0, concourseWalkM: 0, walks: 0, waitS: 0, fare: null },
    incomingLine: null,
    trace: null
  }
  for (const id of origins) getBag(id, 0).insert(origin)

  // Finished journeys, so compare them across lines.
  const destinationBag = new Bag<PlanTrace | null>({ maxSize: maxBagSize, weights, comparesAcrossLines: true, instrument })
  // Fewest boardings of any finished journey, for the bound below.
  let bestCompletedBoardings = Infinity

  // One pass per boarding. Riding on and walking stay in the round; boarding another line opens the
  // next. A worklist, since relaxing a stop can improve another in the same round.
  let frontier: string[] = origins

  for (let round = 0; round <= maxRounds && frontier.length > 0; round++) {
    if (instrument && round > instrument.roundsUsed) instrument.roundsUsed = round
    const pending = [...frontier]
    const queued = new Set(pending)
    const nextFrontier = new Set<string>()
    // A stop re-queued too often is cycling.
    const revisits = new Map<string, number>()

    // Use a cursor; `shift()` is O(n).
    let head = 0
    while (head < pending.length) {
      const stop = pending[head++]!
      queued.delete(stop)
      const edges = adjacency.get(stop) ?? []
      const hasBreak = breakStops.has(stop)

      for (const label of [...getBag(stop, round).labels()]) {
        if (instrument) instrument.labelsExpanded++
        for (const edge of edges) {
          if (instrument) instrument.adjacencyLookups++
          const isWalk = edge.lineCode === null
          // A service break is a change of train on the same line, so it costs a boarding (see
          // ServiceBreak). The previous stop is on the trace's last hop.
          const sameLine = !isWalk && edge.lineCode === label.incomingLine
          const brokenTurn = sameLine
            && hasBreak
            && label.trace !== null
            && serviceBreaks.has(serviceBreakKey(edge.lineCode!, label.trace.hop.from, stop, edge.to))
          const boarding = !isWalk && (!sameLine || brokenTurn)

          // Filter boarding only. Never cut a walk or a ride already under way.
          if (boarding && !canBoard(edge.lineCode!)) continue

          if (boarding && round === maxRounds) {
            if (instrument) instrument.roundBudgetPrunes++
            continue
          }

          // The wait this edge adds. With a wait model, charge the shared set at boarding and top
          // up as lines leave. It must never decrease; target pruning depends on that.
          let addedWaitS = 0
          let ride: SharedRide | undefined
          if (boarding) {
            if (waitModel) {
              const lines = linesOnHop(stop, edge)
              const waitS = sharedWait(lines, stop, edge.to)
              addedWaitS = waitS
              if (lines.length > 1) ride = { board: stop, first: edge.to, lines, waitS }
            } else {
              addedWaitS = expectedWaitS(edge.lineCode!, stop, headwaysS, defaultHeadwayS)
            }
          } else if (sameLine && label.trace?.ride) {
            const was = label.trace.ride
            const lines = narrow(was.lines, stop, edge.to)
            if (lines === was.lines) {
              ride = was
            } else {
              const waitS = sharedWait(lines, was.board, was.first)
              addedWaitS = Math.max(0, waitS - was.waitS)
              if (lines.length > 1) ride = { board: was.board, first: was.first, lines, waitS: Math.max(waitS, was.waitS) }
            }
          }

          // Allocated for every edge examined, so keep the boardings check above it.
          const criteria: Criteria = {
            boardings: label.criteria.boardings + (boarding ? 1 : 0),
            rideDistanceM: label.criteria.rideDistanceM + (isWalk ? 0 : edge.distanceM),
            walkDistanceM: label.criteria.walkDistanceM + (isWalk ? edge.distanceM : 0),
            concourseWalkM: label.criteria.concourseWalkM + (isWalk ? concourseWalkFor(edge) : 0),
            walks: label.criteria.walks + (isWalk ? 1 : 0),
            waitS: label.criteria.waitS + addedWaitS,
            fare: null
          }

          // Stop once a label is over the fewest boardings, plus one. Dominance alone prunes too
          // little (4,438 lookups for a one-seat ride). Keep the slack of one, or most pairs lose
          // their alternatives.
          if (criteria.boardings > bestCompletedBoardings + 1) {
            if (instrument) instrument.boardingsBoundPrunes++
            continue
          }
          if (destinationBag.isDominated(criteria)) {
            if (instrument) instrument.targetPrunes++
            continue
          }

          const next: Label<PlanTrace | null> = {
            criteria,
            // A walk clears the line, so the next boarding isn't a line change.
            incomingLine: isWalk ? null : edge.lineCode,
            // Two literals; a spread would allocate for every edge.
            trace: ride
              ? { hop: { from: stop, to: edge.to, edge, breaksService: brokenTurn }, previous: label.trace, ride }
              : { hop: { from: stop, to: edge.to, edge, breaksService: brokenTurn }, previous: label.trace }
          }

          if (targetIds.has(edge.to)) {
            if (instrument) instrument.destinationInserts++
            destinationBag.insert(next)
            // A walk that can't be an answer must not cap the boardings.
            if (criteria.boardings < bestCompletedBoardings && !(mustRide && criteria.boardings === 0)) bestCompletedBoardings = criteria.boardings
            continue
          }

          if (boarding) {
            if (getBag(edge.to, round + 1).insert(next)) nextFrontier.add(edge.to)
          } else if (getBag(edge.to, round).insert(next) && !queued.has(edge.to)) {
            // Cap re-queues. A full bag can accept a label, evict it and accept it again, forever:
            // Pisangan to Warung Jati never finished at bag size 4.
            const seen = (revisits.get(edge.to) ?? 0) + 1
            if (seen <= MAX_SAME_ROUND_REVISITS) {
              revisits.set(edge.to, seen)
              queued.add(edge.to)
              pending.push(edge.to)
            }
          }
        }
      }
    }

    frontier = [...nextFrontier]
  }

  /**
   * Price whole journeys, never labels: fares aren't additive. So the cheapest here is the cheapest
   * of those that survived, not of all.
   */
  const finished = destinationBag.labels().filter(label => !mustRide || label.criteria.boardings > 0)
  const journeys: Journey[] = finished.map((label) => {
    const legs = hopsToLegs(traceToHops(label.trace))
    return {
      legs,
      criteria: { ...label.criteria, fare: scoreFare ? scoreFare(legs) : null },
      labels: []
    }
  })

  return labelJourneys(rank(journeys, weights).slice(0, maxResults))
}

/**
 * The stops a journey visits and where it walks. Leave out the lines and the changes, since riders
 * can't tell those trips apart.
 */
function journeyPath(legs: readonly RouteLeg[]): string {
  const path: string[] = []
  const push = (id: string) => {
    if (path[path.length - 1] !== id) path.push(id)
  }
  for (const leg of legs) {
    if (leg.type === 'RIDE') {
      for (const id of leg.stationIds) push(id)
    } else {
      push(leg.fromStationId)
      path.push('~')
      path.push(leg.toStationId)
    }
  }
  return path.join('>')
}

/** Sort, then drop journeys with the same path. Sort first, so the one-seat ride is the one kept. */
function rank(journeys: Journey[], weights: RankWeights): Journey[] {
  const seen = new Set<string>()
  const unique: Journey[] = []
  for (const journey of [...journeys].sort((a, b) => rankScore(a.criteria, weights) - rankScore(b.criteria, weights))) {
    const path = journeyPath(journey.legs)
    if (seen.has(path)) continue
    seen.add(path)
    unique.push(journey)
  }
  return unique
}

/**
 * Label what each journey alone is best at. Run after the maxResults cut, so labels fit what is
 * shown. Round by the same sizes dominance uses, and skip unknown fares.
 */
function labelJourneys(journeys: Journey[]): Journey[] {
  // A lone journey has nothing to compare with.
  if (journeys.length < 2) return journeys

  /** Index of the single lowest value, or -1. Skip nulls. */
  const winner = (values: (number | null)[]): number => {
    let bestIndex = -1
    let best = Infinity
    let tied = false
    for (let i = 0; i < values.length; i++) {
      const value = values[i]
      if (value === null || value === undefined) continue
      if (value < best) {
        best = value
        bestIndex = i
        tied = false
      } else if (value === best) {
        tied = true
      }
    }
    // A tie is not a win.
    return tied ? -1 : bestIndex
  }

  const assign = (index: number, label: JourneyLabel) => {
    if (index >= 0) journeys[index]!.labels.push(label)
  }

  assign(winner(journeys.map(j => j.criteria.boardings)), 'FEWEST_CHANGES')
  // Effective walking, to agree with dominance.
  assign(winner(journeys.map(j => bucket(effectiveWalkM(j.criteria), DISTANCE_BUCKET_M))), 'LEAST_WALKING')
  assign(winner(journeys.map(j => bucket(j.criteria.waitS, WAIT_BUCKET_S))), 'SHORTEST_WAIT')
  assign(winner(journeys.map(j => j.criteria.fare)), 'CHEAPEST')

  return journeys
}
