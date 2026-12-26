/**
 * Trace a whole line onto the map's drawn corridors. An unmatched pair draws nothing: a gap is
 * honest, a chord or a neighbour's stroke is wrong. Gated by colour and stroke width. Pure, shared
 * by the build script and tests.
 */

import { channelDistance, colourMatches, CORRIDOR_COLOUR_TOLERANCE, electArtworkColour } from './map-corridor-colour'
import {
  CORRIDOR_MATCH_MAX_DETOUR_RATIO,
  CORRIDOR_MATCH_MAX_DIST_WORLD,
  extractSubPolyline,
  matchCorridorPath,
  modeMatches,
  pickLegCorridor,
  prepareCorridors,
  projectOntoPolyline,
  type Corridor,
  type PreparedCorridor
} from './map-corridors'

/** A tap target's shape. Never import Point; map-renderer.ts can't load in plain node. */
export interface TracePoint {
  id: string
  station?: string
  ax: number
  ay: number
  bx: number
  by: number
}

/** Extra shapes have made-up ids; `station` has the real one. Same as pointStationId. */
const stationIdOf = (p: TracePoint): string => p.station ?? p.id

/** The parts of LineDetail used here, to keep app schemas out. */
export interface TraceableSegment {
  kind: string
  stations: Array<{ id: string }>
  /**
   * The station it branches from. The API leaves it out of a branch, so without it the line has a
   * gap there. A bare code (`JNG`).
   */
  joinsAtCode?: string | null
}

export interface TraceableLine {
  segments: TraceableSegment[]
}

/**
 * Brand colours of other lines on this pair's track, which is drawn once. See colourMatches. Per
 * pair, since only parts are shared.
 */
export type SharedTrackLookup = (fromId: string, toId: string) => readonly string[]

/** One run of the line, per segment. */
export interface TracedSegment {
  kind: string
  /** Edges as [ax, ay, bx, by]. Empty when nothing matched. */
  edges: Array<[number, number, number, number]>
  /** Stations with a drawn point, in order. */
  markers: string[]
  matchedPairs: number
  totalPairs: number
}

export interface TracedLine {
  segments: TracedSegment[]
  matchedPairs: number
  totalPairs: number
  /** The colour the stops voted for, for the build log. The brand when undecided. */
  tracedColour?: string
}

/**
 * The corridor for a run of stops, filtered by colour first, or a stray stub wins. Falls back to
 * any colour.
 */
function electCorridor(
  stops: ReadonlyArray<{ x: number, y: number }>,
  prepared: readonly PreparedCorridor[],
  colourAt: (index: number) => string | null,
  lineColour: string | undefined,
  modeOk: (index: number) => boolean
): number | undefined {
  const eligible: number[] = []
  for (let i = 0; i < prepared.length; i++) {
    if (modeOk(i) && colourMatches(colourAt(i), lineColour)) eligible.push(i)
  }

  if (eligible.length > 0 && eligible.length < prepared.length) {
    const subset = eligible.map(i => prepared[i])
    const picked = pickLegCorridor(stops, subset)
    if (picked !== undefined) return eligible[picked]
  }
  // Still filter by mode, or a rail line takes a BRT stroke.
  const modeOnly: number[] = []
  for (let i = 0; i < prepared.length; i++) if (modeOk(i)) modeOnly.push(i)
  if (modeOnly.length > 0 && modeOnly.length < prepared.length) {
    const picked = pickLegCorridor(stops, modeOnly.map(i => prepared[i]))
    if (picked !== undefined) return modeOnly[picked]
  }
  return pickLegCorridor(stops, prepared)
}

/** The full id for a `joinsAtCode`. Take the operator from the segment, else search every point. */
function resolveJoinId(
  code: string,
  ids: readonly string[],
  byStation: ReadonlyMap<string, TracePoint>
): string | null {
  const sibling = ids[0]
  if (sibling) {
    const dash = sibling.indexOf('-')
    if (dash > 0) {
      const candidate = `${sibling.slice(0, dash)}-${code}`
      if (byStation.has(candidate)) return candidate
    }
  }
  for (const id of byStation.keys()) {
    if (id.endsWith(`-${code}`)) return id
  }
  return null
}

/** A stop's midpoint and its tap bar. Match by the midpoint; use the bar only to ask if it is on a stroke. */
interface ResolvedStop {
  id: string
  x: number
  y: number
  ax: number
  ay: number
  bx: number
  by: number
}

/**
 * Distance from the tap bar, not the midpoint. A stroke can pass one end of a wide bar, as at
 * Cawang. Only for "is it on the stroke".
 */
function barDistance(stop: ResolvedStop, corridor: PreparedCorridor): number {
  const span = Math.hypot(stop.bx - stop.ax, stop.by - stop.ay)
  const mid = projectOntoPolyline(stop.x, stop.y, corridor).dist
  // Too short to matter.
  if (span < BAR_SAMPLE_MIN_SPAN_WORLD) return mid
  let best = mid
  for (let i = 0; i <= BAR_SAMPLE_STEPS; i++) {
    const t = i / BAR_SAMPLE_STEPS
    const d = projectOntoPolyline(
      stop.ax + (stop.bx - stop.ax) * t,
      stop.ay + (stop.by - stop.ay) * t,
      corridor
    ).dist
    if (d < best) best = d
  }
  return best
}

/** Below this a bar is a point. */
const BAR_SAMPLE_MIN_SPAN_WORLD = 20

/** Finds the near end of a 97-unit bar to within 5. */
const BAR_SAMPLE_STEPS = 20

/** A segment's stops in order, skipping ones not drawn. Shared by the vote and the matcher, so they agree. */
function resolveStops(
  segment: TraceableSegment,
  byStation: ReadonlyMap<string, TracePoint>
): ResolvedStop[] {
  const ids = segment.stations.map(station => station.id)

  // Add the station it branches from: at both ends of a LOOP, at the start of the rest.
  const joinId = segment.joinsAtCode ? resolveJoinId(segment.joinsAtCode, ids, byStation) : null
  if (joinId && ids[0] !== joinId) {
    ids.unshift(joinId)
    if (segment.kind === 'LOOP' && ids[ids.length - 1] !== joinId) ids.push(joinId)
  }

  const resolved: ResolvedStop[] = []
  for (const id of ids) {
    const point = byStation.get(id)
    if (!point) continue
    resolved.push({
      id,
      x: (point.ax + point.bx) / 2,
      y: (point.ay + point.by) / 2,
      ax: point.ax,
      ay: point.ay,
      bx: point.bx,
      by: point.by
    })
  }
  return resolved
}

// A pair across two corridors that meet, as from Duri to Tanah Abang. One hop only, never a search.
// Both halves pass the same colour test.
/** How far apart two ends may be. A station disc hides up to 50. */
const JOIN_EPSILON_WORLD = 56

function corridorEndpoints(corridor: PreparedCorridor): [readonly [number, number], readonly [number, number]] {
  return [corridor.pts[0], corridor.pts[corridor.pts.length - 1]]
}

/** For an end that meets another corridor's side, as at Puri Beta 2. Tighter, since it should touch. */
const JOIN_END_ON_BODY_WORLD = 6

/** Further than this, look for a better chain. Not a rejection. */
const NEAR_STROKE_WORLD = 40

/**
 * A chain must fit this many times better than a direct match. Known limit: refuses TJ:6V at
 * Mampang Prapatan. An absolute limit broke KCI:A.
 */
const CHAIN_PREFERENCE_MARGIN_RAIL = 25

/** For BRT, a chain wins when it lands within this. BRT is drawn in short pieces, so chains are normal. */
const CHAIN_MAX_FIT_WORLD_BRT = 30

/** Drop a corridor carrying this many times fewer stops than the elected one; it is a neighbour. */
const MINOR_CORRIDOR_STOP_RATIO = 3

/** Too few stops to judge by. */
const MIN_ELECTED_STOPS_TO_JUDGE = 6

/**
 * Join a pair to the one before. They can meet at two different points of a station. Never beyond
 * MAX_STATION_BRIDGE_WORLD.
 */
function bridgeFromPrevious(
  edges: Array<[number, number, number, number]>,
  path: ReadonlyArray<readonly [number, number]>
): boolean {
  const previous = edges[edges.length - 1]
  const head = path[0]
  if (!previous || !head) return true
  // Never bridge a sidestep. Checked here to cover every path.
  if (isSidestep(previous, path)) return false
  const step = Math.hypot(head[0] - previous[2], head[1] - previous[3])
  if (step <= MIN_BRIDGE_LENGTH_WORLD || step > MAX_STATION_BRIDGE_WORLD) return true
  /** Never cut a corner; the map always draws a curve there. */
  const bearing = (ax: number, ay: number, bx: number, by: number): number => {
    const angle = Math.atan2(by - ay, bx - ax) * 180 / Math.PI
    return ((angle % 180) + 180) % 180
  }
  const turn = (p: number, q: number): number => {
    const d = Math.abs(p - q) % 180
    return d > 90 ? 180 - d : d
  }
  const incoming = bearing(previous[0], previous[1], previous[2], previous[3])
  const across = bearing(previous[2], previous[3], head[0], head[1])
  if (turn(across, incoming) > BRIDGE_MAX_TURN_DEG) return false
  // The same for what it leads into. A zero-length bridge has no direction.
  if (path.length >= 2) {
    const outgoing = bearing(head[0], head[1], path[1][0], path[1][1])
    if (turn(across, outgoing) > BRIDGE_MAX_TURN_DEG) return false
  }
  edges.push([previous[2], previous[3], head[0], head[1]])
  return true
}

/** As points, for the sidestep test. */
function chainHead(
  chainEdges: ReadonlyArray<readonly [number, number, number, number]>
): Array<readonly [number, number]> {
  const first = chainEdges[0]
  if (!first) return []
  return [[first[0], first[1]], [first[2], first[3]]]
}

/** A short step sideways that then goes on as before, like a stair. */
function isSidestep(
  previous: readonly [number, number, number, number],
  path: ReadonlyArray<readonly [number, number]>
): boolean {
  if (path.length < 2) return false
  const step = Math.hypot(path[0][0] - previous[2], path[0][1] - previous[3])
  if (step < MIN_BRIDGE_LENGTH_WORLD || step > MAX_SIDESTEP_WORLD) return false
  const bearing = (ax: number, ay: number, bx: number, by: number): number => {
    const angle = Math.atan2(by - ay, bx - ax) * 180 / Math.PI
    return ((angle % 180) + 180) % 180
  }
  const between = (p: number, q: number): number => {
    const d = Math.abs(p - q) % 180
    return d > 90 ? 180 - d : d
  }
  const before = bearing(previous[0], previous[1], previous[2], previous[3])
  const across = bearing(previous[2], previous[3], path[0][0], path[0][1])
  const after = bearing(path[0][0], path[0][1], path[1][0], path[1][1])
  // Crosses both, which keep the same heading.
  return between(across, before) > SIDESTEP_MIN_TURN_DEG
    && between(across, after) > SIDESTEP_MIN_TURN_DEG
    && between(before, after) < SIDESTEP_MAX_DRIFT_DEG
}

/** Whether a chain stays in the line's own colour. Tests midpoints. */
function chainCorridorInk(
  chained: { edges: Array<[number, number, number, number]> },
  prepared: readonly PreparedCorridor[],
  colourAt: (index: number) => string | null,
  tracedColour: string | undefined
): boolean {
  if (!tracedColour) return false
  for (const [ax, ay, bx, by] of chained.edges) {
    const mx = (ax + bx) / 2
    const my = (ay + by) / 2
    let nearest = Infinity
    let ink: string | null = null
    for (let i = 0; i < prepared.length; i++) {
      const dist = projectOntoPolyline(mx, my, prepared[i]).dist
      if (dist < nearest) {
        nearest = dist
        ink = colourAt(i)
      }
    }
    if (nearest > ON_INK_WORLD) continue
    if (!ink || channelDistance(ink, tracedColour) !== 0) return false
  }
  return true
}

/** How close a midpoint must be to be on a stroke. */
const ON_INK_WORLD = 12.5

/** Within this, two chains fit equally, and the midpoint decides. */
const FIT_TIE_WORLD = 15

/** The same for tap bars, which measure under one unit. */
const BAR_TIE_WORLD = 0.5

/** A bar this long decides by itself, as at Cawang. Ordinary haltes are 26 to 76 and need the midpoint. */
const INTERCHANGE_BAR_SPAN_WORLD = 85

/** Shorter is a fragment, so its stop count says nothing. Fragments reach 309, real ones start at 1726. */
const SHORT_CORRIDOR_WORLD = 600

/** The way back from a terminal drawn as its own arm. Null for all but TJ:14's Senen spur. */
function terminalReturnArc(
  a: ResolvedStop,
  b: ResolvedStop,
  corridor: PreparedCorridor | undefined
): Array<[number, number]> | null {
  if (!corridor) return null
  const total = corridorLength(corridor)
  if (total <= 0) return null
  const tip = corridor.pts[corridor.pts.length - 1]
  // Where the end meets its own body.
  let closure: { s: number, dist: number } | null = null
  for (let i = 0; i < corridor.pts.length - 1; i++) {
    if (total - corridor.cums[i + 1] < RING_CLOSURE_MIN_SEPARATION_WORLD) break
    const ax = corridor.pts[i][0]
    const ay = corridor.pts[i][1]
    const dx = corridor.pts[i + 1][0] - ax
    const dy = corridor.pts[i + 1][1] - ay
    const lenSq = dx * dx + dy * dy
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((tip[0] - ax) * dx + (tip[1] - ay) * dy) / lenSq)) : 0
    const dist = Math.hypot(tip[0] - (ax + t * dx), tip[1] - (ay + t * dy))
    if (!closure || dist < closure.dist) {
      closure = { s: corridor.cums[i] + t * Math.sqrt(lenSq), dist }
    }
  }
  if (!closure || closure.dist > RING_CLOSURE_WORLD) return null

  const pa = projectOntoPolyline(a.x, a.y, corridor)
  const pb = projectOntoPolyline(b.x, b.y, corridor)
  // The ring must close at the junction.
  if (Math.abs(pa.s - closure.s) > RING_CLOSURE_JUNCTION_WORLD) return null
  // The far stop must come before the end.
  if (pb.s <= pa.s) return null
  const arc = extractSubPolyline(corridor, pb.s, total)
  return arc.length >= 2 ? arc : null
}

/** How near an end must come to close. */
const RING_CLOSURE_WORLD = 6

/** Skip this much, or the end matches its own segment. */
const RING_CLOSURE_MIN_SEPARATION_WORLD = 200

/** How near the junction must be to the closure. Keep it tight. */
const RING_CLOSURE_JUNCTION_WORLD = 15

/** Total length. */
function corridorLength(corridor: PreparedCorridor | undefined): number {
  if (!corridor) return 0
  return corridor.cums[corridor.cums.length - 1] ?? 0
}

/** The worse of the pair's two distances. From the midpoint, never the bar, or good chains are missed. */
function worstEndpointDistance(
  a: { x: number, y: number },
  b: { x: number, y: number },
  corridor: PreparedCorridor
): number {
  return Math.max(
    projectOntoPolyline(a.x, a.y, corridor).dist,
    projectOntoPolyline(b.x, b.y, corridor).dist
  )
}

/**
 * A wider reach, only along one axis and in one colour, as for TJ:6B at Mampang Prapatan. Distance
 * alone would join unrelated strokes.
 */
const JOIN_COLLINEAR_EPSILON_WORLD = 90

/** How far off the axis still counts as straight. */
const JOIN_COLLINEAR_TOLERANCE_WORLD = 3

/** Shorter needs no connector. */
const MIN_BRIDGE_LENGTH_WORLD = 0.5

/** Real steps at a station are 22 to 98. */
const MAX_STATION_BRIDGE_WORLD = 100

// Longer is the line really going somewhere. Parallel strokes are 12 to 24 apart.
/** How much of a line its exact colour must cover before ignoring similar ones. */
const EXACT_INK_COVERAGE = 2 / 3

/**
 * How far a colour may be and still be the same ink. Real ones are within 24, the nearest other
 * koridor is 56.
 */
const OWN_HEX_TOLERANCE = 30

const MAX_SIDESTEP_WORLD = 60

/** How sharply a stair must turn. */
const SIDESTEP_MIN_TURN_DEG = 60
const SIDESTEP_MAX_DRIFT_DEG = 20

/** How far a bridge may turn before it cuts a corner. */
const BRIDGE_MAX_TURN_DEG = 35

function joinsEndToEnd(a: PreparedCorridor, b: PreparedCorridor): [number, number] | null {
  for (const p of corridorEndpoints(a)) {
    for (const q of corridorEndpoints(b)) {
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= JOIN_EPSILON_WORLD) return [p[0], p[1]]
    }
  }
  // A wider break in one straight run. See JOIN_COLLINEAR_EPSILON_WORLD.
  if (a.c && b.c && channelDistance(a.c, b.c) === 0) {
    for (const p of corridorEndpoints(a)) {
      for (const q of corridorEndpoints(b)) {
        const dx = Math.abs(p[0] - q[0])
        const dy = Math.abs(p[1] - q[1])
        if (Math.hypot(dx, dy) > JOIN_COLLINEAR_EPSILON_WORLD) continue
        if (dx <= JOIN_COLLINEAR_TOLERANCE_WORLD || dy <= JOIN_COLLINEAR_TOLERANCE_WORLD) return [p[0], p[1]]
      }
    }
  }
  // One's end on the other's side.
  for (const p of corridorEndpoints(a)) {
    if (projectOntoPolyline(p[0], p[1], b).dist <= JOIN_END_ON_BODY_WORLD) return [p[0], p[1]]
  }
  for (const q of corridorEndpoints(b)) {
    if (projectOntoPolyline(q[0], q[1], a).dist <= JOIN_END_ON_BODY_WORLD) return [q[0], q[1]]
  }
  return null
}

/** Match only among corridors this line may use. Maps indices back to the full list. */
function matchWithinEligible(
  a: { x: number, y: number },
  b: { x: number, y: number },
  prepared: readonly PreparedCorridor[],
  eligible: (index: number) => boolean,
  preferIndex: number | undefined
): { path: Array<[number, number]>, index: number, loopArc?: boolean } | null {
  const indices: number[] = []
  for (let i = 0; i < prepared.length; i++) {
    if (eligible(i)) indices.push(i)
  }
  if (indices.length === 0) return null
  const subset = indices.map(i => prepared[i])
  const prefer = preferIndex !== undefined ? indices.indexOf(preferIndex) : -1
  const match = matchCorridorPath(a.x, a.y, b.x, b.y, subset, {
    preferIndex: prefer >= 0 ? prefer : undefined
  })
  return match ? { path: match.path, index: indices[match.index], loopArc: match.loopArc } : null
}

function matchAcrossJoin(
  a: ResolvedStop,
  b: ResolvedStop,
  prepared: readonly PreparedCorridor[],
  eligible: (index: number) => boolean,
  // Where the drawn line ends. Among equal chains, prefer the one that continues it. Absent for the
  // first pair.
  continueFrom?: readonly [number, number]
): { edges: Array<[number, number, number, number]>, fit: number } | null {
  let best: Array<[number, number, number, number]> | null = null
  let bestFit = Infinity
  let bestMidFit = Infinity
  let bestGap = Infinity
  for (let i = 0; i < prepared.length; i++) {
    if (!eligible(i)) continue
    // Must reach the first stop.
    if (projectOntoPolyline(a.x, a.y, prepared[i]).dist > CORRIDOR_MATCH_MAX_DIST_WORLD) continue
    for (let j = 0; j < prepared.length; j++) {
      if (i === j || !eligible(j)) continue
      if (projectOntoPolyline(b.x, b.y, prepared[j]).dist > CORRIDOR_MATCH_MAX_DIST_WORLD) continue
      const join = joinsEndToEnd(prepared[i], prepared[j])
      if (!join) continue
      const first = matchCorridorPath(a.x, a.y, join[0], join[1], [prepared[i]])
      const second = matchCorridorPath(join[0], join[1], b.x, b.y, [prepared[j]])
      if (!first || !second) continue
      const edges: Array<[number, number, number, number]> = []
      for (const path of [first.path, second.path]) {
        // Bridge the halves; they can end apart.
        const tail = edges[edges.length - 1]
        if (tail && path.length > 0) {
          const [hx, hy] = path[0]
          // Only when they don't touch.
          if (Math.hypot(hx - tail[2], hy - tail[3]) > MIN_BRIDGE_LENGTH_WORLD) {
            edges.push([tail[2], tail[3], hx, hy])
          }
        }
        for (let k = 0; k < path.length - 1; k++) {
          edges.push([path[k][0], path[k][1], path[k + 1][0], path[k + 1][1]])
        }
      }
      if (edges.length === 0) continue
      // Keep the chain closest to both stops, not the first one found.
      // Test the detour on the whole path. Two good halves can still make a huge loop.
      const straight = Math.hypot(b.x - a.x, b.y - a.y)
      if (straight > 0) {
        let chained = 0
        for (const [ex, ey, fx, fy] of edges) chained += Math.hypot(fx - ex, fy - ey)
        if (chained > CORRIDOR_MATCH_MAX_DETOUR_RATIO * straight) continue
      }
      // Fit by the bar, ties by the midpoint. Both are needed at Cawang.
      const fit = Math.max(barDistance(a, prepared[i]), barDistance(b, prepared[j]))
      const midFit = Math.max(
        projectOntoPolyline(a.x, a.y, prepared[i]).dist,
        projectOntoPolyline(b.x, b.y, prepared[j]).dist
      )
      // Both stops must be on ink, or a chain crosses gaps where nothing is drawn, as on KCI:A.
      // Infinity without a line to continue.
      const head = edges[0]
      const gap = continueFrom && head
        ? Math.hypot(head[0] - continueFrom[0], head[1] - continueFrom[1])
        : Infinity
      const decisivelyCloser = fit < bestFit - FIT_TIE_WORLD
      const comparable = fit < bestFit + FIT_TIE_WORLD
      // Continuity, then fit, then the midpoint.
      const continuesBetter = comparable && gap + FIT_TIE_WORLD < bestGap
      const sameContinuity = comparable && Math.abs(gap - bestGap) <= FIT_TIE_WORLD
      // The bar first; at a wide one the midpoint picks the wrong end.
      // Only at wide bars.
      // At a wide bar, the bar decides and a worse fit is refused.
      const wideBar = Math.hypot(b.bx - b.ax, b.by - b.ay) >= INTERCHANGE_BAR_SPAN_WORLD
      const barDecides = wideBar && sameContinuity && Math.abs(fit - bestFit) > BAR_TIE_WORLD
      const closerOnBar = barDecides && fit < bestFit
      const midpointDecides = sameContinuity && !barDecides && midFit < bestMidFit
      if (decisivelyCloser || continuesBetter || closerOnBar || midpointDecides) {
        bestFit = Math.min(fit, bestFit)
        bestMidFit = midFit
        bestGap = gap
        best = edges
      }
    }
  }
  if (best) return { edges: best, fit: bestFit }

  // A ring closed by a short fillet back onto the same stroke, as TJ:1 at Kota Tua. Without it, the
  // pair goes the wrong way round.
  for (let i = 0; i < prepared.length; i++) {
    if (!eligible(i)) continue
    const ring = prepared[i]
    if (projectOntoPolyline(a.x, a.y, ring).dist > CORRIDOR_MATCH_MAX_DIST_WORLD) continue
    if (projectOntoPolyline(b.x, b.y, ring).dist > CORRIDOR_MATCH_MAX_DIST_WORLD) continue
    for (let k = 0; k < prepared.length; k++) {
      if (k === i || !eligible(k)) continue
      const link = prepared[k]
      if (corridorLength(link) > RING_LINK_MAX_WORLD) continue
      const head = link.pts[0]
      const tail = link.pts[link.pts.length - 1]
      const onA = projectOntoPolyline(head[0], head[1], ring)
      const onB = projectOntoPolyline(tail[0], tail[1], ring)
      if (onA.dist > JOIN_END_ON_BODY_WORLD || onB.dist > JOIN_END_ON_BODY_WORLD) continue
      // Out to the link, across, and on to the stop.
      for (const [near, far] of [[onA, onB], [onB, onA]] as const) {
        const first = matchCorridorPath(a.x, a.y, ring.pts[0][0], ring.pts[0][1], [ring])
        if (!first) continue
        const out = extractSubPolyline(ring, projectOntoPolyline(a.x, a.y, ring).s, near.s)
        const rest = extractSubPolyline(ring, far.s, projectOntoPolyline(b.x, b.y, ring).s)
        if (out.length < 2 || rest.length < 2) continue
        const crossing = near === onA ? link.pts : [...link.pts].reverse()
        const path = [...out, ...crossing, ...rest]
        let total = 0
        for (let n = 1; n < path.length; n++) {
          total += Math.hypot(path[n][0] - path[n - 1][0], path[n][1] - path[n - 1][1])
        }
        const straight = Math.hypot(b.x - a.x, b.y - a.y)
        if (straight <= 0 || total > CORRIDOR_MATCH_MAX_DETOUR_RATIO * straight) continue
        const edges: Array<[number, number, number, number]> = []
        for (let n = 0; n < path.length - 1; n++) {
          if (Math.hypot(path[n + 1][0] - path[n][0], path[n + 1][1] - path[n][1]) < MIN_BRIDGE_LENGTH_WORLD) continue
          edges.push([path[n][0], path[n][1], path[n + 1][0], path[n + 1][1]])
        }
        if (edges.length === 0) continue
        const fit = Math.max(barDistance(a, ring), barDistance(b, ring))
        if (fit < bestFit) {
          bestFit = fit
          best = edges
        }
      }
    }
  }

  return best ? { edges: best, fit: bestFit } : null
}

/** The longest such fillet. TJ:1's is 42. */
const RING_LINK_MAX_WORLD = 120

export function traceLine(
  line: TraceableLine,
  points: readonly TracePoint[],
  corridors: readonly Corridor[],
  // For tests. Null means unknown, never excluded.
  corridorColour: ReadonlyArray<string | null> | undefined,
  // Undefined turns the colour test off.
  lineColour: string | undefined,
  // Without it, the colour test is strict.
  sharedTrack?: SharedTrackLookup,
  // BRT or rail. Always pass it when known; undefined turns the mode test off.
  isBrt?: boolean
): TracedLine {
  // An exact id beats an alias, then the first alias. The same rule everywhere.
  const byStation = new Map<string, TracePoint>()
  for (const p of points) {
    const stationId = stationIdOf(p)
    if (p.id === stationId || !byStation.has(stationId)) byStation.set(stationId, p)
  }

  // Every shape of a station. Some are drawn once per line, as at Flyover Jatinegara. See chooseDrawnPoint.
  const shapesByStation = new Map<string, TracePoint[]>()
  for (const p of points) {
    const stationId = stationIdOf(p)
    const list = shapesByStation.get(stationId)
    if (list) list.push(p)
    else shapesByStation.set(stationId, [p])
  }

  const prepared = corridors.length > 0 ? prepareCorridors(corridors) : []
  /** The corridor's colour, unless a test overrides it. */
  const colourAt = (index: number): string | null =>
    corridorColour?.[index] ?? corridors[index]?.c ?? null
  /** Undefined allows both modes. */
  const modeOk = (index: number): boolean => {
    if (isBrt === undefined) return true
    const corridor = prepared[index]
    return corridor ? modeMatches(corridor, isBrt) : false
  }
  const segments: TracedSegment[] = []
  let matchedPairs = 0
  let totalPairs = 0

  /** Find every stop first; the vote needs the whole line. */
  const resolvedBySegment = line.segments.map(segment => resolveStops(segment, byStation))

  /** The colour the line is drawn in. See electArtworkColour. Only corridors of its mode vote. */
  const modeEligible: Array<{ c: string, project: (x: number, y: number) => number }> = []
  for (let i = 0; i < prepared.length; i++) {
    if (!modeOk(i)) continue
    const corridor = prepared[i]
    modeEligible.push({
      c: colourAt(i) ?? '',
      project: (x, y) => projectOntoPolyline(x, y, corridor).dist
    })
  }
  const allStops = resolvedBySegment.flat()

  const tracedColour = electArtworkColour(allStops, modeEligible, lineColour)

  // Then pick again among stations drawn twice, now that the colour is known.
  const ambiguous = new Set<string>()
  for (const stop of allStops) {
    if ((shapesByStation.get(stop.id)?.length ?? 0) > 1) ambiguous.add(stop.id)
  }
  if (ambiguous.size > 0 && tracedColour) {
    /** The shape on the line's own ink, else the first. */
    const chooseDrawnPoint = (stationId: string): TracePoint | undefined => {
      const shapes = shapesByStation.get(stationId)
      if (!shapes || shapes.length < 2) return byStation.get(stationId)
      // By the matcher's colour test, not an exact colour, which most lines lack. It must also be
      // on its stroke.
      const first = byStation.get(stationId)
      // The stroke must also reach a neighbouring stop, as at Tanjung Priok.
      const neighbours: Array<{ x: number, y: number }> = []
      for (const resolved of resolvedBySegment) {
        for (let i = 0; i < resolved.length; i++) {
          if (resolved[i].id !== stationId) continue
          if (i > 0) neighbours.push(resolved[i - 1])
          if (i < resolved.length - 1) neighbours.push(resolved[i + 1])
        }
      }
      const reachesNeighbour = (corridor: PreparedCorridor): boolean => {
        if (neighbours.length === 0) return true
        for (const n of neighbours) {
          if (projectOntoPolyline(n.x, n.y, corridor).dist <= CORRIDOR_MATCH_MAX_DIST_WORLD) return true
        }
        return false
      }
      let best: TracePoint | undefined
      let bestDist = Infinity
      for (const shape of shapes) {
        const x = (shape.ax + shape.bx) / 2
        const y = (shape.ay + shape.by) / 2
        let onInk = Infinity
        for (let i = 0; i < prepared.length; i++) {
          if (!modeOk(i)) continue
          const ink = colourAt(i)
          if (!ink || !colourMatches(ink, tracedColour)) continue
          if (!reachesNeighbour(prepared[i])) continue
          onInk = Math.min(onInk, projectOntoPolyline(x, y, prepared[i]).dist)
        }
        if (onInk < bestDist) {
          bestDist = onInk
          best = shape
        }
      }
      // Only when clearly better, or it depends on the order of points.
      if (first && best && best !== first) {
        const fx = (first.ax + first.bx) / 2
        const fy = (first.ay + first.by) / 2
        let firstOnInk = Infinity
        for (let i = 0; i < prepared.length; i++) {
          if (!modeOk(i)) continue
          const ink = colourAt(i)
          if (!ink || !colourMatches(ink, tracedColour)) continue
          firstOnInk = Math.min(firstOnInk, projectOntoPolyline(fx, fy, prepared[i]).dist)
        }
        if (firstOnInk <= ON_INK_WORLD) return first
      }
      // Only when on its stroke, else keep the first.
      return bestDist <= ON_INK_WORLD ? best : byStation.get(stationId)
    }
    const chosen = new Map<string, TracePoint>()
    for (const stationId of ambiguous) {
      const point = chooseDrawnPoint(stationId)
      if (point) chosen.set(stationId, point)
    }
    for (const resolved of resolvedBySegment) {
      for (const stop of resolved) {
        const point = chosen.get(stop.id)
        if (!point) continue
        stop.x = (point.ax + point.bx) / 2
        stop.y = (point.ay + point.by) / 2
        stop.ax = point.ax
        stop.ay = point.ay
        stop.bx = point.bx
        stop.by = point.by
      }
    }
  }

  /** The line's own colour, not just a similar one. See OWN_HEX_TOLERANCE. */
  const isOwnHex = (ink: string | null): boolean =>
    !!ink && !!tracedColour && channelDistance(ink, tracedColour) <= OWN_HEX_TOLERANCE

  // How many of the whole line's stops each corridor reaches. A segment can be too short to tell,
  // as TJ:7F's loop.
  const lineServesCache = new Map<number, number>()
  const lineServes = (index: number): number => {
    const hit = lineServesCache.get(index)
    if (hit !== undefined) return hit
    const corridor = prepared[index]
    let count = 0
    if (corridor) {
      for (const stop of allStops) {
        if (projectOntoPolyline(stop.x, stop.y, corridor).dist <= NEAR_STROKE_WORLD) count++
      }
    }
    lineServesCache.set(index, count)
    return count
  }
  // The most of any corridor.
  let bestLineServes = 0
  for (let i = 0; i < prepared.length; i++) {
    if (modeOk(i) && colourMatches(colourAt(i), tracedColour)) {
      bestLineServes = Math.max(bestLineServes, lineServes(i))
    }
  }

  // Whether the exact colour covers most of the line. Then drop similar ones, which keeps TJ:7F off
  // TJ:5's stroke.
  const exactInkStops = new Set<number>()
  for (let i = 0; i < prepared.length; i++) {
    if (!modeOk(i)) continue
    const ink = colourAt(i)
    if (!ink || !tracedColour || channelDistance(ink, tracedColour) !== 0) continue
    allStops.forEach((stop, index) => {
      if (projectOntoPolyline(stop.x, stop.y, prepared[i]).dist <= NEAR_STROKE_WORLD) {
        exactInkStops.add(index)
      }
    })
  }
  const hasOwnInk = allStops.length > 0
    && exactInkStops.size >= allStops.length * EXACT_INK_COVERAGE

  for (let segmentIndex = 0; segmentIndex < line.segments.length; segmentIndex++) {
    const segment = line.segments[segmentIndex]
    const resolved = resolvedBySegment[segmentIndex]

    const edges: Array<[number, number, number, number]> = []
    let segMatched = 0
    // Used last, so a run stays on one stroke.
    let lastCorridor: number | undefined
    const segTotal = Math.max(0, resolved.length - 1)

    if (resolved.length >= 2 && prepared.length > 0) {
      // Once per segment; a branch has its own stroke.
      // Strict on colour. Sharing is allowed per pair, below.
      const preferIndex = electCorridor(resolved, prepared, colourAt, tracedColour, modeOk)
      // Cached per segment.
      const servesCache = new Map<number, number>()
      const servesCount = (index: number): number => {
        const hit = servesCache.get(index)
        if (hit !== undefined) return hit
        const corridor = prepared[index]
        let count = 0
        if (corridor) {
          for (const stop of resolved) {
            if (projectOntoPolyline(stop.x, stop.y, corridor).dist <= CORRIDOR_MATCH_MAX_DIST_WORLD) count++
          }
        }
        servesCache.set(index, count)
        return count
      }
      const electedServes = preferIndex !== undefined ? servesCount(preferIndex) : 0
      for (let i = 0; i < resolved.length - 1; i++) {
        const a = resolved[i]
        const b = resolved[i + 1]
        const shared = sharedTrack ? sharedTrack(a.id, b.id) : undefined
        /** Mode first, always. */
        const eligible = (index: number) => modeOk(index)
          && carriesLine(index, shared)
          && colourMatches(colourAt(index), tracedColour, shared)
        // Filter before matching, or a neighbour wins by one unit and the pair is lost.
        // Own colour first. Lines that share stops can still have separate strokes.
        /** A corridor with almost none of the line's stops is a neighbour. BRT only. */
        const carriesLine = (index: number, sharedColours?: readonly string[]): boolean => {
          if (isBrt !== true || preferIndex === undefined) return true
          // With its own ink, a line never takes a similar one, except on shared track.
          if (hasOwnInk) {
            const ink = colourAt(index)
            if (!ink || !tracedColour) return false
            if (isOwnHex(ink)) return true
            if (sharedColours) {
              for (const other of sharedColours) {
                if (channelDistance(ink, other) <= CORRIDOR_COLOUR_TOLERANCE) return true
              }
            }
            return false
          }
          // Judge by the whole line.
          // Short corridors are exempt; they can't reach many stops.
          if (corridorLength(prepared[index]) > SHORT_CORRIDOR_WORLD
            && bestLineServes >= MIN_ELECTED_STOPS_TO_JUDGE
            && lineServes(index) * MINOR_CORRIDOR_STOP_RATIO < bestLineServes
            // So are pieces in the line's own colour.
            && !isOwnHex(colourAt(index))) {
            return false
          }
          if (electedServes < MIN_ELECTED_STOPS_TO_JUDGE) return true
          // So are pieces in the elected corridor's exact colour. A tolerance would let in other koridors.
          const electedInk = colourAt(preferIndex)
          const ink = colourAt(index)
          if (electedInk && ink && channelDistance(ink, electedInk) === 0) return true
          // And in the line's own ink, for when the vote picked a neighbour, as on TJ:3H.
          if (isOwnHex(ink)) return true
          return servesCount(index) * MINOR_CORRIDOR_STOP_RATIO >= electedServes
        }
        /** In the colour of a line that serves both stops. */
        const strict = (index: number) => modeOk(index) && carriesLine(index) && colourMatches(colourAt(index), tracedColour)
        // Try the own colour first, alone and as a chain, or TJ:6 follows TJ:4's stroke.
        // Prefer the last corridor, or the line zigzags between parallel strokes. Only a preference.
        // But never over the line's own ink, or one shared pair drags the rest along.
        const stickyInk = lastCorridor !== undefined ? colourAt(lastCorridor) : null
        const stickyIsOwn = !!stickyInk && !!tracedColour && channelDistance(stickyInk, tracedColour) === 0
        const sticky = stickyIsOwn ? lastCorridor : preferIndex
        const own = matchWithinEligible(a, b, prepared, strict, sticky)
        // A loop is the last resort, so try a chain first.
        // For chains that continue it.
        const drawnEnd = edges.length > 0
          ? [edges[edges.length - 1][2], edges[edges.length - 1][3]] as const
          : undefined
        const ownChain = own && !own.loopArc ? null : matchAcrossJoin(a, b, prepared, strict, drawnEnd)
        // A chain beats a loop only when it fits better, as TJ:14's Kemayoran circle shows.
        const chainBeatsArc = own?.loopArc === true
          && ownChain !== null
          && ownChain.fit < worstEndpointDistance(a, b, prepared[own.index])
        if ((!own || chainBeatsArc) && ownChain) {
          if (ownChain.edges.length > 0) {
            if (!bridgeFromPrevious(edges, chainHead(ownChain.edges))) continue
          }
          edges.push(...ownChain.edges)
          segMatched++
          continue
        }
        const match = own ?? matchWithinEligible(a, b, prepared, eligible, sticky)
        // A stop far off its stroke may be on a branch, as at Puri Beta 2. Take a closer chain when
        // there is one.
        // Measured from the bar, or a wide one looks far off, as at Cawang.
        const directFit = match
          ? Math.max(barDistance(a, prepared[match.index]), barDistance(b, prepared[match.index]))
          : Infinity
        // A chain never replaces a match on the line's own ink.
        const matchIsOwnInk = match !== null
          && !!tracedColour
          && channelDistance(colourAt(match.index) ?? '', tracedColour) === 0
        if (directFit > NEAR_STROKE_WORLD) {
          const chained = matchAcrossJoin(a, b, prepared, strict, drawnEnd)
            ?? matchAcrossJoin(a, b, prepared, eligible, drawnEnd)
          // Only when clearly better; one stroke is safer than two.
          // And never when it leaves the line's own colour.
          // Only for lines with exact ink; others differ from their brand.
          const chainIsOwnInk = chained !== null
            && (!hasOwnInk || chainCorridorInk(chained, prepared, colourAt, tracedColour))
          if (
            chained
            && (!matchIsOwnInk || chainIsOwnInk)
            && (isBrt === true
              ? chained.fit <= CHAIN_MAX_FIT_WORLD_BRT && chained.fit < directFit
              : chained.fit * CHAIN_PREFERENCE_MARGIN_RAIL < directFit)
          ) {
            if (chained.edges.length > 0) {
              if (!bridgeFromPrevious(edges, chainHead(chained.edges))) continue
            }
            edges.push(...chained.edges)
            segMatched++
            continue
          }
        }
        if (!match) {
          // Nothing reaches both, so try two that meet. Own colour first.
          const chained = matchAcrossJoin(a, b, prepared, strict, drawnEnd)
            ?? matchAcrossJoin(a, b, prepared, eligible, drawnEnd)
          if (chained) {
            if (chained.edges.length > 0) {
              if (!bridgeFromPrevious(edges, chainHead(chained.edges))) continue
            }
            edges.push(...chained.edges)
            segMatched++
          }
          // Leave a gap, never a chord.
          continue
        }
        // Join it to the last pair at their shared station. Only when close, or it invents track.
        // Refuse a pair that needs a sidestep. A gap is honest.
        if (!bridgeFromPrevious(edges, match.path)) {
          lastCorridor = undefined
          continue
        }
        lastCorridor = match.index
        for (let j = 0; j < match.path.length - 1; j++) {
          const [ax, ay] = match.path[j]
          const [bx, by] = match.path[j + 1]
          edges.push([ax, ay, bx, by])
        }
        // A terminal with its way back drawn apart. Only TJ:14's Senen spur.
        const returnArc = terminalReturnArc(a, b, prepared[match.index])
        if (returnArc) {
          for (let j = 0; j < returnArc.length - 1; j++) {
            const [ax, ay] = returnArc[j]
            const [bx, by] = returnArc[j + 1]
            if (Math.hypot(bx - ax, by - ay) < MIN_BRIDGE_LENGTH_WORLD) continue
            edges.push([ax, ay, bx, by])
          }
        }
        segMatched++
      }
    }

    matchedPairs += segMatched
    totalPairs += segTotal
    segments.push({
      kind: segment.kind,
      edges,
      markers: resolved.map(r => r.id),
      matchedPairs: segMatched,
      totalPairs: segTotal
    })
  }

  return { segments, matchedPairs, totalPairs, tracedColour }
}
