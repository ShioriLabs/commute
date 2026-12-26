import type { GraphEdge, RouteLeg } from '../router'

/** One traversal of one arc, in journey order. */
export interface Hop {
  from: string
  to: string
  edge: GraphEdge
  /** Same line, different vehicle. See ServiceBreak. */
  breaksService?: boolean
}

/**
 * Turn hops into legs, for both engines. Merge hops on one line, except across a service break.
 * Keep `stationIds` complete: mergeInterlinedLegs in apps/api matches it against the topology and
 * fails silently on a gap. The only place that parses a station id, for `RideLeg.operator`, which
 * fares depend on.
 */
export function hopsToLegs(hops: readonly Hop[]): RouteLeg[] {
  const legs: RouteLeg[] = []
  for (const hop of hops) {
    const last = legs[legs.length - 1]
    if (hop.edge.lineCode === null) {
      legs.push({
        type: 'TRANSFER',
        fromStationId: hop.from,
        toStationId: hop.to,
        distanceM: hop.edge.distanceM,
        noTap: hop.edge.noTap ?? false
      })
    } else if (last && last.type === 'RIDE' && last.lineCode === hop.edge.lineCode && !hop.breaksService) {
      last.toStationId = hop.to
      last.stationIds.push(hop.to)
      last.distanceM += hop.edge.distanceM
    } else {
      legs.push({
        type: 'RIDE',
        lineCode: hop.edge.lineCode,
        operator: hop.from.split('-')[0]!,
        fromStationId: hop.from,
        toStationId: hop.to,
        stationIds: [hop.from, hop.to],
        distanceM: hop.edge.distanceM
      })
    }
  }
  return legs
}

/** A label's back-pointers. A linked list, since copying hops into every label would be quadratic. */
export interface Trace {
  hop: Hop
  previous: Trace | null
}

/** Follow a trace back and return the hops in journey order. */
export function traceToHops(trace: Trace | null): Hop[] {
  const hops: Hop[] = []
  for (let node = trace; node !== null; node = node.previous) {
    hops.unshift(node.hop)
  }
  return hops
}
