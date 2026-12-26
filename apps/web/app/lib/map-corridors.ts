/**
 * Trace a route along the map's drawn lines instead of straight chords. Pure geometry in map units.
 * Corridors have no line name, so match by position; colour only filters.
 */

/**
 * A drawn corridor. `w` is the stroke: 15 for BRT, 25 for rail. Only width tells the modes apart;
 * their colours overlap.
 */
export interface Corridor {
  w: number
  c: string
  pts: ReadonlyArray<readonly [number, number]>
}

export interface CorridorsManifest {
  version: string
  corridors: Corridor[]
  /** Interchange connectors, for walks only. Optional, for old cached manifests. */
  connectors?: Array<Array<[number, number]>>
}

/** `cums[i]` is the length up to pts[i]. Compute once per model. */
export interface PreparedCorridor {
  pts: ReadonlyArray<readonly [number, number]>
  cums: Float64Array
  /** A filter, not a name. See Corridor. */
  c: string
  /** Tells rail from BRT. See Corridor. */
  w: number
}

/** The nearest point on a polyline, and how far along it is. */
export interface Projection {
  dist: number
  s: number
}

/**
 * How far a stop may be from its corridor. High, since the artwork breaks at junctions (Puri Beta 2
 * is 101 away). Checked against every TJ pair.
 */
export const CORRIDOR_MATCH_MAX_DIST_WORLD = 110

/** Reject detours. The worst real curve is 1.42; a loop runs to 100 and more. */
export const CORRIDOR_MATCH_MAX_DETOUR_RATIO = 2.5

/** Shorter than this is one point, so draw a chord. */
const MIN_SUBPATH_LENGTH = 0.5

export function prepareCorridor(corridor: Corridor): PreparedCorridor {
  const { pts } = corridor
  const cums = new Float64Array(pts.length)
  for (let i = 1; i < pts.length; i++) {
    cums[i] = cums[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  }
  return { pts, cums, c: corridor.c, w: corridor.w }
}

/** Between the two stroke widths, 15 and 25. */
const BRT_STROKE_MAX_WIDTH = 20

/** By width, never by colour; the palettes overlap. */
export function isBrtCorridor(corridor: { w: number }): boolean {
  return corridor.w <= BRT_STROKE_MAX_WIDTH
}

/** Whether the corridor and the line are the same mode. Shared by the overlay and the tracer. */
export function modeMatches(corridor: { w: number }, legIsBrt: boolean): boolean {
  return isBrtCorridor(corridor) === legIsBrt
}

export function prepareCorridors(corridors: readonly Corridor[]): PreparedCorridor[] {
  return corridors.filter(c => c.pts.length >= 2).map(prepareCorridor)
}

/** The closest point on the polyline. A plain scan is fast enough. */
export function projectOntoPolyline(x: number, y: number, corridor: PreparedCorridor): Projection {
  const { pts, cums } = corridor
  let bestDist = Infinity
  let bestS = 0
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i][0]
    const ay = pts[i][1]
    const dx = pts[i + 1][0] - ax
    const dy = pts[i + 1][1] - ay
    const lenSq = dx * dx + dy * dy
    // Clamp to the segment, or a stop matches a line it only points at.
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / lenSq)) : 0
    const footX = ax + t * dx
    const footY = ay + t * dy
    const dist = Math.hypot(x - footX, y - footY)
    // Strictly less, so ties always resolve the same way.
    if (dist < bestDist) {
      bestDist = dist
      bestS = cums[i] + t * Math.sqrt(lenSq)
    }
  }
  return { dist: bestDist, s: bestS }
}

/**
 * The stretch between two lengths, backwards when s1 < s0. Interpolate the ends; vertices would
 * miss the pin.
 */
export function extractSubPolyline(
  corridor: PreparedCorridor,
  s0: number,
  s1: number
): Array<[number, number]> {
  if (Math.abs(s1 - s0) < MIN_SUBPATH_LENGTH) return []
  const reversed = s1 < s0
  const lo = reversed ? s1 : s0
  const hi = reversed ? s0 : s1
  const out: Array<[number, number]> = [pointAtArcLength(corridor, lo)]
  const { cums } = corridor
  for (let i = 0; i < cums.length; i++) {
    // Strictly between, or an end repeats.
    if (cums[i] > lo && cums[i] < hi) out.push([corridor.pts[i][0], corridor.pts[i][1]])
  }
  out.push(pointAtArcLength(corridor, hi))
  return reversed ? out.reverse() : out
}

/** The point at a length along the line, clamped. */
export function pointAtArcLength(corridor: PreparedCorridor, s: number): [number, number] {
  const { pts, cums } = corridor
  const total = cums[cums.length - 1]
  if (s <= 0) return [pts[0][0], pts[0][1]]
  if (s >= total) return [pts[pts.length - 1][0], pts[pts.length - 1][1]]
  let i = 0
  while (i < cums.length - 2 && cums[i + 1] < s) i++
  const segLen = cums[i + 1] - cums[i]
  const t = segLen > 0 ? (s - cums[i]) / segLen : 0
  return [
    pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t,
    pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t
  ]
}

export function polylineLength(pts: ReadonlyArray<readonly [number, number]>): number {
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  }
  return total
}

/**
 * The path between two stops, or null for a chord. Both must be near the same corridor; at
 * Jatinegara the nearest one is the wrong one.
 */
export interface CorridorMatch {
  path: Array<[number, number]>
  /** In the corridors array. */
  index: number
  /** A last resort. Prefer a chain of connecting pieces. */
  loopArc?: boolean
}

/**
 * The corridor serving most of the leg's stops. Elect per leg, not per pair, or the route zigzags
 * between parallel strokes. The same both ways. Undefined below two stops.
 */
export function pickLegCorridor(
  stops: ReadonlyArray<{ x: number, y: number }>,
  corridors: readonly PreparedCorridor[],
  opts?: { maxDistWorld?: number }
): number | undefined {
  const maxDist = opts?.maxDistWorld ?? CORRIDOR_MATCH_MAX_DIST_WORLD
  let bestIndex: number | undefined
  let bestServed = 0
  let bestTotal = Infinity
  for (let i = 0; i < corridors.length; i++) {
    let served = 0
    let total = 0
    for (const stop of stops) {
      const { dist } = projectOntoPolyline(stop.x, stop.y, corridors[i])
      if (dist <= maxDist) {
        served++
        total += dist
      }
    }
    // One stop is not enough.
    if (served < 2) continue
    if (served > bestServed || (served === bestServed && total < bestTotal)) {
      bestIndex = i
      bestServed = served
      bestTotal = total
    }
  }
  return bestIndex
}

export function matchCorridorPath(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  corridors: readonly PreparedCorridor[],
  opts?: {
    maxDistWorld?: number
    maxDetourRatio?: number
    preferIndex?: number
    /** Corridors this leg may use. Filter before sorting, or the right one is lost behind a wrong one. */
    eligible?: (index: number) => boolean
  }
): CorridorMatch | null {
  const maxDist = opts?.maxDistWorld ?? CORRIDOR_MATCH_MAX_DIST_WORLD
  const maxDetour = opts?.maxDetourRatio ?? CORRIDOR_MATCH_MAX_DETOUR_RATIO
  const straight = Math.hypot(bx - ax, by - ay)
  if (straight <= 0) return null

  // A loop that failed only on the ratio.
  let loopArc: (CorridorMatch & { worst: number }) | null = null
  const candidates: Array<{ corridor: PreparedCorridor, worst: number, sa: number, sb: number, index: number }> = []
  for (let i = 0; i < corridors.length; i++) {
    const corridor = corridors[i]
    const pa = projectOntoPolyline(ax, ay, corridor)
    const pb = projectOntoPolyline(bx, by, corridor)
    const worst = Math.max(pa.dist, pb.dist)
    if (worst <= maxDist) candidates.push({ corridor, worst, sa: pa.s, sb: pb.s, index: i })
  }
  if (opts?.eligible) {
    for (let i = candidates.length - 1; i >= 0; i--) {
      if (!opts.eligible(candidates[i].index)) candidates.splice(i, 1)
    }
  }
  // The leg's corridor first, then the best fit. It must still pass every test. Break ties by
  // index, or a new file could redraw routes.
  candidates.sort((p, q) => {
    if (opts?.preferIndex !== undefined) {
      const pp = p.index === opts.preferIndex ? 0 : 1
      const qp = q.index === opts.preferIndex ? 0 : 1
      if (pp !== qp) return pp - qp
    }
    return (p.worst - q.worst) || (p.index - q.index)
  })

  for (const candidate of candidates) {
    const path = extractSubPolyline(candidate.corridor, candidate.sa, candidate.sb)
    if (path.length >= 2 && polylineLength(path) <= maxDetour * straight) {
      // A much closer loop beats this one, as at the ends of TJ:1 and TJ:14.
      if (loopArc && loopArc.worst * LOOP_ARC_FIT_ADVANTAGE < candidate.worst) {
        return { path: loopArc.path, index: loopArc.index, loopArc: true }
      }
      return { path, index: candidate.index }
    }
    // At a loop terminal the detour is the route, as on TJ:12. Only when nothing else fits, and the
    // stop is on the stroke.
    if (
      path.length >= 2
      && candidate.worst <= LOOP_ARC_MAX_FIT_WORLD
      && polylineLength(path) <= LOOP_ARC_MAX_DETOUR_RATIO * straight
    ) {
      loopArc ??= { path, index: candidate.index, worst: candidate.worst }
    }
    // A stroke that doubles back passes a stop twice, as TJ:7F does. Try the other pass before giving up.
    // A loop that ends on its own stroke, as TJ:1 does at Blok M. Run to the end and rejoin there.
    const closed = closingPath(candidate.corridor, candidate.sa, candidate.sb)
    if (closed && polylineLength(closed) <= maxDetour * straight) {
      return { path: closed, index: candidate.index }
    }
    for (const [sa, sb] of alternativeFeet(candidate.corridor, ax, ay, bx, by, maxDist)) {
      const alt = extractSubPolyline(candidate.corridor, sa, sb)
      if (alt.length < 2) continue
      if (polylineLength(alt) > maxDetour * straight) continue
      // Only passes about as close as the nearest, or the path cuts a corner.
      const daAlt = Math.hypot(alt[0][0] - ax, alt[0][1] - ay)
      const dbAlt = Math.hypot(alt[alt.length - 1][0] - bx, alt[alt.length - 1][1] - by)
      const nearestA = projectOntoPolyline(ax, ay, candidate.corridor).dist
      const nearestB = projectOntoPolyline(bx, by, candidate.corridor).dist
      if (daAlt > nearestA + ALTERNATIVE_FOOT_SLACK_WORLD) continue
      if (dbAlt > nearestB + ALTERNATIVE_FOOT_SLACK_WORLD) continue
      return { path: alt, index: candidate.index }
    }
  }
  return loopArc ? { path: loopArc.path, index: loopArc.index, loopArc: true } : null
}

/** TJ:12 needs 13.08, the most of any. */
const LOOP_ARC_MAX_DETOUR_RATIO = 15

/** How close the loop must be. Terminals draw their stops beside it. */
const LOOP_ARC_MAX_FIT_WORLD = 60

/** How much closer than the straight match. TJ:1 needs 1.66. */
const LOOP_ARC_FIT_ADVANTAGE = 1.5

/** Run to the corridor's end, then on from where it rejoins. Null unless it closes on itself. */
function closingPath(
  corridor: PreparedCorridor,
  sa: number,
  sb: number
): Array<[number, number]> | null {
  const total = corridor.cums[corridor.cums.length - 1]
  // Check both ends: TJ:1 and TJ:3H close at the end, TJ:12 at the start.
  const viaTail = closesOnOwnBody(corridor, 'end')
  const viaHead = closesOnOwnBody(corridor, 'start')
  const options: Array<{ exit: number, rejoin: number }> = []
  if (viaTail) options.push({ exit: total, rejoin: viaTail.s })
  if (viaHead) options.push({ exit: 0, rejoin: viaHead.s })
  if (options.length === 0) return null

  let bestPath: Array<[number, number]> | null = null
  let bestLength = Math.abs(sa - sb)
  for (const { exit, rejoin } of options) {
    // Only when it is shorter.
    const viaLength = Math.abs(exit - sa) + Math.abs(sb - rejoin)
    if (viaLength >= bestLength) continue
    const out = extractSubPolyline(corridor, sa, exit)
    const rest = extractSubPolyline(corridor, rejoin, sb)
    if (out.length < 2 || rest.length < 2) continue
    // Drop the repeated point at the seam, or it reads as a corner.
    const last = out[out.length - 1]
    const first = rest[0]
    const joined = Math.hypot(first[0] - last[0], first[1] - last[1]) < MIN_SUBPATH_LENGTH
      ? [...out, ...rest.slice(1)]
      : [...out, ...rest]
    bestLength = viaLength
    bestPath = joined
  }
  return bestPath
}

/**
 * Where an end meets the corridor's own body, or null. Allow a wider gap along an axis, where a
 * station disc breaks the line.
 */
function closesOnOwnBody(
  corridor: PreparedCorridor,
  which: 'start' | 'end'
): { s: number } | null {
  const { pts, cums } = corridor
  const total = cums[cums.length - 1]
  const tail = which === 'end' ? pts[pts.length - 1] : pts[0]
  let best: { s: number, dist: number, dx: number, dy: number } | null = null
  for (let i = 0; i < pts.length - 1; i++) {
    // Skip the part next to the end, which always touches. Measure from the segment's far side.
    if (which === 'end' && total - cums[i + 1] < CLOSING_MIN_SEPARATION_WORLD) break
    if (which === 'start' && cums[i] < CLOSING_MIN_SEPARATION_WORLD) continue
    const ax = pts[i][0]
    const ay = pts[i][1]
    const dx = pts[i + 1][0] - ax
    const dy = pts[i + 1][1] - ay
    const lenSq = dx * dx + dy * dy
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((tail[0] - ax) * dx + (tail[1] - ay) * dy) / lenSq)) : 0
    const fx = ax + t * dx
    const fy = ay + t * dy
    const dist = Math.hypot(tail[0] - fx, tail[1] - fy)
    if (!best || dist < best.dist) {
      best = { s: cums[i] + t * Math.sqrt(lenSq), dist, dx: Math.abs(tail[0] - fx), dy: Math.abs(tail[1] - fy) }
    }
  }
  if (!best) return null
  if (best.dist <= CLOSING_JOIN_WORLD) return { s: best.s }
  // A wider break, but only straight on.
  if (best.dist > CLOSING_COLLINEAR_WORLD) return null
  if (best.dx > CLOSING_AXIS_TOLERANCE_WORLD && best.dy > CLOSING_AXIS_TOLERANCE_WORLD) return null
  return { s: best.s }
}

/** How close an end must be to close. TJ:1's is 0.2. */
const CLOSING_JOIN_WORLD = 6

/** The same along an axis. TJ:3H's is 33.7. See JOIN_COLLINEAR_EPSILON_WORLD. */
const CLOSING_COLLINEAR_WORLD = 90

/** How far off the axis still counts as straight. */
const CLOSING_AXIS_TOLERANCE_WORLD = 3

/** Skip this much from the end. Longer than a corner, shorter than any ring. */
const CLOSING_MIN_SEPARATION_WORLD = 200

/** Every pair of feet in range, closest first. */
function alternativeFeet(
  corridor: PreparedCorridor,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  maxDist: number
): Array<[number, number]> {
  const feetA = footCandidates(corridor, ax, ay, maxDist)
  const feetB = footCandidates(corridor, bx, by, maxDist)
  const pairs: Array<{ sa: number, sb: number, cost: number }> = []
  for (const a of feetA) {
    for (const b of feetB) {
      pairs.push({ sa: a.s, sb: b.s, cost: a.dist + b.dist })
    }
  }
  pairs.sort((p, q) => p.cost - q.cost)
  return pairs.map(pair => [pair.sa, pair.sb])
}

/** The nearest point of each pass. */
function footCandidates(
  corridor: PreparedCorridor,
  x: number,
  y: number,
  maxDist: number
): Array<{ s: number, dist: number }> {
  const { pts, cums } = corridor
  const out: Array<{ s: number, dist: number }> = []
  let best: { s: number, dist: number } | null = null
  let rising = false
  for (let i = 0; i < pts.length - 1; i++) {
    const axSeg = pts[i][0]
    const aySeg = pts[i][1]
    const dx = pts[i + 1][0] - axSeg
    const dy = pts[i + 1][1] - aySeg
    const lenSq = dx * dx + dy * dy
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((x - axSeg) * dx + (y - aySeg) * dy) / lenSq)) : 0
    const dist = Math.hypot(x - (axSeg + t * dx), y - (aySeg + t * dy))
    const s = cums[i] + t * Math.sqrt(lenSq)
    if (best === null || dist < best.dist) {
      best = { s, dist }
      rising = false
    } else if (dist > best.dist) {
      // Moving away again, so that was this pass's nearest.
      if (!rising && best.dist <= maxDist) out.push(best)
      rising = true
      best = { s, dist }
    }
  }
  if (best !== null && !rising && best.dist <= maxDist) out.push(best)
  out.sort((p, q) => p.dist - q.dist)
  return out.slice(0, MAX_FEET_PER_STOP)
}

/** Passes to consider per stop. */
const MAX_FEET_PER_STOP = 4

/** How much further another pass may be. Half a stroke, or it cuts corners. */
const ALTERNATIVE_FOOT_SLACK_WORLD = 12.5
