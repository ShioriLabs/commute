import type { Operator, OPERATORS } from '@commute/constants'
import { TOPOLOGY, type Branch, type LineTopology, type Stop } from 'db/data/topology'
import type { Line, LineDetail, LineDetailSegment, LineDetailStation, LineSegmentKind } from 'models/line'
import { lineKey } from 'utils/ids'

export function findTopology(operator: Operator, lineCode: string): LineTopology | null {
  return TOPOLOGY.find(t => t.operator === operator && t.lineCode === lineCode) ?? null
}

/** Every stop on the line as station ids, both directions and branches. */
export function collectStationIds(topology: LineTopology): string[] {
  const toId = (stop: Stop) => `${topology.operator}-${stop.station}`
  return [
    ...topology.path.map(toId),
    // Include reverse-only stops, or the line page loses them.
    ...(topology.pathReverse ?? []).map(toId),
    ...(topology.branches ?? []).flatMap(branch => branch.path.map(toId))
  ]
}

/**
 * Stretches only the reverse direction serves, each attached where it leaves the trunk. A LOOP
 * returns to the same stop; anything else is a RAMP.
 */
function reverseOnlyBranches(
  topology: LineTopology
): Array<{ fromStation: string, path: Stop[], kind: LineSegmentKind }> {
  let reverse = topology.pathReverse
  if (!reverse) return []

  const forward = new Set(topology.path.map(stop => stop.station))
  const out: Array<{ fromStation: string, path: Stop[], kind: LineSegmentKind }> = []
  let run: Stop[] = []
  // Where the current run leaves the trunk.
  let anchor: string | null = null

  /** A circuit closes across both directions, never within one. */
  const forwardOrder = topology.path.map(stop => stop.station)
  const terminus = forwardOrder[0]
  const close = (rejoin: string | null, rejoinStop: Stop | null): void => {
    if (run.length === 0 || !anchor) return
    // The run reaches the terminus and the forward path returns through its junction.
    const closesRing = rejoin === terminus && forwardOrder.indexOf(anchor) > 0
    // Add the stop where the run rejoins, or its exit is never drawn. A LOOP closes on its own.
    if (!closesRing && rejoinStop) run.push(rejoinStop)
    out.push({ fromStation: anchor, path: run, kind: closesRing ? 'LOOP' : 'RAMP' })
    run = []
  }

  // A reverse-only stop at the head is a spur off the next shared stop.
  if (reverse.length > 1 && !forward.has(reverse[0]!.station)) {
    let i = 0
    while (i < reverse.length && !forward.has(reverse[i]!.station)) i++
    const junction = reverse[i]
    if (junction) {
      out.push({
        fromStation: junction.station,
        path: reverse.slice(0, i).reverse(),
        kind: 'RAMP'
      })
    }
    // Start from the junction, so the spur isn't repeated.
    reverse = reverse.slice(i)
  }

  for (const stop of reverse) {
    if (forward.has(stop.station)) {
      close(stop.station, stop)
      anchor = stop.station
      continue
    }
    run.push(stop)
  }
  // A run that never rejoins ends at the terminus.
  close(null, null)

  // Add pairs adjacent only in reverse as two-stop RAMPs, or they are never drawn. The Kota Tua
  // ring needs this.
  const adjacentInForward = new Set<string>()
  for (let i = 0; i < topology.path.length - 1; i++) {
    adjacentInForward.add(pairKey(topology.path[i]!.station, topology.path[i + 1]!.station))
  }
  const emitted = new Set<string>()
  for (let i = 0; i < reverse.length - 1; i++) {
    const from = reverse[i]!
    const to = reverse[i + 1]!
    if (!forward.has(from.station) || !forward.has(to.station)) continue
    const key = pairKey(from.station, to.station)
    if (adjacentInForward.has(key) || emitted.has(key)) continue
    emitted.add(key)
    out.push({ fromStation: from.station, path: [to], kind: 'RAMP' })
  }

  return out
}

/** Key for a pair of adjacent stops, either way. */
function pairKey(a: string, b: string): string {
  return a < b ? `${a}~${b}` : `${b}~${a}`
}

/** What we need from StationRepository.getByIds. */
interface HydratedStation {
  id: string
  code: string
  /** Already the display name. */
  name: string
  lines: string[]
}

/**
 * The first branch off the trunk's end is the mainline (Bogor), later ones ramps (Nambo).
 * TOPOLOGY's order matters.
 */
function classifyBranch(branch: Branch, topology: LineTopology, isFirstNonLoop: boolean): LineSegmentKind {
  if (branch.closeTo) return 'LOOP'
  const trunkEnd = topology.path.at(-1)?.station
  if (isFirstNonLoop && trunkEnd !== undefined && branch.fromStation === trunkEnd) return 'CONTINUATION'
  return 'RAMP'
}

export function buildLineDetail(
  topology: LineTopology,
  line: Line,
  operator: typeof OPERATORS[Operator],
  stationsById: Map<string, HydratedStation>,
  // Station id to other operators' lines, by transfer.
  transferLinesById: Map<string, string[]> = new Map()
): LineDetail {
  const toDetailStation = (stop: Stop): LineDetailStation | null => {
    const id = `${topology.operator}-${stop.station}`
    const station = stationsById.get(id)
    if (!station) {
      // Don't fail the page over a stop missing from the DB.
      console.warn(`[lines] station ${id} in topology but not in DB; skipping`)
      return null
    }
    // Line keys, as in Station.lines.
    const currentKey = lineKey(topology.operator, line.lineCode)
    const otherLines = station.lines.filter(key => key !== currentKey)
    return {
      id: station.id,
      code: station.code,
      name: station.name,
      stationNumber: stop.pos,
      isInterchange: otherLines.length > 0,
      otherLines,
      transferLines: transferLinesById.get(station.id) ?? []
    }
  }

  const mapStops = (stops: Stop[]): LineDetailStation[] =>
    stops.map(toDetailStation).filter((s): s is LineDetailStation => s !== null)

  const segments: LineDetailSegment[] = [{
    kind: 'TRUNK',
    joinsAtCode: null,
    stations: mapStops(topology.path)
  }]

  for (const stretch of reverseOnlyBranches(topology)) {
    segments.push({
      kind: stretch.kind,
      joinsAtCode: stretch.fromStation,
      stations: mapStops(stretch.path)
    })
  }

  let seenNonLoop = false
  for (const branch of topology.branches ?? []) {
    const kind = classifyBranch(branch, topology, !seenNonLoop)
    if (kind !== 'LOOP') seenNonLoop = true
    segments.push({
      kind,
      joinsAtCode: branch.fromStation,
      stations: mapStops(branch.path)
    })
  }

  return {
    operator: { code: operator.code, name: operator.name },
    line,
    segments
  }
}
