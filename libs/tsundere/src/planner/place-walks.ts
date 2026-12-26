import type { GraphEdge, RouteGraph } from '../router'

/** A walk between a place and a station. */
export interface PlaceWalk {
  stationId: string
  distanceM: number
}

const walkTo = (to: string, distanceM: number): GraphEdge => ({ to, distanceM, lineCode: null, noTap: false })

/**
 * The graph for one search, with a place at either end. Walks only lead out of the origin and into
 * the destination, or a place becomes a shortcut between stations. The graph is shared, so never
 * change it or its arrays.
 */
export function withPlaceWalks(
  graph: RouteGraph,
  fromId: string,
  toId: string,
  accessWalks: readonly PlaceWalk[] = [],
  egressWalks: readonly PlaceWalk[] = []
): RouteGraph {
  if (accessWalks.length === 0 && egressWalks.length === 0) return graph

  const adjacency = new Map(graph.adjacency)
  const addPlace = (id: string, edges: GraphEdge[]) => {
    if (graph.adjacency.has(id)) throw new Error(`${id} is a station, so it can't be a place`)
    adjacency.set(id, edges)
  }

  if (accessWalks.length > 0) addPlace(fromId, accessWalks.map(walk => walkTo(walk.stationId, walk.distanceM)))
  if (egressWalks.length > 0) {
    addPlace(toId, [])
    for (const { stationId, distanceM } of egressWalks) {
      adjacency.set(stationId, [...(adjacency.get(stationId) ?? []), walkTo(toId, distanceM)])
    }
  }
  return { ...graph, adjacency }
}
