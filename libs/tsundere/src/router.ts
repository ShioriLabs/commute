import { hopsToLegs, type Hop } from './planner/materialise'
import { MinHeap } from './heap'

/** Inputs to buildGraph. Keep them structural, so Kysely rows fit without depending on the schema. */
export interface EdgeInput {
  lineCode: string
  fromStationId: string
  toStationId: string
  /** Real metres, never a weight. Fares use it. */
  distance: number
}

export interface TransferInput {
  fromStationId: string
  /** Null for external transfers, which are skipped. */
  toStationId: string | null
  distance: number
  /** 0 or 1 from D1. */
  noTap?: number | boolean
}

/** Extra cost of a walk transfer. Never add it to a reported distance. */
export const TRANSFER_PENALTY_M = 800

/**
 * Extra cost of changing line mid-ride, or overlapping TJ corridors (13 / 13E / L13E) break one
 * ride into many. Keep it above TRANSFER_PENALTY_M, so a short walk beats another bus. Never add it
 * to a reported distance.
 */
export const LINE_CHANGE_PENALTY_M = 1200

/** One arc of the graph. */
export interface GraphEdge {
  to: string
  distanceM: number
  /**
   * What crossing this edge costs, when it differs from the distance. Only for walks that would
   * undercut a measured one; see buildGraph. Never report it.
   */
  routingCostM?: number
  lineCode: string | null // null = walk transfer
  noTap?: boolean // walks only: inside one paid zone
}

/**
 * A turn that stays on one line but changes vehicle. KCI's Cikarang line is a loop on a stick: no
 * train goes round the loop twice, so riding past Jatinegara means changing there. Costs a
 * boarding, never a ban. Only that turn; stick to loop is one train.
 */
export interface ServiceBreak {
  lineCode: string
  /** Where the vehicle changes. */
  viaStationId: string
  fromStationId: string
  toStationId: string
}

/** Key for a turn. The reverse is a separate entry. */
export const serviceBreakKey = (lineCode: string, from: string, via: string, to: string): string =>
  `${lineCode}|${from}|${via}|${to}`

/**
 * The routing graph. One-way stops (KCI-PSE) need no rule here; their edges are already directed
 * (Stop.serves in apps/api).
 */
export interface RouteGraph {
  adjacency: Map<string, GraphEdge[]>
  /**
   * Turns that cost a boarding, by `serviceBreakKey`. Only `plan` reads them. Never apply them in
   * `findRoute`: `/fares`, share links and the FDTJ embed depend on its output.
   */
  serviceBreaks: Set<string>
  /** Stops with a service break, to skip building the key everywhere else. */
  breakStops: Set<string>
}

export interface RideLeg {
  type: 'RIDE'
  lineCode: string
  operator: string
  fromStationId: string
  toStationId: string
  stationIds: string[]
  distanceM: number
}

export interface TransferLeg {
  type: 'TRANSFER'
  fromStationId: string
  toStationId: string
  distanceM: number
  /** Inside one paid zone, so fares skip the tap-out. */
  noTap: boolean
}

export type RouteLeg = RideLeg | TransferLeg

export function buildGraph(
  edges: EdgeInput[],
  transfers: TransferInput[],
  serviceBreaks: ServiceBreak[] = []
): RouteGraph {
  const adjacency = new Map<string, GraphEdge[]>()
  const push = (from: string, edge: GraphEdge) => {
    if (!adjacency.has(from)) adjacency.set(from, [])
    adjacency.get(from)!.push(edge)
  }
  for (const e of edges) {
    push(e.fromStationId, { to: e.toStationId, distanceM: e.distance, lineCode: e.lineCode })
  }
  /**
   * Walk transfers. A chain of walks skips the length of the halte in the middle, so it can
   * undercut the measured direct walk (Bali Mester to Jatinegara: 410 m against 460 m). Surcharge
   * those hops. Leave chains with no direct edge alone.
   */
  const walks = transfers.filter(t => t.toStationId)
  const shortest = new Map<string, Map<string, number>>()
  const note = (a: string, b: string, d: number) => {
    if (!shortest.has(a)) shortest.set(a, new Map())
    const row = shortest.get(a)!
    const seen = row.get(b)
    if (seen === undefined || d < seen) row.set(b, d)
  }
  for (const t of walks) {
    note(t.fromStationId, t.toStationId!, t.distance)
    note(t.toStationId!, t.fromStationId, t.distance)
  }

  // Extra metres per walk hop, in both directions.
  const surcharge = new Map<string, number>()
  const hopKey = (a: string, b: string) => a + '>' + b
  for (const [a, row] of shortest) {
    for (const [mid, first] of row) {
      for (const [b, second] of shortest.get(mid) ?? []) {
        if (b === a) continue
        const direct = shortest.get(a)?.get(b)
        if (direct === undefined || first + second >= direct) continue
        // Put the whole shortfall on each hop; a tie would depend on visit order.
        const shortfall = direct - first - second
        for (const k of [hopKey(a, mid), hopKey(mid, b), hopKey(b, mid), hopKey(mid, a)]) {
          surcharge.set(k, Math.max(surcharge.get(k) ?? 0, shortfall))
        }
      }
    }
  }

  for (const t of walks) {
    const noTap = Boolean(t.noTap)
    const from = t.fromStationId
    const to = t.toStationId!
    const out = surcharge.get(hopKey(from, to)) ?? 0
    const back = surcharge.get(hopKey(to, from)) ?? 0
    // Rows may exist in one direction only, so add both.
    push(from, { to, distanceM: t.distance, routingCostM: t.distance + out, lineCode: null, noTap })
    push(to, { to: from, distanceM: t.distance, routingCostM: t.distance + back, lineCode: null, noTap })
  }
  const breakSet = new Set(serviceBreaks.map(
    b => serviceBreakKey(b.lineCode, b.fromStationId, b.viaStationId, b.toStationId)
  ))
  return { adjacency, serviceBreaks: breakSet, breakStops: new Set(serviceBreaks.map(b => b.viaStationId)) }
}

/** Lines to leave out of the search entirely. */
export interface FindRouteOptions {
  excludeLines?: ReadonlySet<string>
}

export function findRoute(graph: RouteGraph, fromStationId: string, toStationId: string, options: FindRouteOptions = {}): RouteLeg[] | null {
  const { excludeLines } = options
  const { adjacency } = graph
  if (!adjacency.has(fromStationId) || !adjacency.has(toStationId)) return null

  const dist = new Map<string, number>([[fromStationId, 0]])
  const prev = new Map<string, { station: string, edge: GraphEdge }>()
  const visited = new Set<string>()
  // A heap, though only ~1.1x faster than a scan: the graph is small and sparse. A node can be in
  // it twice, so read `best` from `dist`, never from the pop.
  const queue = new MinHeap<string>()
  queue.push(fromStationId, 0)
  for (;;) {
    const current = queue.pop()
    if (current === undefined) return null
    if (visited.has(current)) continue
    if (current === toStationId) break
    visited.add(current)
    const best = dist.get(current)!
    // KNOWN LIMITATION, leave it: the penalty depends on the line arrived on, but `dist` is keyed
    // by station alone. `plan` does it right. Never fix it here; the new engine is checked against
    // this one.
    const incomingLine = prev.get(current)?.edge.lineCode ?? null
    for (const edge of adjacency.get(current) ?? []) {
      if (edge.lineCode !== null && excludeLines?.has(edge.lineCode)) continue
      let penalty = 0
      if (edge.lineCode === null) {
        penalty = TRANSFER_PENALTY_M
      } else if (incomingLine !== null && edge.lineCode !== incomingLine) {
        // Changed line without a walk.
        penalty = LINE_CHANGE_PENALTY_M
      }
      // A surcharged walk uses its routing cost.
      const candidate = best + (edge.routingCostM ?? edge.distanceM) + penalty
      if (candidate < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, candidate)
        prev.set(edge.to, { station: current, edge })
        queue.push(edge.to, candidate)
      }
    }
  }

  // Rebuild the hops, then merge them into legs. Share hopsToLegs with `plan`, so both engines
  // build legs the same way.
  const hops: Hop[] = []
  let cursor = toStationId
  while (cursor !== fromStationId) {
    const step = prev.get(cursor)!
    hops.unshift({ from: step.station, to: cursor, edge: step.edge })
    cursor = step.station
  }

  return hopsToLegs(hops)
}
