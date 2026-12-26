import { Operator } from '@commute/constants'
import { LineTopology } from 'db/data/topology'
import { LOOP_DISCRIMINATORS, getLineGraph } from 'utils/directions'
import { chainHops, stopLists } from 'utils/edgeChain'
import { findTopology } from 'utils/topology'
import { memoize } from 'utils/memo'
import { lineKey } from 'utils/ids'

/** Where loop trains end mid-loop. See LOOP_DISCRIMINATORS in utils/directions.ts. */
const LOOP_SERVICE_TERMINI: Record<string, string[]> = {
  'KCI:C': ['KPB', 'AK']
}

export interface Headsign {
  code: string
  /** Set when boarding outside the loop for a stop inside it. */
  viaCode: string | null
}

/** The trunk plus its continuation branch. Mirror classifyBranch in utils/topology.ts. */
function buildTrunkSpine(topology: LineTopology): string[] {
  const spine = topology.path.map(stop => stop.station)
  const firstNonLoop = (topology.branches ?? []).find(branch => !branch.closeTo)
  if (firstNonLoop && firstNonLoop.fromStation === spine[spine.length - 1]) {
    spine.push(...firstNonLoop.path.map(stop => stop.station))
  }
  return spine
}

/** Stops passed without calling, by hop `from>to`. Without these, the walk finds a false fork. */
const bridgedStopsCache = new Map<string, Map<string, string[]>>()
function bridgedStops(lineKey: string, topology: LineTopology): Map<string, string[]> {
  return memoize(bridgedStopsCache, lineKey, () => {
    const bridged = new Map<string, string[]>()
    if (!topology.pathReverse) {
      for (const hop of stopLists(topology).flatMap(chainHops)) {
        if (hop.via.length > 0) bridged.set(`${hop.from.station}>${hop.to.station}`, hop.via.map(stop => stop.station))
      }
    }
    return bridged
  })
}

/**
 * Where a leg's bus ends, for a line with its own stop list each way. The merged graph forks where
 * the lists differ, so read the list. A list can run past the terminus to turn around (13 at CBD
 * Ciledug), so stop where the other direction starts.
 */
function listedTerminus(topology: LineTopology, stationCodes: string[]): string | null {
  if (!topology.pathReverse) return null
  const [out, back] = [topology.path, topology.pathReverse].map(list => list.map(stop => stop.station)) as [string[], string[]]
  for (const [list, other] of [[out, back], [back, out]] as const) {
    const start = list.findIndex((_, i) => stationCodes.every((code, j) => list[i + j] === code))
    if (start === -1) continue
    const ahead = list.slice(start + stationCodes.length - 1)
    return ahead.includes(other[0]!) ? other[0]! : ahead.at(-1)!
  }
  return null
}

/** Follow a leg's direction to its terminus. Null for unknown lines, closed loops and unclear forks. */
export function computeHeadsignCode(
  operator: Operator,
  lineCode: string,
  stationCodes: string[]
): Headsign | null {
  if (stationCodes.length < 2) return null
  const topology = findTopology(operator, lineCode)
  if (!topology) return null
  const listed = listedTerminus(topology, stationCodes)
  if (listed) return { code: listed, viaCode: null }

  const graph = getLineGraph(operator, lineCode, topology)
  let prev = stationCodes[stationCodes.length - 2]!
  let current = stationCodes[stationCodes.length - 1]!
  if (!graph.adjacency.has(current)) return null

  const key = lineKey(operator, lineCode)
  const serviceTermini = new Set(LOOP_SERVICE_TERMINI[key] ?? [])
  const loopInterior = new Set(
    (topology.branches ?? [])
      .filter(branch => branch.closeTo)
      .flatMap(branch => branch.path.map(stop => stop.station))
  )
  const spine = buildTrunkSpine(topology)
  const visited = new Set(stationCodes)
  const bridged = bridgedStops(key, topology)
  for (let i = 1; i < stationCodes.length; i++) {
    for (const code of bridged.get(`${stationCodes[i - 1]}>${stationCodes[i]}`) ?? []) visited.add(code)
  }

  const finish = (code: string): Headsign => {
    // Boarding inside the loop already fixes the side.
    if (!serviceTermini.has(code) || loopInterior.has(stationCodes[0]!)) {
      return { code, viaCode: null }
    }
    /** Both sides leave the same way, so name the via. */
    const via = (LOOP_DISCRIMINATORS[key] ?? [])
      .find(discriminator => discriminator !== code && visited.has(discriminator))
    return { code, viaCode: via ?? null }
  }

  for (let step = 0; step <= graph.adjacency.size; step++) {
    if (serviceTermini.has(current)) return finish(current)
    const forward = (graph.adjacency.get(current) ?? []).filter(code => code !== prev)
    if (forward.length === 0) return finish(current) // the line's terminus
    const candidates = forward.filter(code => !visited.has(code))
    if (candidates.length === 0) return null // closed a loop

    let next: string
    if (candidates.length === 1) {
      next = candidates[0]!
    } else {
      // Follow the mainline at a fork; give up when it isn't clear.
      const index = spine.indexOf(current)
      const mainline = candidates.filter(code =>
        index !== -1 && (spine[index - 1] === code || spine[index + 1] === code)
      )
      if (mainline.length !== 1) return null
      next = mainline[0]!
    }
    visited.add(next)
    prev = current
    current = next
  }
  return null
}
