import { createWebGLRenderer } from './map-renderer-webgl'
import type { ThemeLook } from './theme'
import { createCanvas2DRenderer } from './map-renderer-canvas2d'
import type { SurfaceImpulse } from './map-surface-impulse'

export interface Manifest {
  version: string
  // Short content hash over the emitted rasters, appended to tile URLs as `?v=`.
  // `version` tracks the source PDF edition and stays put when the same artwork
  // is re-tiled, which is what let a new manifest point at year-old cached tiles
  // at the edge. Optional so a manifest built before this field still loads —
  // those URLs simply go unversioned, exactly as they did then.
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
  // The dark sets, in dark/ and black/ beside these tiles. Stamped apart so changing them doesn't re-download the light one.
  dark?: { build: string }
}

export type Transform = { tx: number, ty: number, scale: number }

// Raster scale relative to the SVG's intrinsic tile size. 0.5 is a genuine
// half-resolution tier, not a placeholder: between the preview handoff and ~4x
// zoom a tile is minified 2.2-7x, so a half-res texture still supplies more
// texels than the screen shows while costing a quarter of the pixels. That band
// is the memory peak — it is where the whole grid is resident at once.
export type Tier = 0.5 | 1 | 2 | 4

export const TIERS: Tier[] = [0.5, 1, 2, 4]
export const MAX_TIER: Tier = 4
// Coarsest tier available. Distinct from the `0` that TileEntry.tier uses to
// mean "no pixels uploaded yet" — 0.5 is a real, drawable texture.
export const MIN_TIER: Tier = 0.5

// Tap-target shape: an oriented rounded rectangle. `ax,ay → bx,by` is the
// centerline, `r` the half-width, and the bounding box extends `r` past both
// endpoints (identical footprint to the old capsules). `cr` is the corner
// radius in world units; omitted (or >= r) it degenerates to a capsule, so
// every pre-`cr` points.json entry keeps its exact old shape. Hubs on the
// FDTJ map are drawn as rounded rects — author those with a small `cr`.
// `id` is the point's unique key — one per drawn shape. `station` names the
// station it opens (`OPERATOR-CODE`) when that differs from `id`: the schematic
// draws a few haltes in more than one place (e.g. Flyover Jatinegara has both a
// teardrop and a bar), and each shape needs its own `id` while resolving to the
// same station. Omit it and the id doubles as the station, as it always has.
export interface Point {
  id: string
  station?: string
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  cr?: number
  /*
   * Suppress the selection halo for this shape, keeping only the fade.
   *
   * The ring is an offset outline that settles onto the pill's own edge, which
   * reads as a highlight around a marker but as a box drawn around a word.
   *
   * Labels carry this, but it is a fallback rather than the normal path: a tap
   * on a name spotlights the MARKER it names (labelAnchorPoint), so the halo
   * lands on a dot and draws as usual. This only takes effect when no marker
   * resolves and the label has to stand in for itself.
   */
  noRing?: boolean
}

// Effective corner radius: clamped to [0, r]; missing means fully rounded.
export function pointCornerRadius(p: Point): number {
  return Math.max(0, Math.min(p.cr ?? p.r, p.r))
}

// The `OPERATOR-CODE` this point opens. Use this — never `p.id` — whenever the
// station identity is what matters; extra dots for one station carry synthetic
// ids (`TJ-H00037C-b`) that would not parse into a real code.
export function pointStationId(p: Point): string {
  return p.station ?? p.id
}

export interface PointsManifest {
  version: string
  points: Point[]
}

/*
 * Spotlight overlay for the currently selected station/hub: the map faded
 * toward page white everywhere EXCEPT a feathered cutout around the capsule,
 * plus a glowing halo ring in the selection's line color.
 *
 * This used to be a dark scrim laid over the map. It is a fade for the same
 * reason the route overlay is one — see ROUTE_FADE_MAX: dimming leaves every
 * stroke exactly as dark as it started, so a dimmed schematic is just as busy
 * as a bright one, while fading drops contrast and actually makes the artwork
 * recede. Both selections and routes now speak that one language.
 *
 * The consequence is structural rather than cosmetic, and is the thing to
 * understand before touching this: the fade is applied by the TILE pass, to
 * the tile's own pixels, so the cutout has to be applied there too. An overlay
 * drawn on top cannot punch a hole back to full strength — it can only reveal
 * the map at whatever strength the tiles were already drawn. Hence the cut*
 * geometry reaching the tile shader (WebGL) and a second clipped tile pass
 * (Canvas2D), rather than the far more obvious hole-in-an-overlay.
 *
 * The renderers are stateless with respect to time — map.tsx animates
 * fadeAlpha/ringProgress and passes current values.
 */
export interface SelectionOverlay {
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  cr: number // effective corner radius (see pointCornerRadius)
  color: [number, number, number] // 0..1 rgb
  // 0..SELECTION_FADE_MAX: how far the map OUTSIDE the cutout is blended
  // toward page white. Current animated value.
  fadeAlpha: number
  ringProgress: number // 0..1: drives ring offset (settle-in) and alpha
  /*
   * 0..1, how far this selection's holes have opened. Same split as the
   * isolate's: fadeAlpha is seeded from whatever is already drawn, so selecting
   * a station while a line is isolated starts the fade at full strength and it
   * cannot double as the geometry's progress.
   *
   * Deliberately not ringProgress, which means the ring's settle-in and is
   * forced to 0 for points drawn without a ring (labels, hubs) — those cutouts
   * still have to open.
   *
   * Optional: a caller that omits it gets the full shape, as before.
   */
  openProgress?: number
  /*
   * The station's drawn NAME, cleared alongside its marker.
   *
   * A second shape rather than one enlarged one: a label sits a median 129
   * world units from the dot it names (up to 314), so a single hole spanning
   * both would clear a swathe of unrelated map between them. The two are
   * unioned in the shader instead, leaving the gap faded.
   *
   * Null when the station has no name drawn on the map — five points, four
   * display-only hubs and KCI-BST — in which case the cutout is the marker
   * alone. It carries no ring: see noRing, a halo around a word reads as a box
   * drawn around text.
   */
  label?: { ax: number, ay: number, bx: number, by: number, r: number, cr: number } | null
}

/*
 * How far to blend the map toward page white while a station is selected, and
 * how much colour to drain from it, 0..1.
 *
 * Deliberately the same pair as the route's (ROUTE_FADE_MAX /
 * ROUTE_DESATURATE_MAX), so a selected station and a drawn route sit the
 * artwork back by the same amount and read as one system rather than two
 * treatments that happen to share a map. Fade stays the larger of the two for
 * the reason given on the route constants: fade does the receding, desaturate
 * only stops what survives from competing.
 *
 * These are the numbers most likely to want a nudge on a device. A station
 * node is mostly white core with a thin coloured rim — measured mean ink runs
 * 0.18-0.31 over the disc, and 199 of 377 markers are only 12 world units
 * across — so an unfaded node is a weaker signal against a whitened field than
 * it looks on paper. That is why the halo ring stays: the ring locates, the
 * fade isolates. Raise the fade too far and the node has nothing left to
 * contrast against.
 */
export const SELECTION_FADE_MAX = 0.6
export const SELECTION_DESATURATE_MAX = 0.25
// World units so the spotlight stays "attached to the map" across zoom.
export const SPOTLIGHT_FEATHER_WORLD = 26
export const RING_WIDTH_WORLD = 5
// Ring animates from MAX offset (outside) down to REST as ringProgress → 1.
export const RING_MAX_OFFSET_WORLD = 30
export const RING_REST_OFFSET_WORLD = 8

/*
 * How the artwork is treated this frame, and where the hole in that treatment
 * is: the single answer both renderers work from.
 *
 * A route and a selection can be on screen at once, and both want the map set
 * back. They are combined with max() rather than summed because two fades
 * toward white multiply into a blank page — the same reason the dark scrim used
 * to yield to the spotlight, transposed onto the treatment that replaced it.
 * max() also keeps the map from visibly REGAINING contrast as a spotlight fades
 * in over an already-faded route, which is the artefact the old yield
 * arithmetic existed to prevent.
 *
 * Lives here rather than in either renderer so the WebGL shader and the
 * Canvas2D fallback cannot drift on a judgement neither of them owns.
 */
export interface CutShape {
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  cr: number
  /*
   * 0..1, how strongly this hole is punched. Undefined means fully opaque,
   * which is what every caller wanted before cutouts could animate.
   *
   * Scales the mask's coverage rather than the geometry: a corridor shape is a
   * capsule whose radius IS the stroke's half-width, so animating `r` narrows
   * the line to a hairline instead of fading it. The masks blend with MAX, so
   * two shapes overlapping at a shared stop take the stronger of the two rather
   * than accumulating.
   */
  alpha?: number
}

export interface MapTreatment {
  fade: number
  desaturate: number
  /*
   * Every hole punched in the fade this frame, world units. Empty means no
   * cutout, which is what `feather === 0` used to say on its own.
   *
   * A list rather than the fixed pair this started as. A station selection is
   * two shapes (its marker and its name); isolating a line is its traced edges
   * plus every marker and name along it, which runs to a few hundred. They are
   * kept SEPARATE rather than merged into one spanning shape for the same
   * reason the station's two are: a hole big enough to cover both ends would
   * clear all the unrelated map in between.
   *
   * Renderers union them — one mask pass in WebGL, one clipped path in the
   * Canvas2D fallback — so order here carries no meaning.
   */
  cuts: CutShape[]
  /*
   * How far the fade ramps back in around each hole, world units. Shared by
   * every shape: the feather is a property of the treatment, not of a shape, and
   * per-shape feathers would make overlapping holes visibly seam.
   *
   * Zero when there is nothing selected, which is still what disables the cutout
   * in both renderers.
   */
  feather: number
}

/*
 * An isolated line: its drawn geometry, held at full strength while the rest of
 * the network fades.
 *
 * Geometry arrives already assembled (see map-line-isolate.ts) because it is
 * baked at build time and only has to be looked up, not traced. `fadeAlpha` is
 * animated by map.tsx exactly like the selection's, so the renderers stay
 * stateless with respect to time.
 */
export interface LineIsolateOverlay {
  shapes: CutShape[]
  fadeAlpha: number
  /*
   * 0..1, how far the corridor's holes have opened. Separate from fadeAlpha on
   * purpose: the fade is seeded from whatever treatment is already drawn, so
   * isolating a line over a station spotlight starts it at full strength and it
   * cannot double as the geometry's progress. This always runs from 0.
   *
   * Optional so a caller that only wants the fade keeps the old behaviour.
   */
  openProgress?: number
  /*
   * The line being switched away from, still closing.
   *
   * Switching lines replaces the isolate outright, which left the old corridor
   * to vanish on the same frame the new one appeared. Carrying it here lets the
   * two cross: the outgoing holes shrink as the incoming ones grow, over one
   * shared fade that never changes. Absent for a plain isolate.
   *
   * No fade of its own — both sets are holes in the SAME dimmed map, and the
   * mask unions them, so a stop on both lines simply stays lit throughout.
   */
  closing?: {
    shapes: CutShape[]
    /** 0..1, shrinking. Reaches 0 as the outgoing line finishes closing. */
    openProgress: number
  }
}

export function mapTreatment(
  selection: SelectionOverlay | null | undefined,
  route: RouteOverlayFrame | null | undefined,
  isolate?: LineIsolateOverlay | null
): MapTreatment {
  /*
   * Read straight off the frame rather than gated on route.alpha.
   *
   * The route animates two things independently: alpha carries its own capsules
   * and pins, while fade/desaturate carry the map-wide treatment and turn on the
   * POLYLINE rather than the pair — a deep link draws its pins before the fare
   * lands, and the map is left alone until there is a line to dim it for. Gating
   * these on alpha coupled them to the wrong ramp, and would drop the dim the
   * instant the capsules finished even with the dim still on its way out.
   *
   * They are already zero whenever the treatment is off, so the gate bought
   * nothing it does not carry itself.
   */
  const routeFade = route != null ? route.fade : 0
  const routeDesat = route != null ? route.desaturate : 0

  const selFade = selection != null ? selection.fadeAlpha : 0
  const isolateFade = isolate != null && isolate.shapes.length > 0 ? isolate.fadeAlpha : 0
  // Scaled off the fade's own progress rather than animated separately, so the
  // pair stays in the SELECTION_FADE_MAX : SELECTION_DESATURATE_MAX proportion
  // through the whole in/out animation instead of only at rest. Both fades share
  // the constant, so a selected station and an isolated line set the artwork
  // back by the same amount and read as one system.
  const fade = Math.max(routeFade, selFade, isolateFade)
  const desat = SELECTION_FADE_MAX > 0
    ? Math.max(routeDesat, (Math.max(selFade, isolateFade) / SELECTION_FADE_MAX) * SELECTION_DESATURATE_MAX)
    : routeDesat

  /*
   * Only a selection or an isolate punches holes. A route deliberately fades the
   * whole map: its own capsules are drawn at full strength on top, so it has
   * nothing to protect underneath.
   *
   * The two concatenate rather than competing. Tapping a station on an isolated
   * line is a strict superset — its marker and name are already among the line's
   * shapes — so the halo simply locates it within what is already lit.
   */
  const cuts: CutShape[] = []
  if (isolate != null && isolateFade > 0) {
    /*
     * Grown from the fade's own progress rather than pushed in whole.
     *
     * Inclusion used to be a plain `isolateFade > 0` gate, which meant the
     * corridor's holes arrived at full extent on the first frame of a 350ms
     * fade. Isolating from the map hid that — the fade behind them was ramping
     * from nothing, so there was something to watch — but isolating from an
     * open station sheet did not: the map was already dimmed for that station,
     * so the only thing left to animate was the geometry, and it snapped.
     *
     * Only the radii scale. The endpoints are the line's real shape, and
     * interpolating those would slide the hole in from a point rather than open
     * it along the corridor.
     *
     * Driven by openProgress rather than the fade: the fade is seeded from
     * whatever is already drawn, so on the station path it starts at full
     * strength and would report the holes as open from the first frame.
     */
    const alpha = isolate.openProgress ?? 1
    for (const shape of isolate.shapes) {
      cuts.push({ ...shape, alpha })
    }
    // The line being switched away from, fading out as the new one comes up.
    const closing = isolate.closing
    if (closing != null && closing.openProgress > 0) {
      for (const shape of closing.shapes) {
        cuts.push({ ...shape, alpha: closing.openProgress })
      }
    }
  }
  if (selection != null && selFade > 0) {
    // Faded the same way the isolate's are, and for the same reason: coming
    // from an isolated line the dimming is already up, so a halo appearing at
    // full strength against it is the whole of what the rider sees.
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

// Route overlay: the fare pair drawn on the map — a polyline through station
// centroids per ride leg, dotted connectors for transfers, and origin/
// destination pins. Same doctrine as the selection overlay: geometry is pushed
// statefully via setRouteOverlay, while map.tsx animates the frame values and
// passes them per draw.
export interface RouteSegment {
  ax: number
  ay: number
  bx: number
  by: number
  r: number // half-width, world units
  color: [number, number, number] // 0..1 rgb
  kind: 'ride' | 'transfer'
}

export interface RoutePin {
  x: number
  y: number
  kind: 'origin' | 'destination' | 'stop'
  // Only for 'stop': the colour of the leg being ridden through it, so an
  // intermediate station reads as a dot ON that line — Manggarai is blue when
  // you are riding Cikarang through it. The ends are ink-coloured regardless,
  // since they belong to the journey rather than to either line.
  color?: [number, number, number]
  // Outer disc radius, world units. Set when the leg is drawn at a non-default
  // width (BRT) so the marker stays in proportion to its line; defaults to the
  // rail size.
  r?: number
}

export interface RouteOverlay {
  // Transfers arrive pre-dotted (dotPolyline), each dot a zero-length capsule,
  // so renderers draw every entry the same way and need no dot logic of their own.
  segments: RouteSegment[]
  pins: RoutePin[]
}

export interface RouteOverlayFrame {
  alpha: number // 0..1 whole-overlay fade
  scrimAlpha: number // 0..ROUTE_SCRIM_MAX_ALPHA flat dim under the route
  // 0..ROUTE_DESATURATE_MAX colour drained from the map tiles. Applies to the
  // artwork only — the route's own capsules and pins keep their colour, which is
  // the whole point.
  desaturate: number
  // 0..ROUTE_FADE_MAX of the artwork blended toward page white. Same scope as
  // `desaturate` — tiles only, never the route.
  fade: number
}

/*
 * The route separates from the map by draining the map's colour, not by dimming
 * it — see ROUTE_DESATURATE_MAX. So this is 0, and the scrim never draws.
 *
 * Kept rather than deleted because dim-vs-desaturate is a judgement that can only
 * really be made on a device: the whole mechanism (both renderers' scrim passes,
 * the shader, the buffers) survives behind one number, so revisiting it is an
 * edit here rather than a resurrection across two renderers.
 */
export const ROUTE_SCRIM_MAX_ALPHA = 0

/*
 * How much colour to drain from the map while a route is drawn, 0..1.
 *
 * Deliberately modest, because desaturation alone does NOT make a schematic
 * recede: it removes the hue that tells corridors apart while leaving every
 * stroke exactly as dark as it started, so the map goes from busy-and-coloured
 * to busy-and-grey. It was 0.85 on its own and the route had to fight the
 * artwork; the fade below is what actually clears the field, and this is now
 * only here to stop the surviving colour competing with the route's own.
 */
export const ROUTE_DESATURATE_MAX = 0.25

/*
 * How far to blend the map toward page white while a route is drawn, 0..1.
 *
 * This is the lever that makes the artwork recede — dropping contrast, not hue.
 * Paired with the light desaturation above, unrelated corridors go pastel and
 * stop competing while keeping just enough colour to still read as this map,
 * and the route's full-strength capsules become the only saturated thing on
 * screen. Fade does the receding; desaturate stops what is left competing, so
 * fade should stay the larger of the two.
 *
 * Short of 1 for the same reason as above: a blank page reads as a failed
 * render rather than a deliberate state. Chosen against the artwork rather than
 * by eye, but per the note on ROUTE_SCRIM_MAX_ALPHA this pair is still a
 * judgement best confirmed on a device.
 */
export const ROUTE_FADE_MAX = 0.6
/*
 * World units, like the spotlight constants, so the route stays glued to the
 * map across zoom instead of fattening as the view pulls out. The artwork's own
 * rail corridors are 25 world units wide, so the route line must beat 12.5
 * half-width to read over them — and at a fitted zoom (~0.16 scale) anything
 * much thinner dissolves into its own antialiasing feather.
 */
export const ROUTE_LINE_HALF_WIDTH_WORLD = 16
/*
 * BRT corridors are drawn at 15, not 25, so the rail width laid over one covers
 * it twice over and the route stops reading as "this line" and starts reading as
 * a highlighter smeared across the map.
 *
 * Scaled by the same 15/25 the artwork uses rather than picked by eye, so the
 * two match the sheet's own proportion. Still comfortably over the corridor's
 * own 7.5 half-width, which is what keeps it legible on top.
 */
export const ROUTE_LINE_HALF_WIDTH_BRT_WORLD = 10
export const ROUTE_CASING_EXTRA_WORLD = 3
// Walk dots: well under the ride line's 16 half-width, so a walk reads as a
// lighter thing than riding, and spaced so the gaps stay open at a fitted zoom.
export const ROUTE_TRANSFER_DOT_RADIUS_WORLD = 7
export const ROUTE_TRANSFER_DOT_SPACING_WORLD = 26
export const ROUTE_PIN_RADIUS_WORLD = 26

// Pin styling, shared by both renderers via routeDrawItems. The dark ink is the
// same navy the route scrim carries (SCRIM_RGB), which is what keeps the pins
// reading as part of the overlay rather than as ink borrowed from the artwork.
const ROUTE_INK: [number, number, number] = [0.06, 0.09, 0.16]
const ROUTE_WHITE: [number, number, number] = [1, 1, 1]

/*
 * The ends are the same marker as an intermediate stop — white casing, the
 * ridden line's colour, white core — with an arrow struck through the core:
 * up for where the journey starts, down for where it ends.
 *
 * Drawn a size up from a plain stop so the ends still dominate the line, and
 * the glyph is built from capsules like everything else in the paint list, so
 * both renderers draw it verbatim with no shape primitive of their own.
 */
const ROUTE_PIN_INNER_WORLD = 17
// Half-height and half-width of the arrow's bounding box, world units. The
// chevron sits on the upper half of the shaft, which is what reads as a
// direction at a glance rather than as a plus sign.
const ROUTE_ARROW_HALF_H = 11
const ROUTE_ARROW_HALF_W = 8
const ROUTE_ARROW_HALF_WIDTH_WORLD = 2.6

/*
 * Intermediate stops: a marker at every station the route calls at, built like
 * the schematic's own — a white casing, the ridden line's colour, then a white
 * core, so what reads is a coloured ring.
 *
 * The outer disc has to beat ROUTE_LINE_HALF_WIDTH_WORLD (16) or there is no
 * coloured rim outside the line to see, and the marker collapses into a plain
 * white hole punched through the route. Still well under the end pins' 26, so
 * origin and destination stay the emphasis.
 */
export const ROUTE_STOP_RADIUS_WORLD = 20
// BRT's thinner line needs a proportionally smaller marker, or the dots stop
// punctuating the route and start swallowing it. Same 15/25 ratio the widths use.
export const ROUTE_STOP_RADIUS_BRT_WORLD = 13
// Inner core as a fraction of the outer disc, so both sizes read as the same
// marker rather than one looking like a ring and the other a dot.
const ROUTE_STOP_INNER_RATIO = 0.5

// One entry of the route overlay's paint list: an oriented capsule (degenerate
// — a == b — for pin discs). Renderers draw these verbatim, in order, so the
// WebGL and Canvas2D paths can't drift apart stylistically.
export interface RouteDrawItem {
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  color: [number, number, number]
}

// Flatten an overlay into paint order: white casing under every segment, then
// the colored fills, then the pins on top.
export function routeDrawItems(route: RouteOverlay): RouteDrawItem[] {
  const items: RouteDrawItem[] = []
  for (const s of route.segments) {
    items.push({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, r: s.r + ROUTE_CASING_EXTRA_WORLD, color: ROUTE_WHITE })
  }
  for (const s of route.segments) {
    items.push({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by, r: s.r, color: s.color })
  }
  // Intermediate stops first, so an end pin landing on the same spot covers its
  // dot rather than being punctured by it.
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

/*
 * An arrow glyph as three capsules: a vertical shaft plus two chevron strokes.
 *
 * Capsules rather than a path because RouteDrawItem is the only vocabulary both
 * renderers share — giving them a triangle or an SVG path would mean two new
 * code paths that could drift. Rounded caps are what make the joint at the tip
 * read as a point instead of a notch.
 *
 * Screen y grows downward, so 'up' puts the tip at -halfH.
 */
function pushArrow(
  items: RouteDrawItem[],
  cx: number,
  cy: number,
  direction: 'up' | 'down',
  color: [number, number, number]
): void {
  // +1 draws the glyph pointing down, -1 flips it to point up.
  const sign = direction === 'up' ? -1 : 1
  const tipY = cy + sign * ROUTE_ARROW_HALF_H
  const tailY = cy - sign * ROUTE_ARROW_HALF_H
  const stroke = (ax: number, ay: number, bx: number, by: number) => {
    items.push({ ax, ay, bx, by, r: ROUTE_ARROW_HALF_WIDTH_WORLD, color })
  }
  stroke(cx, tailY, cx, tipY)
  // Barbs land short of the tip by the stroke's own half-width, so the three
  // rounded caps overlap into one point rather than fanning past it.
  const barbY = tipY - sign * ROUTE_ARROW_HALF_W
  stroke(cx - ROUTE_ARROW_HALF_W, barbY, cx, tipY)
  stroke(cx + ROUTE_ARROW_HALF_W, barbY, cx, tipY)
}

/*
 * The artwork's interchange connectors are all built one way: straight runs
 * joined by a rounded corner, never a sharp one. Manggarai's C13 to S11 bar is
 * a 45° diagonal out, a ~61-radius turn, and a 45° diagonal back in, swinging
 * ~69 units off its chord. A walk borrows both numbers so it reads as the same
 * kind of line.
 */
const WALK_BULGE_WORLD = 60
export const WALK_CORNER_RADIUS_WORLD = 60
// Arc samples per corner. Dots are laid by arc length afterwards, so this only
// has to make the curve smooth, not match the dot spacing.
const WALK_CORNER_SAMPLES = 12

/*
 * How far off horizontal, vertical or 45° a walk may be and still count as
 * straight, degrees. Measured over every drawn transfer: 17 of 59 sit under 2°
 * (Sudirman to its halte is 0.01°, Manggarai's KCI to LRT 1.49°), and past the
 * gap at 1.49 → 2.08 they climb steadily, so a walk beyond this is a real angle.
 */
export const WALK_STRAIGHT_TOLERANCE_DEG = 2

// Off the nearest multiple of 45°, degrees, 0..22.5.
export function octilinearDeviationDeg(dx: number, dy: number): number {
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 45
  return Math.min(angle, 45 - angle)
}

/*
 * A walk's path in the schematic's own grammar.
 *
 * Within WALK_STRAIGHT_TOLERANCE_DEG of horizontal, vertical or 45° it is one
 * straight line. Otherwise it is one diagonal, then one straight run: diagonal
 * first, so the walk leaves its station at an angle and comes into the next one
 * square-on, the way the artwork's lines turn into a stop.
 *
 * `bulgeSide` asks a straight, near-axis walk to bulge out instead, the way the
 * artwork draws its interchange connectors: a diagonal out, a straight run
 * alongside, a diagonal back in. The caller decides when (see drawing walks in
 * map-route-overlay.ts); a walk that is not near-axis ignores it, as does one
 * too short to fit a bulge.
 */
export function octilinearPath(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  // Which way to bulge, as a world-axis sign across the walk: +1 is right of a
  // vertical walk and below a horizontal one.
  bulgeSide?: 1 | -1
): Array<[number, number]> {
  const dx = bx - ax
  const dy = by - ay
  if (dx === 0 && dy === 0) return [[ax, ay], [bx, by]]
  const horizontal = Math.abs(dx) > Math.abs(dy)
  // Work in (major, lateral) and map back, so one body covers both orientations.
  const major = horizontal ? dx : dy
  const lateral = horizontal ? dy : dx
  const toWorld = (m: number, l: number): [number, number] =>
    horizontal ? [ax + Math.sign(major) * m, ay + l] : [ax + l, ay + Math.sign(major) * m]
  const length = Math.abs(major)
  const offset = Math.abs(lateral)
  if (octilinearDeviationDeg(dx, dy) >= WALK_STRAIGHT_TOLERANCE_DEG) {
    return [[ax, ay], toWorld(offset, lateral), [bx, by]]
  }
  // Straight. Only a near-axis walk can bulge; a near-45° one stays a chord.
  const nearAxis = offset < length / 2
  const depth = Math.min(WALK_BULGE_WORLD, (length - offset) / 2)
  if (bulgeSide === undefined || !nearAxis || depth < 1) return [[ax, ay], [bx, by]]
  // Built going down (or right) and reversed for the other way, so a walk and
  // its reverse are the same line.
  if (major < 0) return octilinearPath(bx, by, ax, ay, bulgeSide).reverse()
  const back = Math.abs(lateral - bulgeSide * depth)
  const path: Array<[number, number]> = [[ax, ay], toWorld(depth, bulgeSide * depth)]
  if (length - back > depth) path.push(toWorld(length - back, bulgeSide * depth))
  path.push([bx, by])
  return path
}

/*
 * Round every interior corner of a polyline with an arc of the given radius,
 * the way the artwork turns its lines.
 *
 * The radius shrinks where a neighbouring run is too short to hold the full
 * turn: each corner may use at most half of either run, so two corners sharing
 * a run meet in the middle rather than overlapping.
 */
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
    // Arc from where the corner's inbound run stops to where the outbound starts,
    // around a centre one radius off the inbound run, on the inside of the turn.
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

/*
 * Dots evenly spaced along a polyline by arc length, the bend included, so a
 * dot lands wherever the spacing falls rather than always on the corner.
 *
 * Both ends always get a dot: the spacing stretches a little so the pattern
 * lands exactly on each station instead of stopping ragged short of one. A
 * path shorter than one interval still gets its two end dots.
 */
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
  // Tile loads queued but not yet started, and decoded bitmaps waiting for an
  // upload slot. These are what MAX_CONCURRENT_TILE_LOADS and
  // MAX_UPLOADS_PER_FRAME are tuned against: a queue that stays deep through a
  // pinch means the pacing is too tight for the device, one that never fills
  // means it isn't binding. Absent on the 2D renderer, which has no queue.
  queued?: number
  ready?: number
  // Cumulative wall time spent in texImage2D + generateMipmap, in ms. The one
  // main-thread cost the pacing exists to spread out, and the number that
  // settles whether RGB565's halved residency is worth its upload conversion.
  uploadMs?: number
}

// Escape hatch for forcing context loss on demand. Only the WebGL renderer has
// one, and only when the browser exposes WEBGL_lose_context — context loss
// otherwise takes half an hour of real memory pressure to reproduce.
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
  // Hide the base tile pass entirely, leaving overlays (route/corridor
  // geometry, selection, hitboxes) drawing over a blank canvas. Used by
  // `?debug=trace` to isolate traced line geometry from the artwork.
  setSurfaceVisible(visible: boolean): void
  // Which tile set to draw: 'light' is the artwork as drawn.
  setLook(look: ThemeLook): void
  // Tap feedback warped into the next frames (WebGL only; absent means the caller keeps its DOM ripple).
  setSurfaceImpulses?(impulses: SurfaceImpulse[]): void
  // True once the GPU has taken the drawing context away. Every GL call after
  // that point is a silent no-op, so callers must stop drawing and rebuild the
  // renderer rather than carry on against a dead context.
  isContextLost(): boolean
  // Drop every tile's pixels while keeping the renderer usable. Tiles re-request
  // themselves on the next draw and the preview underlay covers the gap.
  releaseTiles(): void
  // True once the preview underlay can be drawn — the earliest frame that
  // contains the map rather than a blank canvas. The card→map morph overlay
  // (components/map-morph.tsx) holds until then. Optional so test doubles and
  // future renderers don't have to care.
  isPreviewReady?(): boolean
  tileStats(): TileStats
  debug?: RendererDebug
  dispose(): void
}

// Signed distance from (px, py) to the boundary of a point's rounded-rect
// shape — negative inside. Standard rounded-box SDF evaluated in the shape's
// local frame (x along the a→b axis, y across it).
export function pointToShapeDistance(px: number, py: number, p: Point): number {
  const abx = p.bx - p.ax
  const aby = p.by - p.ay
  const len = Math.hypot(abx, aby)
  const dirX = len > 0 ? abx / len : 1
  const dirY = len > 0 ? aby / len : 0
  const relX = px - (p.ax + p.bx) / 2
  const relY = py - (p.ay + p.by) / 2
  const cr = pointCornerRadius(p)
  // Local coords, folded into the first quadrant; box shrunk by cr.
  const qx = Math.abs(relX * dirX + relY * dirY) - (len / 2 + p.r - cr)
  const qy = Math.abs(relX * -dirY + relY * dirX) - (p.r - cr)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - cr
}

// Kind-agnostic nearest-shape hit-test: returns the closest hit point
// regardless of whether it's a station or a hub. Used by author mode, where
// every point (including hub regions) must be selectable for editing.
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

// Hub tap targets are authored as points whose id starts with `HUB-` (mirroring
// hubs.id, e.g. `HUB-DKA`). Station points use `OPERATOR-CODE`.
// Deliberately tests `id`, not `pointStationId`: what a point *is* (hub region
// vs station pill) is a property of the shape, not of the station it opens.
export function isHubPoint(p: Point): boolean {
  return p.id.startsWith('HUB-')
}

// Label tap targets are authored as points whose id is `LBL-` + the id of the
// point they name, so the drawn station NAME is tappable as well as its marker.
// Tested on `id` for the same reason as isHubPoint: this is what the shape IS,
// not which station it opens — `station` carries that, exactly as for a halte
// drawn twice.
export function isLabelPoint(p: Point): boolean {
  return p.id.startsWith('LBL-')
}

/*
 * The marker a label stands in for: the drawn dot of the station it names.
 *
 * A tap on a name has to spotlight and fly to the MARKER, not the text. The
 * station is where the dot is — a label can sit hundreds of world units away
 * from it — so haloing the words would point the camera at the wrong place and
 * leave the station itself unmarked.
 *
 * Nearest wins because a halte can be drawn twice (Flyover Jatinegara and
 * Tanjung Priok each have a second shape carrying the `-b` suffix): the label
 * belongs to whichever of them it was extracted beside.
 *
 * Returns the label itself if no marker resolves, so a tap still does
 * something rather than silently dropping.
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

/*
 * The label naming a marker: the mirror of labelAnchorPoint.
 *
 * The selection cutout clears the station's NAME alongside its dot, because a
 * node held at full strength while the words naming it go pale is half a
 * selection — the name is how a rider confirms they tapped the right thing.
 *
 * Nearest wins for the same two reasons as labelAnchorPoint, from the other
 * side: a halte can be drawn twice (the `-b` shapes), and two stations carry
 * more than one label, so identity alone does not pick a single shape.
 *
 * Returns null rather than a fallback, unlike labelAnchorPoint: a missing name
 * means the cutout is just the marker, which is the pre-existing behaviour and
 * perfectly fine. Five points have no label drawn on the map at all.
 */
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

/*
 * Runtime tap hit-test, resolved in tiers: station, then hub, then label. A
 * closer shape in a lower tier never wins.
 *
 * Station over hub: a hub region and its member pills overlap, so a tap on a
 * member pill must open that station, while a tap in the gap between members
 * (inside the authored hub region, outside every pill) opens the hub.
 *
 * Both over label: a label is much the largest shape on the map — a name is
 * ~13x the area of its dot — and it routinely covers markers and hub regions
 * belonging to OTHER stations. Ranking by distance alone would let a name
 * swallow the very pills drawn on top of it, so the precise target wins
 * wherever the two overlap and the name is what catches everything else.
 */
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
  // Context-loss recovery passes false. A device that just had its GPU context
  // taken away must not be handed the 2D renderer, which keeps the same tiles
  // as ImageBitmaps and would trade a GPU-memory problem for a CPU-memory one.
  allowCanvas2DFallback?: boolean
  // Absolute cap on resident tile bytes for this device. The per-frame budget
  // is derived from the visible working set and clamped to this; see
  // tileBudgetBytes and the PHONE/DESKTOP ceilings below.
  tileBudgetCeilingBytes?: number
  look?: ThemeLook
}

export function createRenderer(
  canvas: HTMLCanvasElement,
  manifest: Manifest,
  baseUrl: string,
  onDirty: () => void,
  opts: CreateRendererOptions = {}
): Renderer {
  try {
    return createWebGLRenderer(canvas, manifest, baseUrl, onDirty, opts.tileBudgetCeilingBytes, opts.look)
  } catch (e) {
    if (opts.allowCanvas2DFallback === false) throw e
    console.warn('WebGL2 unavailable, falling back to 2D canvas', e)
    return createCanvas2DRenderer(canvas, manifest, baseUrl, onDirty, opts.look)
  }
}

// Ceiling on the device pixel ratio the map is rendered at.
//
// A 3x phone draws 2.25x the fragments of a 2x one for detail that the artwork
// — flat fills and text, already antialiased into the tiles — does not carry.
// The clamp also feeds pickTier, whose target is scale * dpr: at dpr 2 the band
// scale 0.333-0.5 resolves to tier 1 instead of tier 2, which is a 4x drop in
// per-tile memory (10.7 MB -> 2.67 MB) across a slice of the zoom range the map
// actually sits in.
//
// Callers must clamp consistently: resize() sets the canvas backing size while
// draw() computes gl.viewport() independently, and the two have to agree.
export const MAX_RENDER_DPR = 2

export function renderDpr(raw: number | undefined): number {
  const dpr = typeof raw === 'number' && raw > 0 && Number.isFinite(raw) ? raw : 1
  return Math.min(MAX_RENDER_DPR, dpr)
}

export function pickTier(scale: number, dpr: number, currentTier: Tier, maxTier: Tier = MAX_TIER): Tier {
  const target = scale * dpr
  const cap = Math.min(MAX_TIER, maxTier)
  // Round the required texel:pixel ratio up to a power of two, then clamp into
  // [MIN_TIER, cap]. Flooring at MIN_TIER rather than 1 admits the half-res
  // tier: below the preview handoff `target` runs ~0.14-0.45, which a full-size
  // texture would serve minified up to 7x.
  const raw = Math.min(cap, Math.max(MIN_TIER, 2 ** Math.ceil(Math.log2(Math.max(target, MIN_TIER)))))
  // Hysteresis: don't upgrade until comfortably past the boundary, so a pinch
  // that hovers on the threshold doesn't thrash between tiers.
  if (raw > currentTier && target <= currentTier * 1.1) return currentTier
  return raw as Tier
}

export function tileKey(r: number, c: number): string {
  return `${r}-${c}`
}

// How much pan-back history to keep beyond what is currently on screen. One
// extra screen: enough that reversing a pan is instant, far short of caching
// the whole grid (which at tier 2 on an 8x8 map is ~683 MB and is what got a
// context killed).
const BUDGET_HEADROOM = 2

export interface TileBudgetArgs {
  // Tiles in the current frame's visible span.
  visibleTiles: number
  // GPU bytes one tile costs at the current tier, mipmaps included.
  tileBytes: number
  // Absolute cap for this device, from the caller's device policy.
  ceilingBytes: number
  // navigator.deviceMemory, in GB, where the browser reports it.
  deviceMemoryGb?: number
}

// Resident-tile budget for the current frame.
//
// Derive it from the visible set, never a flat constant. Eviction refuses to
// drop on-screen tiles, so a budget below the working set is not a tighter
// policy — it is a sweep that runs, finds nothing droppable and overshoots
// silently. The floor keeps the number agreeing with that invariant.
export function tileBudgetBytes(args: TileBudgetArgs): number {
  const workingSet = Math.max(0, args.visibleTiles) * Math.max(0, args.tileBytes)
  let ceiling = args.ceilingBytes
  // deviceMemory may only tighten. It is a weak signal — absent on iOS, capped
  // at 8, quantised to a handful of values — so letting it *raise* the ceiling
  // would be inventing headroom from a number that cannot support it.
  if ((args.deviceMemoryGb ?? Infinity) <= 4) {
    ceiling = Math.min(ceiling, LOW_MEMORY_CEILING_BYTES)
  }
  return Math.max(workingSet, Math.min(ceiling, workingSet * BUDGET_HEADROOM))
}

const MB = 1024 * 1024

// Device ceilings, chosen against what each class can actually have on screen.
//
// A phone caps at tier 2, where the post-DPR-clamp worst case is ~6 visible
// tiles at 10.7 MB — ~64 MB — so 128 MB is one to two screens of history.
//
// Desktop reaches tier 4, which is not pre-rasterized: those tiles come from
// the runtime SVG path, keep their transparent background and so upload as
// RGBA at ~85 MB each. Four of them visible is ~341 MB, which the old flat
// 192 MB silently overshot rather than enforced.
export const PHONE_TILE_BUDGET_CEILING_BYTES = 128 * MB
export const DESKTOP_TILE_BUDGET_CEILING_BYTES = 640 * MB
export const LOW_MEMORY_CEILING_BYTES = 128 * MB
