import { hexToRgb01 } from 'utils/colors'
import type { Point, RouteOverlay, RouteSegment } from './map-renderer'
import { colourMatches } from './map-corridor-colour'
import { sliceLinePath, type PreparedLinePaths } from './map-line-path'
import { CORRIDOR_MATCH_MAX_DIST_WORLD, matchCorridorPath, modeMatches, pickLegCorridor, pointAtArcLength, polylineLength, prepareCorridor, prepareCorridors, projectOntoPolyline, type Corridor } from './map-corridors'
import {
  dotPolyline,
  octilinearPath,
  pointStationId,
  roundCorners,
  ROUTE_LINE_HALF_WIDTH_BRT_WORLD,
  ROUTE_LINE_HALF_WIDTH_WORLD,
  ROUTE_CASING_EXTRA_WORLD,
  ROUTE_PIN_RADIUS_WORLD,
  ROUTE_STOP_RADIUS_BRT_WORLD,
  ROUTE_STOP_RADIUS_WORLD,
  ROUTE_TRANSFER_DOT_RADIUS_WORLD,
  ROUTE_TRANSFER_DOT_SPACING_WORLD,
  WALK_CORNER_RADIUS_WORLD
} from './map-renderer'

/** Grey for walks; they belong to no line. */
const TRANSFER_COLOR: [number, number, number] = [0.42, 0.45, 0.5]

/** Same as TRANSFER_COLOR, in hex. */
const FALLBACK_LINE_COLOR = '#6B7380'

/**
 * A path this straight uses the stops' own line. The ratio only allows float noise. The offset
 * covers a band of parallel strokes (22) but not an interchange bar (40).
 */
const STRAIGHT_SUBPATH_MAX_RATIO = 1.001
const STRAIGHT_SUBPATH_MAX_OFFSET_WORLD = 25

/** Dots this near a station always touch a line, so ignore them. */
const WALK_CLEAR_OF_STATION_WORLD = 50

/**
 * A straight walk closer than this to a ride bulges around it. Manggarai is 16 to 20 (bend),
 * Sudirman 38 (straight).
 */
const WALK_CROWDING_WORLD = 28

/** How far a connector's end may be from the station it belongs to. */
const CONNECTOR_STATION_REACH_WORLD = 45

function distanceToSegment(x: number, y: number, s: { ax: number, ay: number, bx: number, by: number }): number {
  const dx = s.bx - s.ax
  const dy = s.by - s.ay
  const lengthSquared = dx * dx + dy * dy
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / lengthSquared))
  return Math.hypot(x - (s.ax + t * dx), y - (s.ay + t * dy))
}

export interface RouteOverlayModel {
  overlay: RouteOverlay
  /** Everything drawn, pins included, for the camera. */
  bbox: { minX: number, minY: number, maxX: number, maxY: number }
}

// Turn a fare's legs and pair into shapes to draw. Stops missing from the map are normal, so skip
// them. Without a fare, still draw the pins.
/** pickLegCorridor among the strokes this leg may use. Maps indices back to the full list. */
function electLegCorridor(
  vertices: ReadonlyArray<{ x: number, y: number }>,
  prepared: readonly ReturnType<typeof prepareCorridors>[number][],
  eligible: ((index: number) => boolean) | undefined
): number | undefined {
  if (!eligible) return pickLegCorridor(vertices, prepared)
  const indices: number[] = []
  for (let i = 0; i < prepared.length; i++) if (eligible(i)) indices.push(i)
  if (indices.length === 0) return pickLegCorridor(vertices, prepared)
  const picked = pickLegCorridor(vertices, indices.map(i => prepared[i]))
  return picked !== undefined ? indices[picked] : pickLegCorridor(vertices, prepared)
}

/** The lines ridden and the walks between. */
export type DrawnLeg =
  | { type: 'RIDE', line: string, operator: string, from: { id: string }, to: { id: string }, stops: readonly { id: string }[] }
  | { type: 'TRANSFER', from: { id: string }, to: { id: string } }

export function buildRouteOverlayModel(
  // The chosen journey. See drawnLegsOf in fare-sheet/steps.ts.
  fare: { legs: readonly DrawnLeg[] } | null,
  routePair: { fromId: string | null, toId: string | null },
  points: Point[],
  // Passed in, so this stays pure.
  resolveLine: (key: string | undefined) => { colorCode: string } | undefined,
  // Optional; a pair falls back to a chord without it.
  corridors?: readonly Corridor[] | null,
  // The traced lines, always tried first; `corridors` is for their gaps. Optional too.
  linePaths?: PreparedLinePaths | null,
  // The bars drawn between stations. A walk follows one when it joins the same two, else see
  // octilinearPath. Optional too.
  connectors?: ReadonlyArray<ReadonlyArray<readonly [number, number]>> | null
): RouteOverlayModel | null {
  /** Grey while /operators loads, never black. */
  const lineColor = (key: string | undefined) => resolveLine(key)?.colorCode ?? FALLBACK_LINE_COLOR
  const byStation = new Map<string, Point>()
  // Every shape of a station, since a connector can end at any.
  const shapesByStation = new Map<string, Point[]>()
  for (const p of points) {
    const stationId = pointStationId(p)
    const shapes = shapesByStation.get(stationId)
    if (shapes) shapes.push(p)
    else shapesByStation.set(stationId, [p])
    // An exact id beats an alias, then the first alias. The same rule everywhere.
    if (p.id === stationId || !byStation.has(stationId)) byStation.set(stationId, p)
  }

  const missing: string[] = []
  const centroid = (stationId: string | null | undefined): { x: number, y: number } | null => {
    if (!stationId) return null
    const p = byStation.get(stationId)
    if (!p) {
      missing.push(stationId)
      return null
    }
    return { x: (p.ax + p.bx) / 2, y: (p.ay + p.by) / 2 }
  }

  // Once per build, not per pair.
  const prepared = corridors && corridors.length > 0 ? prepareCorridors(corridors) : null

  const segments: RouteSegment[] = []
  const stops: RouteOverlay['pins'] = []
  // Station to where the route really passes it. Differs at interchange bars.
  const snapped = new Map<string, { x: number, y: number }>()
  /** Drawn after the rides, since they decide which way a walk bulges. */
  type Walk = { a: { x: number, y: number }, b: { x: number, y: number }, fromId: string | null, toId: string | null }
  const walks: Walk[] = []
  const pushWalk = (a: Walk['a'], b: Walk['b'], fromId: string | null, toId: string | null) => {
    walks.push({ a, b, fromId, toId })
  }

  // Where the last leg ended, to bridge legs without a TRANSFER.
  let cursor: { x: number, y: number } | null = null
  // The cursor's station.
  let cursorId: string | null = null
  // A TRANSFER's end, held until we know if a ride follows.
  let heldWalkTo: { x: number, y: number } | null = null
  let heldWalkToId: string | null = null
  for (const leg of fare?.legs ?? []) {
    if (leg.type === 'RIDE') {
      /** Keep the id, for looking up the traced path. */
      const vertices = leg.stops
        .map((stop) => {
          const c = centroid(stop.id)
          return c ? { x: c.x, y: c.y, id: stop.id } : null
        })
        .filter((v): v is { x: number, y: number, id: string } => v !== null)
      if (vertices.length === 0) continue
      const color = hexToRgb01(lineColor(leg.line))
      // BRT is drawn thinner.
      const isBrt = leg.operator === 'TJ'
      const halfWidth = isBrt ? ROUTE_LINE_HALF_WIDTH_BRT_WORLD : ROUTE_LINE_HALF_WIDTH_WORLD
      const stopRadius = isBrt ? ROUTE_STOP_RADIUS_BRT_WORLD : ROUTE_STOP_RADIUS_WORLD
      /**
       * Where the route meets each station, from the matched path. A bar's centre is on none of its
       * lines.
       */
      const marks = vertices.map(v => ({ x: v.x, y: v.y }))
      // One corridor for the whole leg, or the route differs by direction.
      // Filter by mode, then colour, before choosing, or a neighbour's stroke wins. Colour alone is
      // not enough; MRT's red is close to Koridor 1's.
      const legColourHex = lineColor(leg.line)
      /** From the prepared list; its indices differ from the raw one. */
      const modeOk = prepared
        ? (index: number) => {
            const corridor = prepared[index]
            return corridor ? modeMatches(corridor, isBrt) : false
          }
        : undefined
      const eligible = prepared
        ? (index: number) => modeOk!(index) && colourMatches(prepared[index]?.c ?? null, legColourHex)
        : undefined
      const anyEligible = prepared
        ? prepared.some((_, index) => eligible!(index))
        : false
      // Drop the colour test when nothing passes, never the mode test.
      const legEligible = anyEligible ? eligible : modeOk
      const preferIndex = prepared ? electLegCorridor(vertices, prepared, legEligible) : undefined
      // Where the last pair ended. Bridge every gap, or the line breaks where strokes change.
      let prevEnd: { x: number, y: number } | null = null
      const bridgeTo = (x: number, y: number) => {
        if (prevEnd && (prevEnd.x !== x || prevEnd.y !== y)) {
          segments.push({ ax: prevEnd.x, ay: prevEnd.y, bx: x, by: y, r: halfWidth, color, kind: 'ride' })
        }
      }
      // Plan every pair, then draw. A straight path close to the stops adds nothing, so use the
      // stops' own line (`path: null`). A larger offset is real, so keep it.
      const plans: Array<{
        a: { x: number, y: number }
        b: { x: number, y: number }
        i: number
        path: Array<[number, number]> | null
        /** Where the corridor passes both stops, even when `path` is dropped. Null without a match. */
        feet: [[number, number], [number, number]] | null
      }> = []
      for (let i = 1; i < vertices.length; i++) {
        const a = vertices[i - 1]
        const b = vertices[i]
        if (a.x === b.x && a.y === b.y) continue
        // The traced line first; it needs no matching. Per pair, since a trace can have gaps.
        const traced = sliceLinePath(linePaths, leg.line, a.id, b.id)
        if (traced) {
          plans.push({
            a,
            b,
            i,
            path: traced,
            feet: [
              [traced[0][0], traced[0][1]],
              [traced[traced.length - 1][0], traced[traced.length - 1][1]]
            ]
          })
          continue
        }
        // Then a corridor, then a chord.
        const match = prepared
          ? matchCorridorPath(a.x, a.y, b.x, b.y, prepared, { preferIndex, eligible: legEligible })
          : null
        const path = match?.path
        let corridorAddsShape = false
        if (match && path) {
          const first = path[0]
          const last = path[path.length - 1]
          const offA = Math.hypot(a.x - first[0], a.y - first[1])
          const offB = Math.hypot(b.x - last[0], b.y - last[1])
          const endToEnd = Math.hypot(last[0] - first[0], last[1] - first[1])
          const straight = endToEnd > 0 && polylineLength(path) <= endToEnd * STRAIGHT_SUBPATH_MAX_RATIO
          corridorAddsShape = !straight
            || offA > STRAIGHT_SUBPATH_MAX_OFFSET_WORLD
            || offB > STRAIGHT_SUBPATH_MAX_OFFSET_WORLD
        }
        // Draw a chord between these, not the stations' centres, or it zigzags beside the stroke.
        const feet: [[number, number], [number, number]] | null = match && path
          ? [[path[0][0], path[0][1]], [path[path.length - 1][0], path[path.length - 1][1]]]
          : null
        plans.push({ a, b, i, path: match && path && corridorAddsShape ? path : null, feet })
      }

      // When a whole leg is straight, draw it as one line on the corridor's stroke, extended past
      // its ends. Any curved pair or far stop prevents it.
      let flattened = false
      if (prepared && plans.length > 0 && plans.every(plan => plan.path === null)) {
        // A point and a direction, without clamping.
        let axis: { x: number, y: number, ux: number, uy: number } | null = null
        if (preferIndex !== undefined) {
          const corridor = prepared[preferIndex]
          const feet: Array<[number, number]> = []
          for (const v of vertices) {
            const projection = projectOntoPolyline(v.x, v.y, corridor)
            if (projection.dist <= CORRIDOR_MATCH_MAX_DIST_WORLD) {
              feet.push(pointAtArcLength(corridor, projection.s))
            }
          }
          if (feet.length >= 2) {
            const [fx, fy] = feet[0]
            const [lx, ly] = feet[feet.length - 1]
            const len = Math.hypot(lx - fx, ly - fy)
            if (len > 0) {
              const candidate = { x: fx, y: fy, ux: (lx - fx) / len, uy: (ly - fy) / len }
              /** A bent corridor can't be a ruler. */
              const colinear = feet.every(([x, y]) => {
                const cross = (x - candidate.x) * candidate.uy - (y - candidate.y) * candidate.ux
                return Math.abs(cross) <= 0.75
              })
              if (colinear) axis = candidate
            }
          }
        }
        if (!axis) {
          const v0 = vertices[0]
          const vN = vertices[vertices.length - 1]
          const len = Math.hypot(vN.x - v0.x, vN.y - v0.y)
          if (len > 0) axis = { x: v0.x, y: v0.y, ux: (vN.x - v0.x) / len, uy: (vN.y - v0.y) / len }
        }
        if (axis) {
          const project = (p: { x: number, y: number }) => {
            const t = (p.x - axis.x) * axis.ux + (p.y - axis.y) * axis.uy
            return { x: axis.x + t * axis.ux, y: axis.y + t * axis.uy }
          }
          const withinBand = vertices.every((v) => {
            const foot = project(v)
            return Math.hypot(v.x - foot.x, v.y - foot.y) <= STRAIGHT_SUBPATH_MAX_OFFSET_WORLD
          })
          if (withinBand) {
            const start = project(vertices[0])
            const end = project(vertices[vertices.length - 1])
            segments.push({ ax: start.x, ay: start.y, bx: end.x, by: end.y, r: halfWidth, color, kind: 'ride' })
            vertices.forEach((v, i) => {
              marks[i] = project(v)
            })
            flattened = true
          }
        }
      }

      if (!flattened) {
        for (const plan of plans) {
          const { a, b, i, path } = plan
          if (path) {
            bridgeTo(path[0][0], path[0][1])
            // The later pair wins a shared station.
            marks[i - 1] = { x: path[0][0], y: path[0][1] }
            marks[i] = { x: path[path.length - 1][0], y: path[path.length - 1][1] }
            for (let k = 1; k < path.length; k++) {
              segments.push({
                ax: path[k - 1][0],
                ay: path[k - 1][1],
                bx: path[k][0],
                by: path[k][1],
                r: halfWidth,
                color,
                kind: 'ride'
              })
            }
            prevEnd = { x: path[path.length - 1][0], y: path[path.length - 1][1] }
            continue
          }
          // On the corridor, or the centres when nothing matched.
          const from = plan.feet ? { x: plan.feet[0][0], y: plan.feet[0][1] } : a
          const to = plan.feet ? { x: plan.feet[1][0], y: plan.feet[1][1] } : b
          bridgeTo(from.x, from.y)
          segments.push({
            ax: from.x,
            ay: from.y,
            bx: to.x,
            by: to.y,
            r: halfWidth,
            color,
            kind: 'ride'
          })
          // Move the marker onto the stroke.
          marks[i - 1] = from
          marks[i] = to
          prevEnd = { x: to.x, y: to.y }
        }
      }
      // Bridge now that the first mark is known, or the walk stops short.
      if (cursor && (cursor.x !== marks[0].x || cursor.y !== marks[0].y)) {
        pushWalk(cursor, marks[0], cursorId, vertices[0].id)
      }
      heldWalkTo = null
      // A dot per stop in the line's colour. The ends get pins instead.
      for (const mark of marks) {
        stops.push({ x: mark.x, y: mark.y, kind: 'stop', color, r: stopRadius })
      }
      // By the centre, so the pins can find it. See snapped.
      vertices.forEach((v, i) => {
        const key = `${v.x}|${v.y}`
        if (!snapped.has(key)) snapped.set(key, marks[i])
      })
      cursor = marks[marks.length - 1]
      cursorId = vertices[vertices.length - 1].id
    } else {
      // Hold a TRANSFER; the next ride's marker is the real target. Use the centre only without one.
      if (heldWalkTo && cursor) {
        pushWalk(cursor, heldWalkTo, cursorId, heldWalkToId)
        cursor = heldWalkTo
        cursorId = heldWalkToId
      }
      const to = centroid(leg.to.id)
      heldWalkTo = cursor && to && (cursor.x !== to.x || cursor.y !== to.y) ? to : null
      heldWalkToId = leg.to.id
    }
  }
  if (heldWalkTo && cursor) pushWalk(cursor, heldWalkTo, cursorId, heldWalkToId)

  /**
   * A walk is dots along an octilinear path. Straight, unless it crowds a ride; then it bulges to
   * the side with fewer hits. Draw it after the rides, so it stays on top.
   */
  const rides = segments.filter(segment => segment.kind === 'ride')
  const walkDots = (path: Array<[number, number]>) => dotPolyline(
    roundCorners(path, WALK_CORNER_RADIUS_WORLD),
    ROUTE_TRANSFER_DOT_SPACING_WORLD
  )
  /** Each dot's distance to the nearest ride, except at the stations. */
  const clearances = (dots: Array<{ x: number, y: number }>, a: { x: number, y: number }, b: { x: number, y: number }) => {
    const gaps: number[] = []
    for (const dot of dots) {
      if (Math.hypot(dot.x - a.x, dot.y - a.y) < WALK_CLEAR_OF_STATION_WORLD) continue
      if (Math.hypot(dot.x - b.x, dot.y - b.y) < WALK_CLEAR_OF_STATION_WORLD) continue
      let gap = Infinity
      for (const ride of rides) gap = Math.min(gap, distanceToSegment(dot.x, dot.y, ride) - ride.r)
      gaps.push(gap)
    }
    return gaps
  }
  const collisions = (dots: Array<{ x: number, y: number }>, a: { x: number, y: number }, b: { x: number, y: number }) =>
    clearances(dots, a, b).filter(gap => gap < ROUTE_TRANSFER_DOT_RADIUS_WORLD + ROUTE_CASING_EXTRA_WORLD).length
  /**
   * The connector between two stations, or null. Match every shape of a station, since it ends on
   * the bar.
   */
  const stationReach = (stationId: string, [x, y]: readonly [number, number]) => {
    let best = Infinity
    for (const shape of shapesByStation.get(stationId) ?? []) {
      best = Math.min(best, distanceToSegment(x, y, shape))
    }
    return best
  }
  const connectorBetween = (fromId: string | null, toId: string | null): Array<[number, number]> | null => {
    if (!fromId || !toId || fromId === toId || !connectors) return null
    let best: { score: number, path: Array<[number, number]> } | null = null
    for (const connector of connectors) {
      if (connector.length < 2) continue
      const first = connector[0]
      const last = connector[connector.length - 1]
      const forward = stationReach(fromId, first) + stationReach(toId, last)
      const backward = stationReach(fromId, last) + stationReach(toId, first)
      const reversed = backward < forward
      const [nearFrom, nearTo] = reversed ? [last, first] : [first, last]
      if (stationReach(fromId, nearFrom) > CONNECTOR_STATION_REACH_WORLD) continue
      if (stationReach(toId, nearTo) > CONNECTOR_STATION_REACH_WORLD) continue
      const score = Math.min(forward, backward)
      if (!best || score < best.score) {
        const path = connector.map(([x, y]) => [x, y] as [number, number])
        best = { score, path: reversed ? path.reverse() : path }
      }
    }
    return best?.path ?? null
  }
  for (const { a, b, fromId, toId } of walks) {
    const connector = connectorBetween(fromId, toId)
    if (connector) {
      // Only the part between the walk's ends, or it doubles back.
      const line = prepareCorridor({ w: 0, c: '', pts: connector })
      const from = projectOntoPolyline(a.x, a.y, line).s
      const to = projectOntoPolyline(b.x, b.y, line).s
      const slice: Array<[number, number]> = from < to
        ? [
            pointAtArcLength(line, from),
            ...connector.filter((_, i) => line.cums[i] > from && line.cums[i] < to),
            pointAtArcLength(line, to)
          ]
        : connector
      const path: Array<[number, number]> = [[a.x, a.y], ...slice, [b.x, b.y]]
        .filter((p, i, all) => i === 0 || Math.hypot(p[0] - all[i - 1][0], p[1] - all[i - 1][1]) >= 1) as Array<[number, number]>
      for (const { x, y } of walkDots(path)) {
        segments.push({ ax: x, ay: y, bx: x, by: y, r: ROUTE_TRANSFER_DOT_RADIUS_WORLD, color: TRANSFER_COLOR, kind: 'transfer' })
      }
      continue
    }
    let dots = walkDots(octilinearPath(a.x, a.y, b.x, b.y))
    const left = octilinearPath(a.x, a.y, b.x, b.y, -1)
    const right = octilinearPath(a.x, a.y, b.x, b.y, 1)
    const canBulge = left.length > 2 && JSON.stringify(left) !== JSON.stringify(right)
    if (canBulge && Math.min(...clearances(dots, a, b)) < WALK_CROWDING_WORLD) {
      const leftDots = walkDots(left)
      const rightDots = walkDots(right)
      const leftHits = collisions(leftDots, a, b)
      const rightHits = collisions(rightDots, a, b)
      // On a tie, bulge toward the offset.
      const lateral = Math.abs(b.x - a.x) < Math.abs(b.y - a.y) ? b.x - a.x : b.y - a.y
      dots = leftHits < rightHits || (leftHits === rightHits && lateral < 0) ? leftDots : rightDots
    }
    for (const { x, y } of dots) {
      segments.push({ ax: x, ay: y, bx: x, by: y, r: ROUTE_TRANSFER_DOT_RADIUS_WORLD, color: TRANSFER_COLOR, kind: 'transfer' })
    }
  }

  /** The ends take their leg's colour, or ink while loading. */
  const colorAt = (x: number, y: number, which: 'first' | 'last') => {
    const matches = stops.filter(stop => stop.x === x && stop.y === y)
    return (which === 'first' ? matches[0] : matches[matches.length - 1])?.color
  }
  /** Pins go on the line too, not on a bar's centre. */
  const snap = (p: { x: number, y: number }) => snapped.get(`${p.x}|${p.y}`) ?? p

  // Pin where the journey really starts and ends, which can be another stop of the place. Use the
  // pair while loading.
  const legs = fare?.legs ?? []
  const pins: RouteOverlay['pins'] = []
  const originCentroid = centroid(legs[0]?.from?.id ?? null) ?? centroid(routePair.fromId)
  // For a station passed twice, board on the first leg and alight on the last.
  if (originCentroid) {
    const origin = snap(originCentroid)
    pins.push({ x: origin.x, y: origin.y, kind: 'origin', color: colorAt(origin.x, origin.y, 'first') })
  }
  const destinationCentroid = centroid(legs[legs.length - 1]?.to?.id ?? null) ?? centroid(routePair.toId)
  if (destinationCentroid) {
    const destination = snap(destinationCentroid)
    pins.push({
      x: destination.x,
      y: destination.y,
      kind: 'destination',
      color: colorAt(destination.x, destination.y, 'last')
    })
  }

  /** Skip dots under a pin, and doubles at interchanges. The line you arrive on wins. */
  const placed = new Set(pins.map(pin => `${pin.x}|${pin.y}`))
  for (const stop of stops) {
    const key = `${stop.x}|${stop.y}`
    if (placed.has(key)) continue
    placed.add(key)
    pins.push(stop)
  }

  if (missing.length > 0) {
    console.warn('route overlay: no map point for', missing.join(', '))
  }
  if (segments.length === 0 && pins.length === 0) return null

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const extend = (x: number, y: number, margin: number) => {
    minX = Math.min(minX, x - margin)
    minY = Math.min(minY, y - margin)
    maxX = Math.max(maxX, x + margin)
    maxY = Math.max(maxY, y + margin)
  }
  for (const s of segments) {
    extend(s.ax, s.ay, s.r)
    extend(s.bx, s.by, s.r)
  }
  // Pad each by its own size.
  for (const pin of pins) {
    extend(pin.x, pin.y, pin.kind === 'stop' ? (pin.r ?? ROUTE_STOP_RADIUS_WORLD) : ROUTE_PIN_RADIUS_WORLD)
  }

  return { overlay: { segments, pins }, bbox: { minX, minY, maxX, maxY } }
}
