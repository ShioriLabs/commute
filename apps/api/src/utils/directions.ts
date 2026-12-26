import {
  BOUND_FOR_STATION_ALIASES,
  DIRECTION_LABEL_BOOST_STATIONS,
  LoopRotation,
  OFF_TOPOLOGY_TERMINUS_PROXIES,
  Operator,
  loopRotationOf
} from '@commute/constants'
import { NON_INTERCHANGE_MEMBERSHIPS, TOPOLOGY, LineTopology } from 'db/data/topology'
import { GroupingSchedule } from 'db/schemas/schedules'
import { memoize } from 'utils/memo'
import { lineKey } from 'utils/ids'

/** Daily trains a terminus needs to name a group. Keeps rare diversions out of the label. */
const SPINE_MIN_TRAINS_PER_DAY = 5

/** Label: the first prominent stops, then the end. */
const LABEL_MAX_LEADING_STOPS = 2

/** The Cikarang loop's two sides, for finding the via from a path. The API's own via is often missing. */
export const LOOP_DISCRIMINATORS: Record<string, [string, string]> = {
  'KCI:C': ['MRI', 'PSE']
}

const VIA_NAME_TO_CODE: Record<string, string> = {
  'Manggarai': 'MRI',
  'Pasar Senen': 'PSE'
}

export interface LineGraph {
  adjacency: Map<string, string[]>
  degree: Map<string, number>
}

export function buildLineGraph(topology: LineTopology): LineGraph {
  const adjacency = new Map<string, string[]>()

  const link = (from: string, to: string) => {
    const neighbors = adjacency.get(from) ?? []
    if (!neighbors.includes(to)) neighbors.push(to)
    adjacency.set(from, neighbors)
  }
  const addEdge = (a: string, b: string) => {
    link(a, b)
    link(b, a)
  }

  for (let i = 0; i < topology.path.length - 1; i++) {
    addEdge(topology.path[i]!.station, topology.path[i + 1]!.station)
  }
  for (const branch of topology.branches ?? []) {
    const sequence = [branch.fromStation, ...branch.path.map(stop => stop.station)]
    if (branch.closeTo) sequence.push(branch.closeTo)
    for (let i = 0; i < sequence.length - 1; i++) {
      addEdge(sequence[i]!, sequence[i + 1]!)
    }
  }

  const degree = new Map([...adjacency].map(([station, neighbors]) => [station, neighbors.length]))
  return { adjacency, degree }
}

/** Cached per isolate by (operator, lineCode). */
const lineGraphCache = new Map<string, LineGraph>()

export function getLineGraph(operator: Operator, lineCode: string, topology: LineTopology): LineGraph {
  return memoize(lineGraphCache, lineKey(operator, lineCode), () => buildLineGraph(topology))
}

export function bfsPath(
  graph: LineGraph,
  from: string,
  to: string,
  banned?: ReadonlySet<string>
): string[] | null {
  if (from === to) return [from]
  if (!graph.adjacency.has(from) || !graph.adjacency.has(to)) return null

  const previous = new Map<string, string | null>([[from, null]])
  const queue = [from]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const next of graph.adjacency.get(current) ?? []) {
      if (previous.has(next) || banned?.has(next)) continue
      previous.set(next, current)
      if (next === to) {
        const path = [to]
        while (previous.get(path[path.length - 1]!) !== null) {
          path.push(previous.get(path[path.length - 1]!)!)
        }
        return path.reverse()
      }
      queue.push(next)
    }
  }
  return null
}

/** Walk through the via station when given, even if it isn't shortest. */
export function viaAwarePath(
  graph: LineGraph,
  from: string,
  to: string,
  viaCode: string | null
): string[] | null {
  if (viaCode && viaCode !== from && viaCode !== to && graph.adjacency.has(viaCode)) {
    const firstLeg = bfsPath(graph, from, viaCode)
    if (firstLeg) {
      const banned = new Set(firstLeg.slice(0, -1))
      banned.delete(to)
      const secondLeg = bfsPath(graph, viaCode, to, banned)
      if (secondLeg) return [...firstLeg, ...secondLeg.slice(1)]
    }
  }
  return bfsPath(graph, from, to)
}

/** Walk a loop the way the trip runs. Null when the walk misses the loop. */
export function rotationPath(
  graph: LineGraph,
  topology: LineTopology,
  from: string,
  to: string,
  rotation: LoopRotation
): string[] | null {
  const loop = (topology.branches ?? []).find(branch => branch.closeTo === branch.fromStation)
  if (!loop || from === to) return null
  const junction = loop.fromStation
  const ring = [junction, ...loop.path.map(stop => stop.station)]
  if (rotation === 'against') ring.reverse().unshift(ring.pop()!)
  const onRing = new Set(ring)
  const offRing = new Set(ring.filter(code => code !== junction))

  const around = (start: string, end: string) => {
    const i = ring.indexOf(start)
    const path = [start]
    for (let step = 1; step <= ring.length; step++) {
      const code = ring[(i + step) % ring.length]!
      path.push(code)
      if (code === end) return path
    }
    return null
  }

  if (onRing.has(from) && onRing.has(to)) return around(from, to)
  if (onRing.has(from) && from !== junction) {
    const toJunction = around(from, junction)
    const tail = bfsPath(graph, junction, to, offRing)
    return toJunction && tail ? [...toJunction, ...tail.slice(1)] : null
  }
  if (onRing.has(to) && to !== junction) {
    const head = bfsPath(graph, from, junction, offRing)
    const fromJunction = around(junction, to)
    return head && fromJunction ? [...head, ...fromJunction.slice(1)] : null
  }
  return null
}

export function normalizeStationName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export interface StationNameIndex {
  byNormalizedName: Map<string, string>
  displayNameByCode: Map<string, string>
}

export function buildStationNameIndex(
  rows: { code: string, name: string, formattedName: string | null }[]
): StationNameIndex {
  const byNormalizedName = new Map<string, string>()
  const displayNameByCode = new Map<string, string>()
  for (const row of rows) {
    byNormalizedName.set(normalizeStationName(row.name), row.code)
    if (row.formattedName) byNormalizedName.set(normalizeStationName(row.formattedName), row.code)
    displayNameByCode.set(row.code, row.formattedName ?? row.name)
  }
  return { byNormalizedName, displayNameByCode }
}

export function resolveBoundForCode(boundFor: string, index: StationNameIndex): string | null {
  const normalized = normalizeStationName(boundFor)
  return BOUND_FOR_STATION_ALIASES[normalized] ?? index.byNormalizedName.get(normalized) ?? null
}

/** Count lines per station; more than one is an interchange. */
export function buildLineMembershipCount(operator: Operator): Map<string, number> {
  const lineCodesByStation = new Map<string, Set<string>>()
  for (const topology of TOPOLOGY) {
    if (topology.operator !== operator) continue
    const stops = [
      ...topology.path,
      ...(topology.branches ?? []).flatMap(branch => branch.path)
    ]
    for (const stop of stops) {
      if (NON_INTERCHANGE_MEMBERSHIPS.some(m => m.operator === operator && m.station === stop.station && m.lineCode === topology.lineCode)) continue
      const lineCodes = lineCodesByStation.get(stop.station) ?? new Set()
      lineCodes.add(topology.lineCode)
      lineCodesByStation.set(stop.station, lineCodes)
    }
  }
  return new Map([...lineCodesByStation].map(([station, lineCodes]) => [station, lineCodes.size]))
}

export interface BoundForEntry {
  boundFor: string
  via: string | null
  /** Works for compact and full schedule rows. */
  schedules: GroupingSchedule[]
}

export interface DirectionGroupCore {
  key: string
  label: string[]
  nextHopCode: string | null
  destinations: BoundForEntry[]
}

export function syntheticGroup(entry: BoundForEntry): DirectionGroupCore {
  return {
    key: `SYN:${entry.boundFor}:${entry.via ?? ''}`,
    label: [entry.boundFor],
    nextHopCode: null,
    destinations: [entry]
  }
}

interface WalkedDestination extends BoundForEntry {
  path: string[]
  proxied: boolean
}

export function groupDirections(params: {
  operator: Operator
  lineCode: string
  stationCode: string
  topology: LineTopology | null
  entries: BoundForEntry[]
  nameIndex: StationNameIndex | null
  lineMembershipCount: Map<string, number>
}): DirectionGroupCore[] {
  const { operator, lineCode, stationCode, topology, entries, nameIndex, lineMembershipCount } = params

  const graph = topology ? getLineGraph(operator, lineCode, topology) : null
  const hasViaSplitEntries = entries.some(entry => entry.via !== null)
  const discriminators = LOOP_DISCRIMINATORS[lineKey(operator, lineCode)]

  const synthetic: DirectionGroupCore[] = []
  const walkedGroups = new Map<string, WalkedDestination[]>()

  const line = lineKey(operator, lineCode)
  const addWalked = (entry: BoundForEntry, walkTarget: string, viaCode: string | null, proxied: boolean) => {
    // Walk loop trips the way they run, not the shorter way.
    const byRotation = new Map<LoopRotation | null, GroupingSchedule[]>()
    for (const schedule of entry.schedules) {
      const rotation = topology ? loopRotationOf(line, schedule.tripNumber) : null
      byRotation.set(rotation, [...(byRotation.get(rotation) ?? []), schedule])
    }
    for (const [rotation, schedules] of byRotation) {
      const path = rotation ? rotationPath(graph!, topology!, stationCode, walkTarget, rotation) : null
      addWalkedPath({ ...entry, schedules }, path ?? shortestPath(walkTarget, viaCode), proxied)
    }
  }

  const shortestPath = (walkTarget: string, viaCode: string | null) => {
    let path = viaAwarePath(graph!, stationCode, walkTarget, viaCode)
    if (path && !viaCode && discriminators) {
      // Angke is equally far both ways; prefer the Manggarai side.
      const preferred = viaAwarePath(graph!, stationCode, walkTarget, discriminators[0])
      if (preferred && preferred.length === path.length) path = preferred
    }
    return path
  }

  const addWalkedPath = (entry: BoundForEntry, path: string[] | null, proxied: boolean) => {
    if (!path || path.length < 2) {
      synthetic.push(syntheticGroup(entry))
      return
    }
    const canonicalVia = discriminators?.find(d => path.slice(1).includes(d)) ?? ''
    const key = `${path[1]}:${canonicalVia}`
    const group = walkedGroups.get(key) ?? []
    group.push({ ...entry, path, proxied })
    walkedGroups.set(key, group)
  }

  for (const entry of entries) {
    if (!graph || !nameIndex) {
      synthetic.push(syntheticGroup(entry))
      continue
    }
    const destinationCode = resolveBoundForCode(entry.boundFor, nameIndex)
    if (!destinationCode || destinationCode === stationCode) {
      synthetic.push(syntheticGroup(entry))
      continue
    }
    const viaCode = entry.via ? VIA_NAME_TO_CODE[entry.via] ?? null : null

    if (graph.adjacency.has(destinationCode)) {
      addWalked(entry, destinationCode, viaCode, false)
      continue
    }

    const proxy = OFF_TOPOLOGY_TERMINUS_PROXIES[`${operator}:${lineCode}:${destinationCode}`]
    if (!proxy || proxy.walkToward === stationCode) {
      synthetic.push(syntheticGroup(entry))
      continue
    }
    if (proxy.viaFromTripPrefix && viaCode === null && hasViaSplitEntries) {
      // Split proxied trains by trip-number prefix.
      const { prefix, via, elseVia } = proxy.viaFromTripPrefix
      const onPrefix = entry.schedules.filter(s => (s.tripNumber ?? '').startsWith(prefix))
      const offPrefix = entry.schedules.filter(s => !(s.tripNumber ?? '').startsWith(prefix))
      if (onPrefix.length > 0) addWalked({ ...entry, schedules: onPrefix }, proxy.walkToward, via, true)
      if (offPrefix.length > 0) addWalked({ ...entry, schedules: offPrefix }, proxy.walkToward, elseVia, true)
    } else {
      addWalked(entry, proxy.walkToward, viaCode, true)
    }
  }

  // Each group's spine: the path to its farthest regular terminus.
  const spines = new Map<string, WalkedDestination>()
  for (const [key, destinations] of walkedGroups) {
    const qualifying = destinations.filter(d => d.schedules.length >= SPINE_MIN_TRAINS_PER_DAY)
    const pool = qualifying.length > 0 ? qualifying : destinations
    const owner = pool.reduce((best, candidate) =>
      candidate.path.length > best.path.length
      || (candidate.path.length === best.path.length && candidate.schedules.length > best.schedules.length)
        ? candidate
        : best
    )
    spines.set(key, owner)
  }

  // Ignore stations on several spines; they tell nothing apart.
  const interiorCounts = new Map<string, number>()
  for (const owner of spines.values()) {
    for (const code of new Set(owner.path.slice(1, -1))) {
      interiorCounts.set(code, (interiorCounts.get(code) ?? 0) + 1)
    }
  }

  const groups: DirectionGroupCore[] = []
  for (const [key, destinations] of walkedGroups) {
    const owner = spines.get(key)!
    const spine = owner.path
    const spineEnd = spine[spine.length - 1]!

    const terminusTrains = new Map<string, number>()
    for (const destination of destinations) {
      const terminus = destination.path[destination.path.length - 1]!
      terminusTrains.set(terminus, (terminusTrains.get(terminus) ?? 0) + destination.schedules.length)
    }

    let labelCodes = spine.slice(1).filter((code) => {
      if (code !== spineEnd && (interiorCounts.get(code) ?? 0) >= 2) return false
      return (lineMembershipCount.get(code) ?? 0) > 1
        || (graph!.degree.get(code) ?? 0) >= 3
        || DIRECTION_LABEL_BOOST_STATIONS.has(`${operator}:${code}`)
        || (terminusTrains.get(code) ?? 0) >= SPINE_MIN_TRAINS_PER_DAY
        || code === spineEnd
    })
    if (labelCodes.length > LABEL_MAX_LEADING_STOPS + 1) {
      labelCodes = [...labelCodes.slice(0, LABEL_MAX_LEADING_STOPS), spineEnd]
    }

    const label = labelCodes.map(code => nameIndex!.displayNameByCode.get(code) ?? code)
    if (owner.proxied && labelCodes[labelCodes.length - 1] === spineEnd) {
      // The real terminus is outside the topology.
      label[label.length - 1] = owner.boundFor
    }

    groups.push({
      key,
      label,
      nextHopCode: spine[1]!,
      destinations: mergeSameDestination([...destinations]
        .sort((a, b) => b.path.length - a.path.length)
        .map(({ boundFor, via, schedules }) => ({ boundFor, via, schedules })))
    })
  }

  const totalTrains = (group: DirectionGroupCore) =>
    group.destinations.reduce((sum, destination) => sum + destination.schedules.length, 0)

  return [...groups, ...synthetic].sort((a, b) =>
    totalTrains(b) - totalTrains(a) || a.key.localeCompare(b.key)
  )
}

/** Rejoin a bucket whose halves landed in one group. */
function mergeSameDestination(destinations: BoundForEntry[]): BoundForEntry[] {
  const merged = new Map<string, BoundForEntry>()
  for (const destination of destinations) {
    const key = `${destination.boundFor}:${destination.via ?? ''}`
    const existing = merged.get(key)
    if (!existing) {
      merged.set(key, destination)
      continue
    }
    existing.schedules = [...existing.schedules, ...destination.schedules]
      .sort((a, b) => new Date(a.estimatedDeparture).getTime() - new Date(b.estimatedDeparture).getTime())
  }
  return [...merged.values()]
}
