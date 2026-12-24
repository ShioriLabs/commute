import type { GraphEdge, RouteLeg } from '../router'

/** One traversal of one arc, in journey order. */
export interface Hop {
  from: string
  to: string
  edge: GraphEdge
  /*
   * True when this hop continues on the same line but on a different vehicle
   * (see ServiceBreak). Carried on the hop instead of re-derived here so leg
   * assembly stays a pure function of the path and `findRoute`, which does not
   * model breaks, stays unaffected.
   */
  breaksService?: boolean
}

/*
 * Hops to legs.
 *
 * Shared with findRoute so both engines assemble legs identically and Phase 2
 * diffs only reflect routing differences.
 *
 * Consecutive hops on one line merge into a single RIDE leg except across a
 * service break, where the line is the same but the train changes; merging
 * there would hide a second boarding the engine charged for. `stationIds` must
 * contain the complete ordered stop list because mergeInterlinedLegs in
 * apps/api matches it as a contiguous run against TOPOLOGY paths; any gap
 * stops interlined legs from merging without raising an error.
 *
 * `operator` is parsed by splitting the station id on '-', the one place this
 * package inspects a node id. RideLeg.operator is required downstream
 * (summarizeFares switches per-operator tariffs on it), and the format is
 * stable across every operator in the network, so a caller-supplied parser is
 * unnecessary.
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

/*
 * A label's back-pointer chain.
 *
 * Linked list instead of an array per label: a bag holds up to `maxSize` labels
 * per (stop, round) across four rounds, and copying the hop list into each
 * label would make the search quadratic in journey length.
 */
export interface Trace {
  hop: Hop
  previous: Trace | null
}

/** Walk a trace back to the origin and hand back the hops in journey order. */
export function traceToHops(trace: Trace | null): Hop[] {
  const hops: Hop[] = []
  for (let node = trace; node !== null; node = node.previous) {
    hops.unshift(node.hop)
  }
  return hops
}
