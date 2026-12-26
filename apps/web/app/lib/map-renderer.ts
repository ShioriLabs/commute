import { createWebGLRenderer } from './map-renderer-webgl'
import { createCanvas2DRenderer } from './map-renderer-canvas2d'
import type { SurfaceImpulse } from './map-surface-impulse'

export interface Manifest {
  version: string
  /** A hash of the tiles, for `?v=`. `version` doesn't change on a re-tile. Optional, for old manifests. */
  build?: string
  source: string
  viewBox: [number, number, number, number]
  grid: { rows: number, cols: number }
  tileSize: { w: number, h: number }
  raster?: {
    format: 'webp'
    tiers: Tier[]
  }
  preview?: {
    url: string
    w: number
    h: number
  }
}

export type Transform = { tx: number, ty: number, scale: number }

/** Relative to the SVG tile. 0.5 is a real tier, and saves the most memory. */
export type Tier = 0.5 | 1 | 2 | 4

export const MAX_TIER: Tier = 4
/** Not the 0 in TileEntry.tier, which means empty. */
export const MIN_TIER: Tier = 0.5

/**
 * A rounded rect from a to b, half-width `r`, corner `cr` (a capsule without it). `id` is per
 * shape; `station` names the station when a halte is drawn twice.
 */
export interface Point {
  id: string
  station?: string
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  cr?: number
  /** No halo, for labels, where it would look like a box. */
  noRing?: boolean
}

/** From 0 to r. Missing means fully rounded. */
export function pointCornerRadius(p: Point): number {
  return Math.max(0, Math.min(p.cr ?? p.r, p.r))
}

/** The station it opens. Never use `p.id`, which can be made up. */
export function pointStationId(p: Point): string {
  return p.station ?? p.id
}

export interface PointsManifest {
  version: string
  points: Point[]
}

/**
 * Fades the map except around the selection, plus a halo. The tiles do the fading, so the hole must
 * be cut there too. map.tsx animates it.
 */
export interface SelectionOverlay {
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  cr: number // effective corner radius
  color: [number, number, number] // rgb, 0 to 1
  /** How white the rest of the map is now. */
  fadeAlpha: number
  ringProgress: number // 0 to 1, the ring's offset and alpha
  /**
   * How far the holes are open. Not fadeAlpha, which may start full, nor ringProgress, which is 0
   * without a ring. Defaults to open.
   */
  openProgress?: number
  /**
   * The station's name, kept clear too. A separate shape, or the map between them clears. Null when
   * no name is drawn.
   */
  label?: { ax: number, ay: number, bx: number, by: number, r: number, cr: number } | null
}

/** Same as the route's. Higher, and the station itself is hard to see. */
export const SELECTION_FADE_MAX = 0.6
export const SELECTION_DESATURATE_MAX = 0.25
/** In map units, to scale with the map. */
export const SPOTLIGHT_FEATHER_WORLD = 26
export const RING_WIDTH_WORLD = 5
/** From here down to REST. */
export const RING_MAX_OFFSET_WORLD = 30
export const RING_REST_OFFSET_WORLD = 8

/**
 * The fade and its holes for this frame, for both renderers. Use max() of route and selection; a
 * sum turns white.
 */
export interface CutShape {
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  cr: number
  /** How strong the hole is. Undefined is full. Animate this, never `r`, which thins the line. */
  alpha?: number
}

export interface MapTreatment {
  fade: number
  desaturate: number
  /** In map units, in any order. Keep shapes separate, or the map between them clears. */
  cuts: CutShape[]
  /** Shared by all, or overlaps show a seam. 0 turns the holes off. */
  feather: number
}

/** One line kept clear while the rest fades. See map-line-isolate.ts. map.tsx animates `fadeAlpha`. */
export interface LineIsolateOverlay {
  shapes: CutShape[]
  fadeAlpha: number
  /** How far the holes are open. Always from 0, unlike fadeAlpha, which may start full. */
  openProgress?: number
  /** The previous line, closing while the new one opens under the same fade. */
  closing?: {
    shapes: CutShape[]
    /** Shrinks to 0. */
    openProgress: number
  }
}

export function mapTreatment(
  selection: SelectionOverlay | null | undefined,
  route: RouteOverlayFrame | null | undefined,
  isolate?: LineIsolateOverlay | null
): MapTreatment {
  // Never tie these to route.alpha; the map's fade runs by itself.
  const routeFade = route != null ? route.fade : 0
  const routeDesat = route != null ? route.desaturate : 0

  const selFade = selection != null ? selection.fadeAlpha : 0
  const isolateFade = isolate != null && isolate.shapes.length > 0 ? isolate.fadeAlpha : 0
  // Follows the fade, so the two keep their ratio.
  const fade = Math.max(routeFade, selFade, isolateFade)
  const desat = SELECTION_FADE_MAX > 0
    ? Math.max(routeDesat, (Math.max(selFade, isolateFade) / SELECTION_FADE_MAX) * SELECTION_DESATURATE_MAX)
    : routeDesat

  // Only selections and lines cut holes; a route is drawn on top.
  const cuts: CutShape[] = []
  if (isolate != null && isolateFade > 0) {
    // Fade the holes in, never add them at once. Use openProgress; the fade may start full.
    const alpha = isolate.openProgress ?? 1
    for (const shape of isolate.shapes) {
      cuts.push({ ...shape, alpha })
    }
    // The previous line, fading out.
    const closing = isolate.closing
    if (closing != null && closing.openProgress > 0) {
      for (const shape of closing.shapes) {
        cuts.push({ ...shape, alpha: closing.openProgress })
      }
    }
  }
  if (selection != null && selFade > 0) {
    // Fades in as the line does.
    const alpha = selection.openProgress ?? 1
    cuts.push({
      ax: selection.ax, ay: selection.ay,
      bx: selection.bx, by: selection.by,
      r: selection.r, cr: selection.cr, alpha
    })
    if (selection.label != null) {
      cuts.push({
        ax: selection.label.ax, ay: selection.label.ay,
        bx: selection.label.bx, by: selection.label.by,
        r: selection.label.r, cr: selection.label.cr, alpha
      })
    }
  }

  return {
    fade,
    desaturate: desat,
    cuts,
    feather: cuts.length > 0 ? SPOTLIGHT_FEATHER_WORLD : 0
  }
}

export function ringOffsetWorld(ringProgress: number): number {
  return RING_MAX_OFFSET_WORLD + (RING_REST_OFFSET_WORLD - RING_MAX_OFFSET_WORLD) * ringProgress
}

/** The fare pair: rides, dotted walks and pins. Set with setRouteOverlay; map.tsx animates it. */
export interface RouteSegment {
  ax: number
  ay: number
  bx: number
  by: number
  r: number // half-width, in map units
  color: [number, number, number] // rgb, 0 to 1
  kind: 'ride' | 'transfer'
}

export interface RoutePin {
  x: number
  y: number
  kind: 'origin' | 'destination' | 'stop'
  /** For stops: the ridden line's colour. The ends use ink. */
  color?: [number, number, number]
  /** Set for BRT, whose line is thinner. */
  r?: number
}

export interface RouteOverlay {
  /** Walks are already dots, so every entry draws the same. */
  segments: RouteSegment[]
  pins: RoutePin[]
}

export interface RouteOverlayFrame {
  alpha: number // 0 to 1, the whole route
  scrimAlpha: number // A dim under the route.
  /** Colour drained from the map, never the route. */
  desaturate: number
  /** How white the map is, never the route. */
  fade: number
}

/** 0, so never drawn. Kept to try dimming again. */
export const ROUTE_SCRIM_MAX_ALPHA = 0

/** Keep it small. Fading does the work. */
export const ROUTE_DESATURATE_MAX = 0.25

/** Must stay above the desaturation, and below 1, which looks like a failed map. */
export const ROUTE_FADE_MAX = 0.6
/** In map units. The map's rail lines are 12.5, so go above that. */
export const ROUTE_LINE_HALF_WIDTH_WORLD = 16
/** BRT lines are drawn at 15 to rail's 25, so scale by that. */
export const ROUTE_LINE_HALF_WIDTH_BRT_WORLD = 10
export const ROUTE_CASING_EXTRA_WORLD = 3
/** Lighter than a ride, with gaps that stay open zoomed out. */
export const ROUTE_TRANSFER_DOT_RADIUS_WORLD = 7
export const ROUTE_TRANSFER_DOT_SPACING_WORLD = 26
export const ROUTE_PIN_RADIUS_WORLD = 26

/** The scrim's navy. */
const ROUTE_INK: [number, number, number] = [0.06, 0.09, 0.16]
const ROUTE_WHITE: [number, number, number] = [1, 1, 1]

/** A stop's marker, larger, with an arrow: up at the start, down at the end. Built from capsules. */
const ROUTE_PIN_INNER_WORLD = 17
/** Half its size. The head is on the upper half, or it looks like a plus. */
const ROUTE_ARROW_HALF_H = 11
const ROUTE_ARROW_HALF_W = 8
const ROUTE_ARROW_HALF_WIDTH_WORLD = 2.6

/** A white, coloured, white marker. Must be larger than the line (16) and smaller than the pins (26). */
export const ROUTE_STOP_RADIUS_WORLD = 20
/** For BRT, by the same 15 to 25. */
export const ROUTE_STOP_RADIUS_BRT_WORLD = 13
/** The core's share, for both sizes. */
const ROUTE_STOP_INNER_RATIO = 0.5

/** A capsule to draw, in order. Shared, so both renderers match. */
export interface RouteDrawItem {
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  color: [number, number, number]
}

/** White casing, colour, then pins. */
export function routeDrawItems(route: RouteOverlay): RouteDrawItem[] {
  const items: RouteDrawItem[] = []
  for (const s of route.segments) {
    items.push({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, r: s.r + ROUTE_CASING_EXTRA_WORLD, color: ROUTE_WHITE })
  }
  for (const s of route.segments) {
    items.push({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, r: s.r, color: s.color })
  }
  // Stops first, so an end covers its own dot.
  for (const pin of route.pins) {
    if (pin.kind !== 'stop') continue
    const disc = (r: number, color: [number, number, number]) => {
      items.push({ ax: pin.x, ay: pin.y, bx: pin.x, by: pin.y, r, color })
    }
    const radius = pin.r ?? ROUTE_STOP_RADIUS_WORLD
    disc(radius + ROUTE_CASING_EXTRA_WORLD, ROUTE_WHITE)
    disc(radius, pin.color ?? ROUTE_INK)
    disc(radius * ROUTE_STOP_INNER_RATIO, ROUTE_WHITE)
  }
  for (const pin of route.pins) {
    if (pin.kind === 'stop') continue
    const disc = (r: number, color: [number, number, number]) => {
      items.push({ ax: pin.x, ay: pin.y, bx: pin.x, by: pin.y, r, color })
    }
    disc(ROUTE_PIN_RADIUS_WORLD + ROUTE_CASING_EXTRA_WORLD, ROUTE_WHITE)
    disc(ROUTE_PIN_RADIUS_WORLD, pin.color ?? ROUTE_INK)
    disc(ROUTE_PIN_INNER_WORLD, ROUTE_WHITE)
    pushArrow(items, pin.x, pin.y, pin.kind === 'origin' ? 'up' : 'down', pin.color ?? ROUTE_INK)
  }
  return items
}

/** A shaft and two strokes. Capsules, the one shape both renderers know. Y grows downward. */
function pushArrow(
  items: RouteDrawItem[],
  cx: number,
  cy: number,
  direction: 'up' | 'down',
  color: [number, number, number]
): void {
  // 1 points down, -1 up.
  const sign = direction === 'up' ? -1 : 1
  const tipY = cy + sign * ROUTE_ARROW_HALF_H
  const tailY = cy - sign * ROUTE_ARROW_HALF_H
  const stroke = (ax: number, ay: number, bx: number, by: number) => {
    items.push({ ax, ay, bx, by, r: ROUTE_ARROW_HALF_WIDTH_WORLD, color })
  }
  stroke(cx, tailY, cx, tipY)
  // Stop short of the tip, so the caps meet.
  const barbY = tipY - sign * ROUTE_ARROW_HALF_W
  stroke(cx - ROUTE_ARROW_HALF_W, barbY, cx, tipY)
  stroke(cx + ROUTE_ARROW_HALF_W, barbY, cx, tipY)
}

/** Like the map's own connectors: diagonals with a rounded corner. */
const WALK_BULGE_WORLD = 60
export const WALK_CORNER_RADIUS_WORLD = 60
/** Only for smoothness; the dots are placed later. */
const WALK_CORNER_SAMPLES = 12

/** Real straight walks are under 1.5 degrees, the next ones above 2. */
export const WALK_STRAIGHT_TOLERANCE_DEG = 2

/** From 0 to 22.5. */
export function octilinearDeviationDeg(dx: number, dy: number): number {
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 45
  return Math.min(angle, 45 - angle)
}

/**
 * A walk as the map would draw it: straight, or a diagonal and then a straight run. `bulgeSide`
 * curves a straight walk out to one side.
 */
export function octilinearPath(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  // 1 is right of a vertical walk, or below a horizontal one.
  bulgeSide?: 1 | -1
): Array<[number, number]> {
  const dx = bx - ax
  const dy = by - ay
  if (dx === 0 && dy === 0) return [[ax, ay], [bx, by]]
  const horizontal = Math.abs(dx) > Math.abs(dy)
  // In (major, lateral), for both directions.
  const major = horizontal ? dx : dy
  const lateral = horizontal ? dy : dx
  const toWorld = (m: number, l: number): [number, number] =>
    horizontal ? [ax + Math.sign(major) * m, ay + l] : [ax + l, ay + Math.sign(major) * m]
  const length = Math.abs(major)
  const offset = Math.abs(lateral)
  if (octilinearDeviationDeg(dx, dy) >= WALK_STRAIGHT_TOLERANCE_DEG) {
    return [[ax, ay], toWorld(offset, lateral), [bx, by]]
  }
  // Only near-axis walks can bulge.
  const nearAxis = offset < length / 2
  const depth = Math.min(WALK_BULGE_WORLD, (length - offset) / 2)
  if (bulgeSide === undefined || !nearAxis || depth < 1) return [[ax, ay], [bx, by]]
  // Built one way and reversed, so both directions match.
  if (major < 0) return octilinearPath(bx, by, ax, ay, bulgeSide).reverse()
  const back = Math.abs(lateral - bulgeSide * depth)
  const path: Array<[number, number]> = [[ax, ay], toWorld(depth, bulgeSide * depth)]
  if (length - back > depth) path.push(toWorld(length - back, bulgeSide * depth))
  path.push([bx, by])
  return path
}

/** Round every corner. Smaller where a run is short, at most half of it. */
export function roundCorners(
  pts: ReadonlyArray<readonly [number, number]>,
  radius: number
): Array<[number, number]> {
  if (pts.length < 3) return pts.map(([x, y]) => [x, y])
  const out: Array<[number, number]> = [[pts[0][0], pts[0][1]]]
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1]
    const [cx, cy] = pts[i]
    const [nx, ny] = pts[i + 1]
    const inLen = Math.hypot(cx - px, cy - py)
    const outLen = Math.hypot(nx - cx, ny - cy)
    if (inLen === 0 || outLen === 0) continue
    const ux = (cx - px) / inLen
    const uy = (cy - py) / inLen
    const vx = (nx - cx) / outLen
    const vy = (ny - cy) / outLen
    const cross = ux * vy - uy * vx
    const dot = ux * vx + uy * vy
    const turn = Math.atan2(Math.abs(cross), dot)
    if (turn < 1e-6) {
      out.push([cx, cy])
      continue
    }
    const half = Math.tan(turn / 2)
    const tangent = Math.min(radius * half, inLen / 2, outLen / 2)
    const r = tangent / half
    // The arc between the two runs.
    const sx = cx - ux * tangent
    const sy = cy - uy * tangent
    const side = cross > 0 ? 1 : -1
    const ox = sx - uy * r * side
    const oy = sy + ux * r * side
    const start = Math.atan2(sy - oy, sx - ox)
    for (let k = 0; k <= WALK_CORNER_SAMPLES; k++) {
      const a = start + side * turn * (k / WALK_CORNER_SAMPLES)
      out.push([ox + Math.cos(a) * r, oy + Math.sin(a) * r])
    }
  }
  const last = pts[pts.length - 1]
  out.push([last[0], last[1]])
  return out
}

/** Even dots along the path, always one at each end. */
export function dotPolyline(pts: ReadonlyArray<readonly [number, number]>, spacing: number): Array<{ x: number, y: number }> {
  const lengths: number[] = []
  let total = 0
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
    lengths.push(len)
    total += len
  }
  if (total <= 0) return []
  const intervals = Math.max(1, Math.round(total / spacing))
  const dots: Array<{ x: number, y: number }> = []
  let seg = 0
  let segStart = 0
  for (let k = 0; k <= intervals; k++) {
    const s = (total * k) / intervals
    while (seg < lengths.length - 1 && s > segStart + lengths[seg]) {
      segStart += lengths[seg]
      seg++
    }
    const t = lengths[seg] > 0 ? Math.min(1, (s - segStart) / lengths[seg]) : 0
    const [x0, y0] = pts[seg]
    const [x1, y1] = pts[seg + 1]
    dots.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t })
  }
  return dots
}

export interface TileStats {
  count: number
  bytes: number
  /** Tiles waiting to load or upload. Absent in 2D. */
  queued?: number
  ready?: number
  /** Total ms spent uploading. */
  uploadMs?: number
}

/** Force a context loss. WebGL only, when the browser allows it. */
export interface RendererDebug {
  loseContext(): void
  restoreContext(): void
}

export interface Renderer {
  kind: 'webgl2' | 'canvas2d'
  draw(transform: Transform, cssW: number, cssH: number, dpr: number, currentTier: Tier, selection?: SelectionOverlay | null, route?: RouteOverlayFrame | null, isolate?: LineIsolateOverlay | null): void
  resize(cssW: number, cssH: number, dpr: number): void
  requestTier(r: number, c: number, tier: Tier): void
  setPoints(points: Point[]): void
  setRouteOverlay(route: RouteOverlay | null): void
  setDebugHitboxes(enabled: boolean): void
  /** Hide the map and keep the overlays, for `?debug=trace`. */
  setSurfaceVisible(visible: boolean): void
  /** Tap feedback, WebGL only. Without it, use the DOM ripple. */
  setSurfaceImpulses?(impulses: SurfaceImpulse[]): void
  /** The context is gone. Stop drawing and build a new renderer. */
  isContextLost(): boolean
  /** Drop the tiles but stay usable. */
  releaseTiles(): void
  /** The map can be drawn. components/map-morph.tsx waits for this. */
  isPreviewReady?(): boolean
  tileStats(): TileStats
  debug?: RendererDebug
  dispose(): void
}

/** Distance to the shape's edge, negative inside. */
export function pointToShapeDistance(px: number, py: number, p: Point): number {
  const abx = p.bx - p.ax
  const aby = p.by - p.ay
  const len = Math.hypot(abx, aby)
  const dirX = len > 0 ? abx / len : 1
  const dirY = len > 0 ? aby / len : 0
  const relX = px - (p.ax + p.bx) / 2
  const relY = py - (p.ay + p.by) / 2
  const cr = pointCornerRadius(p)
  // In the first quadrant, box shrunk by cr.
  const qx = Math.abs(relX * dirX + relY * dirY) - (len / 2 + p.r - cr)
  const qy = Math.abs(relX * -dirY + relY * dirX) - (p.r - cr)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cr
}

/** The nearest shape of any kind, for author mode. */
export function hitTestPoints(
  worldX: number,
  worldY: number,
  points: Point[],
  slopWorld: number
): Point | null {
  let best: Point | null = null
  let bestDist = Infinity
  for (const p of points) {
    const effective = pointToShapeDistance(worldX, worldY, p) - slopWorld
    if (effective <= 0 && effective < bestDist) {
      bestDist = effective
      best = p
    }
  }
  return best
}

/** Hubs start with `HUB-`. Check `id`, not the station. */
export function isHubPoint(p: Point): boolean {
  return p.id.startsWith('HUB-')
}

/** Labels start with `LBL-`. Check `id`, not the station. */
export function isLabelPoint(p: Point): boolean {
  return p.id.startsWith('LBL-')
}

/**
 * The marker a label names, or the label itself. A tap on a name must select the marker. Nearest
 * wins, since some are drawn twice.
 */
export function labelAnchorPoint(label: Point, points: readonly Point[]): Point {
  const station = pointStationId(label)
  const lx = (label.ax + label.bx) / 2
  const ly = (label.ay + label.by) / 2
  let best: Point | null = null
  let bestDist = Infinity
  for (const p of points) {
    if (isLabelPoint(p) || isHubPoint(p)) continue
    if (pointStationId(p) !== station) continue
    const dist = Math.hypot((p.ax + p.bx) / 2 - lx, (p.ay + p.by) / 2 - ly)
    if (dist < bestDist) {
      bestDist = dist
      best = p
    }
  }
  return best ?? label
}

/** The label for a marker, or null. Nearest wins, since some have several. */
export function markerLabelPoint(marker: Point, points: readonly Point[]): Point | null {
  if (isLabelPoint(marker)) return null
  const station = pointStationId(marker)
  const mx = (marker.ax + marker.bx) / 2
  const my = (marker.ay + marker.by) / 2
  let best: Point | null = null
  let bestDist = Infinity
  for (const p of points) {
    if (!isLabelPoint(p)) continue
    if (pointStationId(p) !== station) continue
    const dist = Math.hypot((p.ax + p.bx) / 2 - mx, (p.ay + p.by) / 2 - my)
    if (dist < bestDist) {
      bestDist = dist
      best = p
    }
  }
  return best
}

export type HitResult =
  | { kind: 'station', point: Point }
  | { kind: 'hub', point: Point }
  | { kind: 'label', point: Point }

/** Station, then hub, then label, whatever the distance. Labels are large and cover other stations. */
export function hitTest(
  worldX: number,
  worldY: number,
  points: Point[],
  slopWorld: number
): HitResult | null {
  let bestStation: Point | null = null
  let bestStationDist = Infinity
  let bestHub: Point | null = null
  let bestHubDist = Infinity
  let bestLabel: Point | null = null
  let bestLabelDist = Infinity
  for (const p of points) {
    const effective = pointToShapeDistance(worldX, worldY, p) - slopWorld
    if (effective > 0) continue
    if (isLabelPoint(p)) {
      if (effective < bestLabelDist) {
        bestLabelDist = effective
        bestLabel = p
      }
    } else if (isHubPoint(p)) {
      if (effective < bestHubDist) {
        bestHubDist = effective
        bestHub = p
      }
    } else if (effective < bestStationDist) {
      bestStationDist = effective
      bestStation = p
    }
  }
  if (bestStation) return { kind: 'station', point: bestStation }
  if (bestHub) return { kind: 'hub', point: bestHub }
  if (bestLabel) return { kind: 'label', point: bestLabel }
  return null
}

export interface CreateRendererOptions {
  /** False after a context loss; 2D would use as much memory. */
  allowCanvas2DFallback?: boolean
  /** The device's limit. See tileBudgetBytes. */
  tileBudgetCeilingBytes?: number
}

export function createRenderer(
  canvas: HTMLCanvasElement,
  manifest: Manifest,
  baseUrl: string,
  onDirty: () => void,
  opts: CreateRendererOptions = {}
): Renderer {
  try {
    return createWebGLRenderer(canvas, manifest, baseUrl, onDirty, opts.tileBudgetCeilingBytes)
  } catch (e) {
    if (opts.allowCanvas2DFallback === false) throw e
    console.warn('WebGL2 unavailable, falling back to 2D canvas', e)
    return createCanvas2DRenderer(canvas, manifest, baseUrl, onDirty)
  }
}

/** A higher one costs far more and adds no detail. Clamp the same way everywhere. */
export const MAX_RENDER_DPR = 2

export function renderDpr(raw: number | undefined): number {
  const dpr = typeof raw === 'number' && raw > 0 && Number.isFinite(raw) ? raw : 1
  return Math.min(MAX_RENDER_DPR, dpr)
}

export function pickTier(scale: number, dpr: number, currentTier: Tier, maxTier: Tier = MAX_TIER): Tier {
  const target = scale * dpr
  const cap = Math.min(MAX_TIER, maxTier)
  // Round up to a power of two, then clamp.
  const raw = Math.min(cap, Math.max(MIN_TIER, 2 ** Math.ceil(Math.log2(Math.max(target, MIN_TIER)))))
  // Wait until well past the boundary, or a pinch flips between tiers.
  if (raw > currentTier && target <= currentTier * 1.1) return currentTier
  return raw as Tier
}

export function tileKey(r: number, c: number): string {
  return `${r}-${c}`
}

/** One extra screen, so panning back is instant. */
const BUDGET_HEADROOM = 2

export interface TileBudgetArgs {
  /** Tiles on screen. */
  visibleTiles: number
  /** GPU bytes per tile, with mipmaps. */
  tileBytes: number
  /** The device's limit. */
  ceilingBytes: number
  /** In GB, when known. */
  deviceMemoryGb?: number
}

/** The budget for this frame. Derive it from the visible tiles; a smaller one can't be met. */
export function tileBudgetBytes(args: TileBudgetArgs): number {
  const workingSet = Math.max(0, args.visibleTiles) * Math.max(0, args.tileBytes)
  let ceiling = args.ceilingBytes
  // May only lower it; the number is unreliable.
  if ((args.deviceMemoryGb ?? Infinity) <= 4) {
    ceiling = Math.min(ceiling, LOW_MEMORY_CEILING_BYTES)
  }
  return Math.max(workingSet, Math.min(ceiling, workingSet * BUDGET_HEADROOM))
}

const MB = 1024 * 1024

/** A phone shows at most 64 MB, a desktop 341 MB, since its SVG tiles are RGBA. */
export const PHONE_TILE_BUDGET_CEILING_BYTES = 128 * MB
export const DESKTOP_TILE_BUDGET_CEILING_BYTES = 640 * MB
export const LOW_MEMORY_CEILING_BYTES = 128 * MB
