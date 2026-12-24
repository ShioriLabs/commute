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

// Neutral connector color for transfers — no line owns a walk.
const TRANSFER_COLOR: [number, number, number] = [0.42, 0.45, 0.5]

// Same grey as TRANSFER_COLOR, in the hex form the line lookup returns.
const FALLBACK_LINE_COLOR = '#6B7380'

/*
 * When a matched corridor sub-path counts as "straight, so use the stops' own
 * line instead" — see the note at the match site.
 *
 * The ratio tolerates only collinear-vertex float noise: a genuine dogleg is
 * ≥1.002 even when gentle. The offset is the interlined-band scale, and it has
 * to cover the band's FULL stroke separation (~22 units), not half of it: tap
 * targets inside a band are authored inconsistently — some straddle midway,
 * some sit ON one stroke (Damai and Jelambar do) — so a stop can legitimately
 * be a whole stroke-gap from the stroke that continues past it. Still well
 * under the ~40 of an interchange bar or the ~43 of a junction gap, which must
 * stay corridor-drawn.
 */
const STRAIGHT_SUBPATH_MAX_RATIO = 1.001
const STRAIGHT_SUBPATH_MAX_OFFSET_WORLD = 25

/*
 * How close to either end of a walk a dot may touch a ride without counting as
 * a collision. The walk leaves and joins its rides at the stations, so those
 * dots always overlap a line: a stop marker's outer disc plus one dot spacing.
 */
const WALK_CLEAR_OF_STATION_WORLD = 50

/*
 * How close a straight walk may run to a ridden line's edge before it bulges
 * out around it instead, world units. Measured between the two cases that set
 * it: Manggarai's straight walk would pass 16 to 20 units from the LRT line
 * (bend), Sudirman's to the Dukuh Atas halte stays 38 clear (straight).
 */
const WALK_CROWDING_WORLD = 28

/*
 * How far a connector's end may be from a station's tap target and still count
 * as ending there, world units. Connectors end on a marker's rim or an
 * interchange bar, within ~40 of the shape; 45 matched 23 of the 60 drawn
 * transfer pairs on the 2026-08c edition, each to the connector the artwork
 * draws between them.
 */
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
  // World-space extent of everything drawn, pin radius included — the camera
  // fit-bounds target.
  bbox: { minX: number, minY: number, maxX: number, maxY: number }
}

// Resolve fare legs + the selected pair against the map's points into drawable
// overlay geometry. Stop ids missing from points are a NORMAL case, not an
// error: points.json covers only stations drawn on the FDTJ schematic, and TJ
// topology-only stops aren't. Those vertices are skipped and the polyline
// chords across the gap. `fare` may be null (loading, error, single endpoint):
// the pins still resolve straight from the pair, so the map answers a deep
// link immediately.
/*
 * pickLegCorridor restricted to the strokes this leg could be drawn in.
 *
 * Indices are remapped rather than passing a predicate, because pickLegCorridor
 * reports a position in the array it was handed and the caller needs an index
 * into the real corridor list.
 */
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

/** What the map needs of a journey: the lines ridden and the walks between stations. */
export type DrawnLeg =
  | { type: 'RIDE', line: string, operator: string, from: { id: string }, to: { id: string }, stops: readonly { id: string }[] }
  | { type: 'TRANSFER', from: { id: string }, to: { id: string } }

export function buildRouteOverlayModel(
  // The journey the rider selected; see drawnLegsOf (fare-sheet/steps.ts).
  fare: { legs: readonly DrawnLeg[] } | null,
  routePair: { fromId: string | null, toId: string | null },
  points: Point[],
  // Line colours live on /operators, not on the leg — a ride leg only names its
  // line key. Passed in rather than looked up here so this stays a pure
  // function the tests can drive without SWR.
  resolveLine: (key: string | undefined) => { colorCode: string } | undefined,
  // The schematic's drawn corridors, so a ride leg traces the line instead of
  // chording between stations. Optional throughout: the file is fetched
  // separately and may not have landed yet, and every pair falls back to a
  // chord without it.
  corridors?: readonly Corridor[] | null,
  /*
   * The lines traced at build time, which is where a ride's geometry comes from
   * whenever it can.
   *
   * This and `corridors` answer the same question from opposite ends. A corridor
   * is raw artwork with no identity, so matching one means electing it by
   * colour, mode and proximity — an inference. A traced line already knows it is
   * TJ:9A, so its geometry is a lookup. The lookup wins wherever it answers, and
   * the matcher stays underneath for the rest: the traces have gaps, and 14 of
   * the 790 adjacent pairs on the shipped network still need it.
   *
   * Optional like the corridors, and for the same reason — the manifest is
   * fetched separately, so every pair has to draw without it.
   */
  linePaths?: PreparedLinePaths | null,
  /*
   * The artwork's interchange connectors (map-corridors.json `connectors`): the
   * near-black bars drawn between stations a rider walks between. A walk whose
   * two stations sit at a connector's two ends follows it exactly; every other
   * walk is drawn by rule (see octilinearPath). Optional like the corridors.
   */
  connectors?: ReadonlyArray<ReadonlyArray<readonly [number, number]>> | null
): RouteOverlayModel | null {
  // Falls back to the transfer grey rather than black: /operators may still be
  // in flight when a deep link paints its first overlay, and a neutral line
  // reads as "colour pending" instead of as a deliberate black line.
  const lineColor = (key: string | undefined) => resolveLine(key)?.colorCode ?? FALLBACK_LINE_COLOR
  const byStation = new Map<string, Point>()
  // Every shape a station is drawn as, aliases included: a connector can end at
  // any of them.
  const shapesByStation = new Map<string, Point[]>()
  for (const p of points) {
    const stationId = pointStationId(p)
    const shapes = shapesByStation.get(stationId)
    if (shapes) shapes.push(p)
    else shapesByStation.set(stationId, [p])
    // First alias wins, but an exact id always beats an alias: stations drawn
    // in more than one place (Point.station) must pin their primary shape.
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

  // Prepared once per build, not per pair: every pair re-scans every corridor,
  // and the arc-length tables would otherwise be rebuilt for each one.
  const prepared = corridors && corridors.length > 0 ? prepareCorridors(corridors) : null

  const segments: RouteSegment[] = []
  const stops: RouteOverlay['pins'] = []
  // Station centroid -> where the drawn route actually passes it. Only differs
  // for stations whose tap target spans several corridors (interchange bars).
  const snapped = new Map<string, { x: number, y: number }>()
  /*
   * Walks are queued and drawn after every ride leg, because the side a
   * near-aligned walk bulges to depends on where the rides go. Each carries its
   * two stations, which is what a connector is matched on.
   */
  type Walk = { a: { x: number, y: number }, b: { x: number, y: number }, fromId: string | null, toId: string | null }
  const walks: Walk[] = []
  const pushWalk = (a: Walk['a'], b: Walk['b'], fromId: string | null, toId: string | null) => {
    walks.push({ a, b, fromId, toId })
  }

  // Where the previous leg's drawn geometry ended: legs that abut without a
  // TRANSFER between them (or around an unresolvable transfer endpoint) still
  // get a dotted bridge instead of a bare gap.
  let cursor: { x: number, y: number } | null = null
  // The station the cursor is at.
  let cursorId: string | null = null
  // A TRANSFER's far end, waiting to see whether a ride follows it.
  let heldWalkTo: { x: number, y: number } | null = null
  let heldWalkToId: string | null = null
  for (const leg of fare?.legs ?? []) {
    if (leg.type === 'RIDE') {
      // The station id rides along with its centroid: the traced-path lookup is
      // by id, and filtering to the points that resolved would otherwise lose
      // which stop each vertex came from.
      const vertices = leg.stops
        .map((stop) => {
          const c = centroid(stop.id)
          return c ? { x: c.x, y: c.y, id: stop.id } : null
        })
        .filter((v): v is { x: number, y: number, id: string } => v !== null)
      if (vertices.length === 0) continue
      const color = hexToRgb01(lineColor(leg.line))
      // Match the corridor this leg rides: the artwork draws BRT thinner than
      // rail, and a rail-width line over a BRT corridor buries it.
      const isBrt = leg.operator === 'TJ'
      const halfWidth = isBrt ? ROUTE_LINE_HALF_WIDTH_BRT_WORLD : ROUTE_LINE_HALF_WIDTH_WORLD
      const stopRadius = isBrt ? ROUTE_STOP_RADIUS_BRT_WORLD : ROUTE_STOP_RADIUS_WORLD
      /*
       * Where the drawn route actually meets each station, which is not always
       * the tap target's centroid.
       *
       * An interchange like Manggarai is authored as one bar spanning several
       * parallel corridors ~40 units apart, so its centroid sits BETWEEN the
       * lines — on none of them. A marker placed there floats off the line the
       * rider is on. The matched corridor sub-path already ends exactly where
       * the ridden line passes the station, so use that when there is one and
       * fall back to the centroid when the pair chorded.
       */
      const marks = vertices.map(v => ({ x: v.x, y: v.y }))
      /*
       * The corridor this leg belongs to, elected ONCE from all of its stops
       * and held fixed for every pair. A rolling preference (keep whatever the
       * previous pair used) was tried and reverted: it made the drawn route
       * depend on travel direction, because the leg committed to whichever of
       * two parallel strokes its first pair happened to reach — Roxy→Kalideres
       * rode the neighbouring 2A stroke that Kalideres→Roxy did not.
       */
      /*
       * Which corridors this leg is allowed to ride, by artwork colour.
       *
       * Distance alone cannot separate two strokes drawn on one alignment, and
       * where it guesses wrong the route is drawn along a DIFFERENT line's
       * colour: Koridor 3's yellow legs traced onto a blue stub 213 channels
       * away, because the stub happened to sit a world unit nearer. Filtering
       * before the election, rather than vetting the winner after it, is what
       * keeps the right stroke in the running when a neighbour is marginally
       * closer.
       *
       * A hex is shared by several lines here — 17 BRT colours cover 100 TJ
       * lines, grouped by koridor family — so this narrows a stroke to a family
       * and never to one line. That is enough to stop a leg riding another
       * koridor's stroke, which is the whole failure.
       *
       * Falls back to colour-blind when nothing survives, so a stretch drawn in
       * a colour we cannot account for still draws rather than vanishing.
       *
       * Colour cannot do the whole job, because the BRT and rail palettes
       * overlap: MRT's `#ca2a51` sits 64 channels from Koridor 1's `#DC0D11`,
       * inside the 72 tolerance, and the two are drawn on one alignment through
       * Dukuh Atas. A northbound MRT leg would elect the BRT stroke and follow
       * it far past Bundaran HI, since MRT's own stroke ends there while K1
       * carries on to Kota. So the mode gate below runs FIRST and, unlike
       * colour, is never relaxed — see the note on the fallback.
       */
      const legColourHex = lineColor(leg.line)
      // Read the colour off the PREPARED corridor, not the raw array: preparing
      // drops any corridor with fewer than two points, so the two are not index-
      // aligned and indexing the raw one would gate on a neighbour's colour.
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
      /*
       * The colour gate relaxes when nothing survives it; the mode gate does not.
       *
       * Dropping to fully colour-blind matching would put every BRT stroke back
       * in front of a rail leg, which is the failure this exists to stop — and
       * it is worse than drawing nothing, because a route confidently drawn down
       * another mode's line reads as correct. Falling back to mode-only keeps the
       * original intent (an unaccountable colour still draws) while holding the
       * one distinction the artwork makes reliably.
       */
      const legEligible = anyEligible ? eligible : modeOk
      const preferIndex = prepared ? electLegCorridor(vertices, prepared, legEligible) : undefined
      /*
       * Where the previous pair's drawn geometry ended. Consecutive pairs can
       * legitimately land on different strokes — the elected corridor ends and
       * the leg continues on its neighbour — and their sub-paths do not share
       * an endpoint: at Jelambar the elected stroke sits 22 units from the one
       * carrying the route on to Grogol, and without a connector the two bars
       * simply butt past each other at different heights. A short ride segment
       * bridges every such seam, chords included, so a leg is one continuous
       * line no matter how many strokes it crosses.
       */
      let prevEnd: { x: number, y: number } | null = null
      const bridgeTo = (x: number, y: number) => {
        if (prevEnd && (prevEnd.x !== x || prevEnd.y !== y)) {
          segments.push({ ax: prevEnd.x, ay: prevEnd.y, bx: x, by: y, r: halfWidth, color, kind: 'ride' })
        }
      }
      /*
       * Plan first, emit second — the leg-level straightening below needs to
       * know every pair's verdict before anything is drawn.
       *
       * A corridor sub-path earns its keep by CURVING — that is the whole
       * feature. When the sub-path is straight, it contributes no shape the
       * stops don't already have; all it adds is a parallel offset, because
       * on an interlined band the artwork draws several strokes side by side
       * and the tap targets sit between them on the straddling halte circles.
       * So a straight sub-path whose ends are within the band scale of the
       * stops defers to the stops' own line (`path: null` below). Beyond the
       * band scale the offset is a real fact worth keeping — an interchange
       * bar's centroid sits ~40 units off its corridor, and RSPAD reaches its
       * partner's stroke at 43 — so those stay corridor-drawn (and snapped).
       */
      const plans: Array<{
        a: { x: number, y: number }
        b: { x: number, y: number }
        i: number
        path: Array<[number, number]> | null
        // Where the elected corridor passes this pair's two stops, kept even
        // when `path` is discarded for being straight. Null when nothing matched.
        feet: [[number, number], [number, number]] | null
      }> = []
      for (let i = 1; i < vertices.length; i++) {
        const a = vertices[i - 1]
        const b = vertices[i]
        if (a.x === b.x && a.y === b.y) continue
        /*
         * The traced stroke first, and where it answers nothing else runs.
         *
         * This is the whole point of the change: the tracer already decided
         * which artwork this line rides, at build time, with the line's identity
         * in hand. Everything below — electing a corridor, gating it on colour
         * and mode, then judging whether the result adds shape — is the same
         * question asked without that identity, so a traced path does not need
         * any of it. It IS the drawn stroke, not a candidate for one.
         *
         * Per pair rather than per leg: a leg can cross a gap in its own trace
         * (TJ:4's trunk is drawn in two pieces), and the pairs either side are
         * still perfectly traced. The seam is bridged like any other below.
         */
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
        // Corridor first, chord as the fallback — a pair whose stops aren't both
        // near one drawn corridor (or whose only candidate detours the long way)
        // still gets a straight connector rather than nothing.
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
        /*
         * A pair downgraded to a chord still knows where its corridor runs, and
         * that is worth keeping.
         *
         * The chord is drawn between station CENTROIDS, and an interchange halte
         * is authored as a bar spanning several stacked strokes, so its centroid
         * sits between them rather than on any one. Koridor 3's interlined
         * stretch straddles its own stroke by 11 units that way, and chording
         * through those centroids is what makes the drawn line zig-zag against
         * an artwork stroke that is perfectly straight.
         *
         * `feet` is where the elected corridor actually passes each stop. The
         * chord is drawn between those instead, which puts the line on the
         * stroke without giving up the straightening that discarding the path
         * was for.
         */
        const feet: [[number, number], [number, number]] | null = match && path
          ? [[path[0][0], path[0][1]], [path[path.length - 1][0], path[path.length - 1][1]]]
          : null
        plans.push({ a, b, i, path: match && path && corridorAddsShape ? path : null, feet })
      }

      /*
       * Leg-level straightening: put a ruler on the leg.
       *
       * Chording pair by pair is not enough for a straight run, because the
       * tap targets themselves drift within the band — Koridor 3's western
       * haltes sit ON its own stroke while the interlined stretch straddles
       * 11 units off it, so per-pair chords kink where the band begins. When
       * no pair kept corridor shape and every stop lies within the band scale
       * of one line, the whole leg IS that line: one segment, every marker
       * projected onto it.
       *
       * The ruler lies ON the elected corridor's own stroke, not through the
       * centroids: the route should sit on the drawn line itself — dots on the
       * line, the way rail stations sit on theirs — and a centroid line floats
       * between the band's strokes at whatever level the tap targets happened
       * to be authored. The stroke's line is extended past its drawn end, so
       * stops beyond it (Grogol and Roxy, where Koridor 3's stroke has already
       * turned off) still land on the same straight line. Only when no
       * corridor was elected does the first→last centroid line stand in.
       *
       * Gated on corridors being loaded, and a curved pair or an over-scale
       * stop anywhere vetoes it.
       */
      let flattened = false
      if (prepared && plans.length > 0 && plans.every(plan => plan.path === null)) {
        // Axis as point + unit direction, projections unclamped so the line
        // extends beyond whatever defined it.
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
              // The feet must actually be collinear — an elected corridor
              // whose serving run bends cannot be a ruler.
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
            // The later pair wins a shared station's position, so the handoff
            // stop's dot sits where the line continues from rather than behind it.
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
          // On the corridor where one was matched, on the centroids only when
          // nothing was — a pair with no corridor at all has nothing better.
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
          // The markers follow the line, so a stop's dot sits on the stroke
          // rather than floating between the band's parallel strokes.
          marks[i - 1] = from
          marks[i] = to
          prevEnd = { x: to.x, y: to.y }
        }
      }
      // Bridge from the previous leg only now that this one's first mark is
      // known: the walk has to reach where this leg is actually drawn, not the
      // centroid it was matched from, or it stops short of its own marker.
      if (cursor && (cursor.x !== marks[0].x || cursor.y !== marks[0].y)) {
        pushWalk(cursor, marks[0], cursorId, vertices[0].id)
      }
      heldWalkTo = null
      // A dot at every station this leg calls at, in the ridden line's colour —
      // the schematic's own marker idiom, so Manggarai reads as a Cikarang stop
      // while you are on Cikarang. The journey's two ends are drawn separately
      // as pins and would only be covered by a dot, so they are skipped there.
      for (const mark of marks) {
        stops.push({ x: mark.x, y: mark.y, kind: 'stop', color, r: stopRadius })
      }
      // Keyed by the station's own centroid, so the end pins can find where
      // their marker was actually placed — see snapped below.
      vertices.forEach((v, i) => {
        const key = `${v.x}|${v.y}`
        if (!snapped.has(key)) snapped.set(key, marks[i])
      })
      cursor = marks[marks.length - 1]
      cursorId = vertices[vertices.length - 1].id
    } else {
      /*
       * TRANSFER: held rather than drawn. The far station's centroid is not
       * where the next ride starts (an interchange bar's centroid sits between
       * its lines), so walking to it and then bridging on to the ride's first
       * marker drew one walk as two joined pieces. The next ride's bridge
       * above walks from the cursor straight to its own marker instead, and
       * the centroid is only the target when no ride follows.
       */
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

  /*
   * A walk is a dotted octilinear path with rounded corners, each dot a
   * zero-length capsule.
   *
   * A straight walk (within 2° of horizontal, vertical or 45°, see
   * octilinearPath) stays straight unless it would crowd one of the lines being
   * ridden, and only then bulges out around it. Sudirman to
   * the Dukuh Atas halte is dead straight with its nearest ride 38 units off,
   * so it keeps the straight line; Manggarai's C13 to S11 would run 16 units
   * from the LRT line leaving S11, so it bends out the way the artwork's own
   * connector does.
   *
   * The side it bulges to is chosen the same way, never from the sign of its
   * offset: at Manggarai that offset is a few units of marker placement, so
   * C13 to S11 swung right across the LRT line while B09 to S11 swung left,
   * clear of it. Each side is scored by how many of its dots land on a ride
   * segment, and a tie swings toward the offset.
   *
   * Both measures ignore the dots next to either station, where the walk meets
   * its rides on purpose.
   *
   * Drawn after the rides, so a dot that does cross a line sits on top of it
   * instead of vanishing under it. The end dots still sit under the station
   * markers, which paint later.
   */
  const rides = segments.filter(segment => segment.kind === 'ride')
  const walkDots = (path: Array<[number, number]>) => dotPolyline(
    roundCorners(path, WALK_CORNER_RADIUS_WORLD),
    ROUTE_TRANSFER_DOT_SPACING_WORLD
  )
  // Each dot's gap to the nearest ride's edge, skipping the dots at the stations.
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
  /*
   * The artwork connector joining two stations, oriented from the first, or
   * null. A connector ends on a station's tap target rather than on its marker
   * (Manggarai's ends on the grey bar, ~80 units from B09), so ends are matched
   * against every shape the station is drawn as, not against the walk's ends.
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
      /*
       * Only the stretch between the walk's ends. A connector can run past
       * where the walk starts or stops (Cawang's reaches beyond the LRT marker),
       * and walking to its tip would double back. So each end is projected onto
       * it and the connector sliced between the two. From the walk's own ends
       * onto that slice and off again, the joins rounded like any walk's.
       */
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
      // A tie swings toward the offset, the side the artwork's connectors take.
      const lateral = Math.abs(b.x - a.x) < Math.abs(b.y - a.y) ? b.x - a.x : b.y - a.y
      dots = leftHits < rightHits || (leftHits === rightHits && lateral < 0) ? leftDots : rightDots
    }
    for (const { x, y } of dots) {
      segments.push({ ax: x, ay: y, bx: x, by: y, r: ROUTE_TRANSFER_DOT_RADIUS_WORLD, color: TRANSFER_COLOR, kind: 'transfer' })
    }
  }

  /*
   * The ends take the colour of the leg that touches them — the line you board
   * at the origin, the one you alight from at the destination — so the whole
   * chain of markers belongs to the line it sits on.
   *
   * Falls back to ink when the fare hasn't resolved: a deep link paints its
   * pins before it knows what line will serve them.
   */
  const colorAt = (x: number, y: number, which: 'first' | 'last') => {
    const matches = stops.filter(stop => stop.x === x && stop.y === y)
    return (which === 'first' ? matches[0] : matches[matches.length - 1])?.color
  }
  // An end pin belongs on the ridden line, exactly like the stop dots — an
  // interchange bar's centroid sits between its corridors, so a raw centroid
  // would float the arrow off the line it is supposed to mark.
  const snap = (p: { x: number, y: number }) => snapped.get(`${p.x}|${p.y}`) ?? p

  /*
   * Pins go where the journey actually starts and ends, once it is known. The
   * API treats stacked stops and "Arah" halte pairs as one place, so a journey
   * asked for LRT Rasuna Said may end at the TJ halte on top of it — and the pin
   * belongs on the stop the rider gets off at, not the one they typed. The pair
   * is the fallback while the fare is still loading, and wherever the journey's
   * end is not drawn on the schematic.
   */
  const legs = fare?.legs ?? []
  const pins: RouteOverlay['pins'] = []
  const originCentroid = centroid(legs[0]?.from?.id ?? null) ?? centroid(routePair.fromId)
  // first vs last matters only when a station is served twice in one journey:
  // you board the origin on the FIRST leg to touch it and alight at the
  // destination from the LAST.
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

  /*
   * Stop dots, minus the ones that would be drawn over anyway.
   *
   * Two sources of duplicates: the journey's own ends (an end pin covers the
   * dot, so it is wasted geometry), and interchanges, where the arriving and
   * departing legs both call at the station and would stack two dots in
   * different colours — the second silently winning. Keeping the first means
   * the line you ARRIVE on owns the dot.
   */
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
  // Each pin padded by its own footprint: a stop dot is half an end pin, and
  // over-padding them would quietly widen the camera's fit for every station in
  // between.
  for (const pin of pins) {
    extend(pin.x, pin.y, pin.kind === 'stop' ? (pin.r ?? ROUTE_STOP_RADIUS_WORLD) : ROUTE_PIN_RADIUS_WORLD)
  }

  return { overlay: { segments, pins }, bbox: { minX, minY, maxX, maxY } }
}
