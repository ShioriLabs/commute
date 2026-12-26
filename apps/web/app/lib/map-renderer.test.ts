import { describe, expect, it } from 'vitest'
import {
  DESKTOP_TILE_BUDGET_CEILING_BYTES,
  dotPolyline,
  LOW_MEMORY_CEILING_BYTES,
  MAX_RENDER_DPR,
  MAX_TIER,
  octilinearPath,
  roundCorners,
  PHONE_TILE_BUDGET_CEILING_BYTES,
  pickTier,
  renderDpr,
  ROUTE_CASING_EXTRA_WORLD,
  ROUTE_PIN_RADIUS_WORLD,
  routeDrawItems,
  tileBudgetBytes,
  hitTest,
  labelAnchorPoint,
  mapTreatment,
  markerLabelPoint,
  pointToShapeDistance,
  ringOffsetWorld,
  ROUTE_DESATURATE_MAX,
  ROUTE_FADE_MAX,
  SELECTION_DESATURATE_MAX,
  SELECTION_FADE_MAX,
  SPOTLIGHT_FEATHER_WORLD,
  RING_MAX_OFFSET_WORLD,
  RING_REST_OFFSET_WORLD,
  type Point,
  type RouteOverlay,
  type SelectionOverlay,
  type Tier
} from './map-renderer'

// One tier is four times the memory.

describe('pickTier', () => {
  it('serves the zoomed-out band from the half-res tier', () => {
    // The current tier is 2, so hysteresis can't hide a mistake.
    for (const target of [0.142, 0.2, 0.284, 0.4, 0.454]) {
      expect(pickTier(target / 3, 3, 2)).toBe(0.5)
    }
  })

  it('promotes to tier 1 once half-res would be under-sampled', () => {
    // Beyond 0.5, that tier is too coarse.
    expect(pickTier(0.6 / 3, 3, 0.5)).toBe(1)
    expect(pickTier(1 / 3, 3, 0.5)).toBe(1)
  })

  it('promotes to tier 2 past 1:1', () => {
    expect(pickTier(1.5 / 3, 3, 1)).toBe(2)
    expect(pickTier(2 / 3, 3, 1)).toBe(2)
  })

  it('never returns a tier below the half-res floor, however far out the view is', () => {
    // Nothing is below 0.5. The number itself, not MIN_TIER.
    for (const target of [0.11, 0.05, 0.001]) {
      expect(pickTier(target / 3, 3, 2)).toBe(0.5)
    }
  })

  it('honours the maxTier cap', () => {
    // Small screens stop at 2, Canvas2D at 1.
    expect(pickTier(4 / 3, 3, 1, 2)).toBe(2)
    expect(pickTier(4 / 3, 3, 1, 1)).toBe(1)
    expect(pickTier(4 / 3, 3, 1, MAX_TIER)).toBe(4)
  })

  it('holds the current tier just past a boundary rather than flapping', () => {
    // Never flip back and forth at the edge.
    expect(pickTier(1.05 / 3, 3, 1)).toBe(1)
    // Past it, so upgrade.
    expect(pickTier(1.5 / 3, 3, 1)).toBe(2)
  })

  it('downgrades immediately when zooming back out', () => {
    // Always downgrade at once.
    expect(pickTier(0.2 / 3, 3, 2)).toBe(0.5)
    expect(pickTier(0.8 / 3, 3, 2)).toBe(1)
  })

  it('only ever returns a declared tier', () => {
    const allowed: Tier[] = [0.5, 1, 2, 4]
    for (let t = 0.01; t < 8; t += 0.01) {
      expect(allowed).toContain(pickTier(t / 3, 3, 1, MAX_TIER))
    }
  })
})

describe('tileBudgetBytes', () => {
  const TIER2_TILE = Math.round(2378 * 1682 * 2 * (4 / 3)) // ~10.7 MB, RGB565 + mips

  it('never falls below what is currently on screen', () => {
    // Never below what is on screen.
    const budget = tileBudgetBytes({
      visibleTiles: 8,
      tileBytes: TIER2_TILE,
      ceilingBytes: 16 * 1024 * 1024
    })
    expect(budget).toBe(8 * TIER2_TILE)
  })

  it('keeps about one extra screen of pan-back history', () => {
    const budget = tileBudgetBytes({
      visibleTiles: 6,
      tileBytes: TIER2_TILE,
      ceilingBytes: PHONE_TILE_BUDGET_CEILING_BYTES
    })
    expect(budget).toBe(12 * TIER2_TILE)
    expect(budget).toBeLessThan(PHONE_TILE_BUDGET_CEILING_BYTES)
  })

  it('clamps to the device ceiling', () => {
    const budget = tileBudgetBytes({
      visibleTiles: 8,
      tileBytes: TIER2_TILE,
      ceilingBytes: PHONE_TILE_BUDGET_CEILING_BYTES
    })
    expect(budget).toBe(PHONE_TILE_BUDGET_CEILING_BYTES)
  })

  it('lets deviceMemory tighten the ceiling but never raise it', () => {
    const args = { visibleTiles: 8, tileBytes: TIER2_TILE }
    const lowRam = tileBudgetBytes({
      ...args,
      ceilingBytes: DESKTOP_TILE_BUDGET_CEILING_BYTES,
      deviceMemoryGb: 4
    })
    expect(lowRam).toBe(LOW_MEMORY_CEILING_BYTES)

    // deviceMemory is unreliable, so it never raises a phone's limit.
    const plentyOfRam = tileBudgetBytes({
      ...args,
      ceilingBytes: PHONE_TILE_BUDGET_CEILING_BYTES,
      deviceMemoryGb: 8
    })
    expect(plentyOfRam).toBe(PHONE_TILE_BUDGET_CEILING_BYTES)
  })

  it('gives a tier-4 desktop working set room the old flat cap did not', () => {
    // Tier 4 is RGBA, about 85 MB each.
    const tier4Tile = Math.round(4757 * 3363 * 4 * (4 / 3))
    const budget = tileBudgetBytes({
      visibleTiles: 4,
      tileBytes: tier4Tile,
      ceilingBytes: DESKTOP_TILE_BUDGET_CEILING_BYTES
    })
    expect(budget).toBeGreaterThanOrEqual(4 * tier4Tile)
    expect(budget).toBeLessThanOrEqual(DESKTOP_TILE_BUDGET_CEILING_BYTES)
  })
})

describe('renderDpr', () => {
  it('caps above the ceiling and passes lower ratios through', () => {
    expect(renderDpr(1)).toBe(1)
    expect(renderDpr(1.5)).toBe(1.5)
    expect(renderDpr(2)).toBe(2)
    expect(renderDpr(2.625)).toBe(MAX_RENDER_DPR)
    expect(renderDpr(3)).toBe(MAX_RENDER_DPR)
    expect(renderDpr(4)).toBe(MAX_RENDER_DPR)
  })

  it('falls back to 1 for values a browser should never report', () => {
    // It sizes the canvas, so never 0 or NaN.
    expect(renderDpr(0)).toBe(1)
    expect(renderDpr(-2)).toBe(1)
    expect(renderDpr(NaN)).toBe(1)
    // Same as NaN.
    expect(renderDpr(Infinity)).toBe(1)
    expect(renderDpr(undefined)).toBe(1)
  })

  it('drops the 0.333-0.5 scale band from tier 2 to tier 1', () => {
    // Tier 2 at dpr 3, tier 1 once clamped.
    expect(pickTier(0.4, 3, 2, 2)).toBe(2)
    expect(pickTier(0.4, renderDpr(3), 2, 2)).toBe(1)
  })
})

// One 45° part, then straight, with even dots.

describe('octilinearPath', () => {
  it('goes diagonal first, then straight, at a real angle', () => {
    expect(octilinearPath(0, 0, 200, 60)).toEqual([[0, 0], [60, 60], [200, 60]])
    expect(octilinearPath(0, 0, -70, -190)).toEqual([[0, 0], [-70, -70], [-70, -190]])
    // 4.9° is more than the tolerance, so it bends.
    expect(octilinearPath(0, 0, -18, 209)).toEqual([[0, 0], [-18, 18], [-18, 209]])
  })

  it('draws a walk within 2° of an octilinear direction as one straight line', () => {
    expect(octilinearPath(0, 0, 200, 0)).toEqual([[0, 0], [200, 0]])
    expect(octilinearPath(0, 0, 5, 200)).toEqual([[0, 0], [5, 200]])
    expect(octilinearPath(0, 0, 50, -50)).toEqual([[0, 0], [50, -50]])
    expect(octilinearPath(0, 0, 100, 103)).toEqual([[0, 0], [100, 103]])
  })

  it('bulges a straight near-axis walk to the side asked for', () => {
    expect(octilinearPath(0, 0, 200, 0, 1)).toEqual([[0, 0], [60, 60], [140, 60], [200, 0]])
    expect(octilinearPath(0, 0, 0, 200, 1)).toEqual([[0, 0], [60, 60], [60, 140], [0, 200]])
    const path = octilinearPath(0, 0, -5, 200, -1)
    expect(path).toEqual([[0, 0], [-60, 60], [-60, 145], [-5, 200]])
    for (let i = 1; i < path.length; i++) {
      const ddx = Math.abs(path[i][0] - path[i - 1][0])
      const ddy = Math.abs(path[i][1] - path[i - 1][1])
      expect(ddx === 0 || ddy === 0 || ddx === ddy).toBe(true)
    }
  })

  it('never bulges a bent or near-45° walk', () => {
    expect(octilinearPath(0, 0, 200, 60, 1)).toEqual([[0, 0], [60, 60], [200, 60]])
    expect(octilinearPath(0, 0, 100, 103, 1)).toEqual([[0, 0], [100, 103]])
  })

  it('bulges the same way in both directions', () => {
    const forward = octilinearPath(0, 0, -5, 200, -1)
    expect(octilinearPath(-5, 200, 0, 0, -1)).toEqual([...forward].reverse())
    const across = octilinearPath(0, 0, 200, 5, 1)
    expect(octilinearPath(200, 5, 0, 0, 1)).toEqual([...across].reverse())
  })

  it('shrinks the bulge to fit a short walk', () => {
    expect(octilinearPath(0, 0, 30, 0, 1)).toEqual([[0, 0], [15, 15], [30, 0]])
  })
})

describe('roundCorners', () => {
  it('leaves a straight path alone', () => {
    expect(roundCorners([[0, 0], [100, 0]], 60)).toEqual([[0, 0], [100, 0]])
  })

  it('replaces a corner with an arc of the given radius, tangent to both runs', () => {
    // From (80, 0) to (100, 20), around (80, 20).
    const out = roundCorners([[0, 0], [100, 0], [100, 100]], 20)
    expect(out[0]).toEqual([0, 0])
    expect(out[out.length - 1]).toEqual([100, 100])
    const arc = out.slice(1, -1)
    expect(arc[0][0]).toBeCloseTo(80)
    expect(arc[0][1]).toBeCloseTo(0)
    expect(arc[arc.length - 1][0]).toBeCloseTo(100)
    expect(arc[arc.length - 1][1]).toBeCloseTo(20)
    for (const [x, y] of arc) expect(Math.hypot(x - 80, y - 20)).toBeCloseTo(20)
  })

  it('shrinks the radius to fit a short run', () => {
    // The corner may use only half of each side.
    const out = roundCorners([[0, 0], [10, 0], [10, 10]], 60)
    const arc = out.slice(1, -1)
    expect(arc[0][0]).toBeCloseTo(5)
    expect(arc[arc.length - 1][1]).toBeCloseTo(5)
  })
})

describe('dotPolyline', () => {
  it('returns nothing for a zero-length path', () => {
    expect(dotPolyline([[5, 5], [5, 5]], 10)).toEqual([])
  })

  it('puts a dot on both ends even when shorter than one interval', () => {
    expect(dotPolyline([[0, 0], [4, 0]], 10)).toEqual([{ x: 0, y: 0 }, { x: 4, y: 0 }])
  })

  it('stretches the spacing to land exactly on both ends', () => {
    const dots = dotPolyline([[0, 0], [105, 0]], 10)
    expect(dots).toHaveLength(12) // round(10.5) = 11 intervals
    expect(dots[0]).toEqual({ x: 0, y: 0 })
    expect(dots[dots.length - 1].x).toBeCloseTo(105)
    for (let i = 1; i < dots.length; i++) expect(dots[i].x - dots[i - 1].x).toBeCloseTo(105 / 11)
  })

  it('spaces dots by arc length across a bend', () => {
    // The corner is at s=10.
    const dots = dotPolyline([[0, 0], [10, 0], [10, 10]], 5)
    expect(dots).toHaveLength(5)
    expect(dots[2].x).toBeCloseTo(10)
    expect(dots[2].y).toBeCloseTo(0)
    expect(dots[3].x).toBeCloseTo(10)
    expect(dots[3].y).toBeCloseTo(5)
  })
})

// One list for both renderers.

describe('routeDrawItems', () => {
  const lastIndexWhere = (items: ReturnType<typeof routeDrawItems>, pred: (item: ReturnType<typeof routeDrawItems>[number]) => boolean) => {
    for (let i = items.length - 1; i >= 0; i--) {
      if (pred(items[i])) return i
    }
    return -1
  }

  const overlay: RouteOverlay = {
    segments: [
      { ax: 0, ay: 0, bx: 100, by: 0, r: 7, color: [1, 0, 0], kind: 'ride' },
      { ax: 100, ay: 0, bx: 200, by: 0, r: 7, color: [0, 0, 1], kind: 'ride' }
    ],
    pins: [
      { x: 0, y: 0, kind: 'origin' },
      { x: 200, y: 0, kind: 'destination' }
    ]
  }

  it('paints casing for every segment before any color fill', () => {
    const items = routeDrawItems(overlay)
    const lastCasing = lastIndexWhere(items, i => i.r === 7 + ROUTE_CASING_EXTRA_WORLD)
    const firstColor = items.findIndex(i => i.color[0] === 1 && i.color[1] === 0)
    expect(lastCasing).toBeGreaterThanOrEqual(1)
    expect(firstColor).toBeGreaterThan(lastCasing)
  })

  it('paints pins last, as discs on the pin centroid', () => {
    const items = routeDrawItems(overlay)
    const discs = items.filter(i => i.ax === i.bx && i.ay === i.by)
    expect(discs.length).toBeGreaterThanOrEqual(4) // ≥ disc + inner per pin
    /** By the route's width, since the arrows are capsules too. */
    const lastSegment = lastIndexWhere(items, i => i.r === 7 || i.r === 7 + ROUTE_CASING_EXTRA_WORLD)
    expect(items.indexOf(discs[0])).toBeGreaterThan(lastSegment)
    expect(discs.every(i => i.ax === 0 || i.ax === 200)).toBe(true)
  })

  // Up at the start, down at the end. y grows downward.
  it('points the origin arrow up and the destination arrow down', () => {
    const items = routeDrawItems(overlay)
    const glyphAt = (x: number) => items.filter(i => i.ax !== i.bx || i.ay !== i.by).filter(i => Math.abs(i.ax - x) <= 12 && Math.abs(i.bx - x) <= 12)

    const originGlyph = glyphAt(0)
    const destGlyph = glyphAt(200)
    expect(originGlyph).toHaveLength(3) // shaft + two barbs
    expect(destGlyph).toHaveLength(3)

    /** The shaft is vertical; the barbs meet at its tip. */
    const tipY = (glyph: typeof items, dir: 'up' | 'down') =>
      dir === 'up' ? Math.min(...glyph.flatMap(i => [i.ay, i.by])) : Math.max(...glyph.flatMap(i => [i.ay, i.by]))
    // Both barbs end at the tip.
    const originTip = tipY(originGlyph, 'up')
    expect(originGlyph.filter(i => i.ay === originTip || i.by === originTip)).toHaveLength(3)
    const destTip = tipY(destGlyph, 'down')
    expect(destGlyph.filter(i => i.ay === destTip || i.by === destTip)).toHaveLength(3)

    // Mirrored, not the same.
    expect(originTip - 0).toBeLessThan(0)
    expect(destTip - 0).toBeGreaterThan(0)
  })

  it('keeps the pin footprint inside the bbox margin the model promises', () => {
    // The camera only allows for the pin's radius.
    const margin = ROUTE_PIN_RADIUS_WORLD + ROUTE_CASING_EXTRA_WORLD
    for (const item of routeDrawItems(overlay)) {
      for (const [x, y] of [[item.ax, item.ay], [item.bx, item.by]] as const) {
        const nearOrigin = Math.hypot(x - 0, y - 0) <= margin
        const nearDest = Math.hypot(x - 200, y - 0) <= margin
        // Skip the route itself.
        if (!nearOrigin && !nearDest) continue
        const cx = nearOrigin ? 0 : 200
        expect(Math.hypot(x - cx, y - 0) + item.r).toBeLessThanOrEqual(margin)
      }
    }
  })
})

// Station, then hub, then label, whatever is closer.
describe('hitTest', () => {
  const dot = (id: string, x: number, y: number, r = 12): Point =>
    ({ id, ax: x, ay: y, bx: x, by: y, r })

  it('prefers a station pill over the hub region containing it', () => {
    // Only the gaps between stations open the hub.
    const hub: Point = { id: 'HUB-DKA', ax: 0, ay: 0, bx: 100, by: 0, r: 60 }
    const station = dot('KCI-SUD', 50, 0)
    const hit = hitTest(50, 0, [hub, station], 0)
    expect(hit).toEqual({ kind: 'station', point: station })
  })

  it('still opens the hub in the gap between its members', () => {
    const hub: Point = { id: 'HUB-DKA', ax: 0, ay: 0, bx: 100, by: 0, r: 60 }
    const station = dot('KCI-SUD', 0, 0)
    const hit = hitTest(95, 0, [hub, station], 0)
    expect(hit).toEqual({ kind: 'hub', point: hub })
  })

  it('prefers a station pill over a label covering it', () => {
    // A name can cover other stations, so markers win.
    const label: Point = { id: 'LBL-KCI-SUD', station: 'KCI-SUD', ax: 0, ay: 0, bx: 200, by: 0, r: 40 }
    const other = dot('KCI-SUDB', 100, 0)
    const hit = hitTest(100, 0, [label, other], 0)
    expect(hit).toEqual({ kind: 'station', point: other })
  })

  it('prefers a hub region over a label covering it', () => {
    const label: Point = { id: 'LBL-KCI-SUD', station: 'KCI-SUD', ax: 0, ay: 0, bx: 200, by: 0, r: 40 }
    const hub: Point = { id: 'HUB-DKA', ax: 100, ay: 0, bx: 100, by: 0, r: 20 }
    const hit = hitTest(100, 0, [label, hub], 0)
    expect(hit).toEqual({ kind: 'hub', point: hub })
  })

  it('opens the label where nothing more precise is under the tap', () => {
    const label: Point = { id: 'LBL-KCI-SUD', station: 'KCI-SUD', ax: 0, ay: 0, bx: 200, by: 0, r: 40 }
    const far = dot('KCI-SUDB', 900, 900)
    const hit = hitTest(20, 0, [label, far], 0)
    expect(hit).toEqual({ kind: 'label', point: label })
  })

  it('returns null when the tap misses everything', () => {
    expect(hitTest(900, 900, [dot('KCI-SUD', 0, 0)], 0)).toBeNull()
  })
})

describe('labelAnchorPoint', () => {
  const dot = (id: string, x: number, y: number, station?: string): Point =>
    ({ id, station, ax: x, ay: y, bx: x, by: y, r: 12 })

  const label = (station: string, x: number, y: number): Point =>
    ({ id: `LBL-${station}`, station, ax: x - 60, ay: y, bx: x + 60, by: y, r: 20 })

  it('resolves a label to the marker it names', () => {
    // The name can be far from its marker.
    const marker = dot('KCI-SUD', 500, 500)
    const other = dot('KCI-SUDB', 10, 10)
    expect(labelAnchorPoint(label('KCI-SUD', 0, 0), [marker, other])).toBe(marker)
  })

  it('picks the nearest marker when a halte is drawn twice', () => {
    // Take the marker nearest the label.
    const near = dot('TJ-H00037C', 40, 0)
    const far = dot('TJ-H00037C-b', 900, 0, 'TJ-H00037C')
    expect(labelAnchorPoint(label('TJ-H00037C', 0, 0), [far, near])).toBe(near)
  })

  it('ignores hub regions and other labels', () => {
    // Never a hub or another label.
    const marker = dot('KCI-SUD', 300, 0)
    const hub: Point = { id: 'HUB-DKA', station: 'KCI-SUD', ax: 0, ay: 0, bx: 0, by: 0, r: 50 }
    const twin = label('KCI-SUD', 5, 0)
    expect(labelAnchorPoint(label('KCI-SUD', 0, 0), [hub, twin, marker])).toBe(marker)
  })

  it('falls back to the label when its station has no marker', () => {
    // Better than nothing.
    const lbl = label('KCI-SUD', 0, 0)
    expect(labelAnchorPoint(lbl, [dot('KCI-OTHER', 10, 10)])).toBe(lbl)
  })
})

// A route and a selection use the larger fade, never the sum.
describe('mapTreatment', () => {
  const sel = (fadeAlpha: number): SelectionOverlay => ({
    ax: 100, ay: 100, bx: 100, by: 100, r: 20, cr: 20,
    color: [1, 0, 0], fadeAlpha, ringProgress: 1
  })
  const routeFrame = (fade: number, desaturate: number) => ({
    alpha: 1, scrimAlpha: 0, desaturate, fade
  })

  it('leaves the map alone with neither a selection nor a route', () => {
    const t = mapTreatment(null, null)
    expect(t.fade).toBe(0)
    expect(t.desaturate).toBe(0)
    // 0 turns the hole off.
    expect(t.feather).toBe(0)
    expect(t.cuts).toHaveLength(0)
  })

  it('fades for a selection alone, and punches a cutout at its shape', () => {
    const t = mapTreatment(sel(SELECTION_FADE_MAX), null)
    expect(t.fade).toBe(SELECTION_FADE_MAX)
    expect(t.desaturate).toBeCloseTo(SELECTION_DESATURATE_MAX)
    expect(t.feather).toBe(SPOTLIGHT_FEATHER_WORLD)
    expect(t.cuts).toHaveLength(1)
    expect(t.cuts[0].ax).toBe(100)
    expect(t.cuts[0].r).toBe(20)
  })

  it('keeps fade and desaturate in proportion mid-animation', () => {
    // It follows the fade.
    const t = mapTreatment(sel(SELECTION_FADE_MAX / 2), null)
    expect(t.desaturate).toBeCloseTo(SELECTION_DESATURATE_MAX / 2)
  })

  it('fades once, not twice, when a selection lands on a shown route', () => {
    // Never add them up, or the page turns white.
    const t = mapTreatment(sel(SELECTION_FADE_MAX), routeFrame(ROUTE_FADE_MAX, ROUTE_DESATURATE_MAX))
    expect(t.fade).toBe(Math.max(ROUTE_FADE_MAX, SELECTION_FADE_MAX))
    expect(t.fade).toBeLessThanOrEqual(1)
    expect(t.desaturate).toBeLessThanOrEqual(1)
  })

  it('still cuts a hole for the selection while a route is drawn', () => {
    const t = mapTreatment(sel(SELECTION_FADE_MAX), routeFrame(ROUTE_FADE_MAX, ROUTE_DESATURATE_MAX))
    expect(t.feather).toBe(SPOTLIGHT_FEATHER_WORLD)
    expect(t.cuts).toHaveLength(1)
  })

  it('cuts no hole for a route on its own', () => {
    // The route is drawn on top, so no hole is needed.
    const t = mapTreatment(null, routeFrame(ROUTE_FADE_MAX, ROUTE_DESATURATE_MAX))
    expect(t.fade).toBe(ROUTE_FADE_MAX)
    expect(t.feather).toBe(0)
    expect(t.cuts).toHaveLength(0)
  })

  it('drops the cutout once the selection has faded out', () => {
    // At 0, it must not leave a hole.
    const t = mapTreatment(sel(0), routeFrame(ROUTE_FADE_MAX, ROUTE_DESATURATE_MAX))
    expect(t.feather).toBe(0)
    expect(t.cuts).toHaveLength(0)
  })

  // `alpha` is the route, `fade` the map. They start at different times.
  it('takes the map-wide fade from the frame, not from the overlay alpha', () => {
    // Pins only, so the map stays as it is.
    const pinsOnly = mapTreatment(null, { alpha: 1, scrimAlpha: 0, desaturate: 0, fade: 0 })
    expect(pinsOnly.fade).toBe(0)
    expect(pinsOnly.desaturate).toBe(0)

    // The map can still be fading when the route is gone.
    const dimOutliving = mapTreatment(null, {
      alpha: 0, scrimAlpha: 0,
      desaturate: ROUTE_DESATURATE_MAX / 2, fade: ROUTE_FADE_MAX / 2
    })
    expect(dimOutliving.fade).toBeCloseTo(ROUTE_FADE_MAX / 2)
    expect(dimOutliving.desaturate).toBeCloseTo(ROUTE_DESATURATE_MAX / 2)
  })

  it('carries a route fade mid-ramp rather than rounding it to on or off', () => {
    // Values in between must reach the renderers.
    const t = mapTreatment(null, routeFrame(ROUTE_FADE_MAX * 0.25, ROUTE_DESATURATE_MAX * 0.25))
    expect(t.fade).toBeCloseTo(ROUTE_FADE_MAX * 0.25)
    expect(t.desaturate).toBeCloseTo(ROUTE_DESATURATE_MAX * 0.25)
  })

  // The holes follow the fade, or they appear at once.
  const isoShape = { ax: 0, ay: 0, bx: 400, by: 0, r: 20, cr: 6 }
  const iso = (fadeAlpha: number, openProgress = 1) => ({
    shapes: [isoShape], fadeAlpha, openProgress
  })

  it('fades the isolate cutout in rather than showing it whole', () => {
    // openProgress, not fadeAlpha, which can start full.
    const early = mapTreatment(null, null, iso(SELECTION_FADE_MAX, 0.01))
    expect(early.cuts).toHaveLength(1)
    expect(early.cuts[0].alpha).toBeCloseTo(0.01)
  })

  it('never scales the geometry — a corridor fades, it does not thin', () => {
    // Always at full width.
    for (const pr of [0.01, 0.5, 1]) {
      const c = mapTreatment(null, null, iso(SELECTION_FADE_MAX, pr)).cuts[0]
      expect(c.r).toBe(isoShape.r)
      expect(c.cr).toBe(isoShape.cr)
    }
  })

  it('raises the isolate alpha monotonically with its open progress', () => {
    const alphas = [0.2, 0.5, 0.8, 1].map(
      pr => mapTreatment(null, null, iso(SELECTION_FADE_MAX, pr)).cuts[0].alpha ?? 1
    )
    for (let i = 1; i < alphas.length; i++) {
      expect(alphas[i]).toBeGreaterThan(alphas[i - 1])
    }
  })

  it('starts transparent even when the fade starts at full strength', () => {
    // The map is already faded, so only the alpha moves.
    const t = mapTreatment(sel(SELECTION_FADE_MAX), null, iso(SELECTION_FADE_MAX, 0))
    const line = t.cuts.find(c => c.bx === 400)
    expect(line?.alpha).toBe(0)
  })

  it('reaches full strength once the isolate is fully in', () => {
    const t = mapTreatment(null, null, iso(SELECTION_FADE_MAX, 1))
    expect(t.cuts[0].alpha).toBeCloseTo(1)
    expect(t.cuts[0].ax).toBe(isoShape.ax)
    expect(t.cuts[0].bx).toBe(isoShape.bx)
  })

  it('still drops the isolate entirely at zero fade', () => {
    expect(mapTreatment(null, null, iso(0)).cuts).toHaveLength(0)
  })

  // One closes while the other opens. A shared stop stays lit.
  const outShape = { ax: 0, ay: 200, bx: 400, by: 200, r: 20, cr: 6 }

  it('draws the outgoing line alongside the incoming one', () => {
    const t = mapTreatment(null, null, {
      shapes: [isoShape], fadeAlpha: SELECTION_FADE_MAX, openProgress: 0.3,
      closing: { shapes: [outShape], openProgress: 0.7 }
    })
    expect(t.cuts).toHaveLength(2)
  })

  it('fades the outgoing line down as the incoming one comes up', () => {
    const at = (openProgress: number, closingProgress: number) => mapTreatment(null, null, {
      shapes: [isoShape], fadeAlpha: SELECTION_FADE_MAX, openProgress,
      closing: { shapes: [outShape], openProgress: closingProgress }
    })
    const early = at(0.2, 0.8)
    const late = at(0.8, 0.2)
    const incoming = (t: ReturnType<typeof at>) => t.cuts.find(c => c.ay === 0)!.alpha ?? 1
    const outgoing = (t: ReturnType<typeof at>) => t.cuts.find(c => c.ay === 200)!.alpha ?? 1
    expect(incoming(late)).toBeGreaterThan(incoming(early))
    expect(outgoing(late)).toBeLessThan(outgoing(early))
    // Always at full width.
    expect(late.cuts.every(c => c.r === 20)).toBe(true)
  })

  it('drops the outgoing line once it has closed', () => {
    const t = mapTreatment(null, null, {
      shapes: [isoShape], fadeAlpha: SELECTION_FADE_MAX, openProgress: 1,
      closing: { shapes: [outShape], openProgress: 0 }
    })
    expect(t.cuts).toHaveLength(1)
    expect(t.cuts[0].ay).toBe(0)
  })

  it('needs no closing set for a plain isolate', () => {
    expect(mapTreatment(null, null, iso(SELECTION_FADE_MAX, 1)).cuts).toHaveLength(1)
  })

  it('keeps a selection cutout at full size while an isolate grows', () => {
    // Only the line is arriving.
    const t = mapTreatment(sel(SELECTION_FADE_MAX), null, iso(SELECTION_FADE_MAX, 0.1))
    const halo = t.cuts.find(c => c.ax === 100 && c.ay === 100)
    expect(halo?.r).toBe(20)
  })

  // The same the other way: only the station is arriving.
  it('fades the selection cutout in rather than showing it whole', () => {
    const early = mapTreatment(
      { ...sel(SELECTION_FADE_MAX), openProgress: 0.01 }, null
    )
    expect(early.cuts).toHaveLength(1)
    expect(early.cuts[0].alpha).toBeCloseTo(0.01)
    // Always at full size.
    expect(early.cuts[0].r).toBe(20)
  })

  it('raises the selection alpha monotonically with its open progress', () => {
    const alphas = [0.2, 0.5, 0.8, 1].map(
      pr => mapTreatment({ ...sel(SELECTION_FADE_MAX), openProgress: pr }, null).cuts[0].alpha ?? 1
    )
    for (let i = 1; i < alphas.length; i++) {
      expect(alphas[i]).toBeGreaterThan(alphas[i - 1])
    }
  })

  it('starts the selection transparent even when the fade is already up', () => {
    // The map is already faded for the line.
    const t = mapTreatment(
      { ...sel(SELECTION_FADE_MAX), openProgress: 0 }, null,
      iso(SELECTION_FADE_MAX, 1)
    )
    const halo = t.cuts.find(c => c.ax === 100 && c.ay === 100)
    expect(halo?.alpha).toBe(0)
  })

  it('fades a selection label alongside its marker', () => {
    const withLabelAt = (openProgress: number) => mapTreatment({
      ...sel(SELECTION_FADE_MAX),
      openProgress,
      label: { ax: 300, ay: 0, bx: 360, by: 0, r: 12, cr: 4 }
    }, null)
    const half = withLabelAt(0.5).cuts.find(c => c.ax === 300)
    expect(half?.alpha).toBeCloseTo(0.5)
    expect(half?.r).toBe(12)
    const done = withLabelAt(1).cuts.find(c => c.ax === 300)
    expect(done?.alpha).toBeCloseTo(1)
  })

  it('defaults a selection with no openProgress to fully opaque', () => {
    // When it isn't set.
    const c = mapTreatment(sel(SELECTION_FADE_MAX), null).cuts[0]
    expect(c.alpha ?? 1).toBe(1)
    expect(c.r).toBe(20)
  })
})

// The shader and pointToShapeDistance use the same shape.
describe('selection cutout mask', () => {
  const p: Point = { id: 'KCI-SUD', ax: 100, ay: 100, bx: 100, by: 100, r: 20 }
  /** As in the shader: 0 keeps the map, 1 fades it. */
  const keep = (x: number, y: number) => {
    const d = pointToShapeDistance(x, y, p)
    const t = Math.max(0, Math.min(1, d / SPOTLIGHT_FEATHER_WORLD))
    return t * t * (3 - 2 * t)
  }

  it('holds the node at full strength at its centre', () => {
    expect(keep(100, 100)).toBe(0)
  })

  it('still holds it at the shape edge', () => {
    // Negative inside, so never faded.
    expect(keep(119, 100)).toBe(0)
  })

  it('lets the fade through fully past the feather', () => {
    expect(keep(100 + 20 + SPOTLIGHT_FEATHER_WORLD + 1, 100)).toBe(1)
  })

  it('ramps rather than stepping across the feather', () => {
    const mid = keep(100 + 20 + SPOTLIGHT_FEATHER_WORLD / 2, 100)
    expect(mid).toBeGreaterThan(0)
    expect(mid).toBeLessThan(1)
  })
})

// Ends on the shape's edge.
describe('ringOffsetWorld', () => {
  it('starts wide and settles in', () => {
    expect(ringOffsetWorld(0)).toBe(RING_MAX_OFFSET_WORLD)
    expect(ringOffsetWorld(1)).toBe(RING_REST_OFFSET_WORLD)
    expect(ringOffsetWorld(0.5)).toBeLessThan(RING_MAX_OFFSET_WORLD)
    expect(ringOffsetWorld(0.5)).toBeGreaterThan(RING_REST_OFFSET_WORLD)
  })
})

// The opposite of labelAnchorPoint. They must agree.
describe('markerLabelPoint', () => {
  const dot = (id: string, x: number, y: number, station?: string): Point =>
    ({ id, station, ax: x, ay: y, bx: x, by: y, r: 12 })
  const label = (station: string, x: number, y: number, id?: string): Point =>
    ({ id: id ?? `LBL-${station}`, station, ax: x, ay: y, bx: x + 60, by: y, r: 20, noRing: true })

  it('finds the label naming a marker', () => {
    const marker = dot('KCI-SUD', 0, 0)
    const lbl = label('KCI-SUD', 100, 0)
    expect(markerLabelPoint(marker, [marker, lbl])).toBe(lbl)
  })

  it('returns null when the station has no name drawn', () => {
    // Without a name, only the marker.
    const marker = dot('KCI-BST', 0, 0)
    expect(markerLabelPoint(marker, [marker, label('KCI-SUD', 100, 0)])).toBeNull()
  })

  it('picks the nearest label when a station carries two', () => {
    const marker = dot('KCI-SUD', 0, 0)
    const near = label('KCI-SUD', 80, 0, 'LBL-KCI-SUD')
    const far = label('KCI-SUD', 900, 0, 'LBL-KCI-SUD-b')
    expect(markerLabelPoint(marker, [far, near, marker])).toBe(near)
  })

  it('resolves the twin drawn beside a duplicated halte', () => {
    // Each `-b` marker takes its own label.
    const a = dot('TJ-H00037C', 0, 0)
    const b = dot('TJ-H00037C-b', 900, 0, 'TJ-H00037C')
    const la = label('TJ-H00037C', 60, 0, 'LBL-TJ-H00037C')
    const lb = label('TJ-H00037C', 960, 0, 'LBL-TJ-H00037C-b')
    expect(markerLabelPoint(a, [a, b, la, lb])).toBe(la)
    expect(markerLabelPoint(b, [a, b, la, lb])).toBe(lb)
  })

  it('never returns a label for a label', () => {
    // A label never has a label.
    const lbl = label('KCI-SUD', 0, 0)
    expect(markerLabelPoint(lbl, [lbl])).toBeNull()
  })

  it('round-trips with labelAnchorPoint', () => {
    // Both ways must agree.
    const marker = dot('KCI-SUD', 0, 0)
    const lbl = label('KCI-SUD', 120, 0)
    const points = [marker, lbl]
    expect(labelAnchorPoint(lbl, points)).toBe(marker)
    expect(markerLabelPoint(marker, points)).toBe(lbl)
  })
})

// Always its own hole, never one shape for both.
describe('mapTreatment label cutout', () => {
  const withLabel = (label: SelectionOverlay['label']): SelectionOverlay => ({
    ax: 0, ay: 0, bx: 0, by: 0, r: 12, cr: 12,
    color: [1, 0, 0], fadeAlpha: SELECTION_FADE_MAX, ringProgress: 1, label
  })

  it('carries the label as its own shape', () => {
    const t = mapTreatment(withLabel({ ax: 200, ay: 0, bx: 260, by: 0, r: 20, cr: 6 }), null)
    expect(t.cuts).toHaveLength(2)
    // By field, since cuts also have an alpha.
    expect(t.cuts).toContainEqual(
      expect.objectContaining({ ax: 200, ay: 0, bx: 260, by: 0, r: 20, cr: 6 })
    )
    // The marker's own hole stays.
    expect(t.cuts.find(c => c.r === 12)).toBeDefined()
  })

  it('has no label cutout when the station has no name drawn', () => {
    expect(mapTreatment(withLabel(null), null).cuts).toHaveLength(1)
  })

  it('drops the label cutout once the selection has faded out', () => {
    const sel = withLabel({ ax: 200, ay: 0, bx: 260, by: 0, r: 20, cr: 6 })
    expect(mapTreatment({ ...sel, fadeAlpha: 0 }, null).cuts).toHaveLength(0)
  })
})
