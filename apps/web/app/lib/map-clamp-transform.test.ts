import { describe, expect, it } from 'vitest'
import { MAX_SCALE, clampTransform, minScaleFor } from './map-clamp-transform'

// Every camera change goes through this.

/** The real map and pane sizes. */
const MAP_W = 9513.57
const MAP_H = 6726.88
const PANE = 432
/** A typical desktop. */
const VW = 1440
const VH = 900
/** On a phone, the height is the tight side. */
const PW = 390
const PH = 844
/** PEEK_FRACTION * PH */
const PEEK = Math.round(PH * 0.3)

describe('minScaleFor', () => {
  it('covers the viewport so no letterbox bars appear', () => {
    // The map always covers the screen.
    const s = minScaleFor(VW, VH, MAP_W, MAP_H)
    expect(MAP_W * s).toBeGreaterThanOrEqual(VW - 1e-6)
    expect(MAP_H * s).toBeGreaterThanOrEqual(VH - 1e-6)
  })

  it('falls back to a sane floor before the viewport has been measured', () => {
    expect(minScaleFor(0, 0, MAP_W, MAP_H)).toBe(0.01)
  })

  // Never make this know about the pane, or the map stops covering the screen.
  it('takes whichever axis binds, width included', () => {
    expect(minScaleFor(VW, VH, MAP_W, MAP_H)).toBeCloseTo(VW / MAP_W, 10)
    expect(VW / MAP_W).toBeGreaterThan(VH / MAP_H)
  })

  // The same for the sheet.
  it('takes whichever axis binds, height included, on a portrait phone', () => {
    expect(minScaleFor(PW, PH, MAP_W, MAP_H)).toBeCloseTo(PH / MAP_H, 10)
    expect(PH / MAP_H).toBeGreaterThan(PW / MAP_W)
    // What subtracting the sheet would give.
    expect(minScaleFor(PW, PH - PEEK, MAP_W, MAP_H))
      .toBeLessThan(minScaleFor(PW, PH, MAP_W, MAP_H))
  })
})

describe('clampTransform', () => {
  const min = minScaleFor(VW, VH, MAP_W, MAP_H)

  describe('with no inset (today’s behaviour)', () => {
    it('clamps the scale into [minScale, MAX_SCALE]', () => {
      expect(clampTransform({ tx: 0, ty: 0, scale: 99 }, VW, VH, MAP_W, MAP_H, min).scale).toBe(MAX_SCALE)
      expect(clampTransform({ tx: 0, ty: 0, scale: 0 }, VW, VH, MAP_W, MAP_H, min).scale).toBe(min)
    })

    it('never lets the left edge come inside the viewport', () => {
      // Too far right.
      expect(clampTransform({ tx: 500, ty: 0, scale: min }, VW, VH, MAP_W, MAP_H, min).tx).toBe(0)
    })

    it('never lets the right edge come inside the viewport', () => {
      const scale = min
      const { tx } = clampTransform({ tx: -1e6, ty: 0, scale }, VW, VH, MAP_W, MAP_H, min)
      expect(tx).toBeCloseTo(VW - MAP_W * scale, 10)
    })

    it('passes an in-bounds pan through untouched', () => {
      const t = { tx: -300, ty: -200, scale: 0.5 }
      const out = clampTransform(t, VW, VH, MAP_W, MAP_H, min)
      expect(out).toEqual(t)
    })

    it('centres an axis whose scaled map is smaller than the viewport', () => {
      // A map smaller than the screen.
      const out = clampTransform({ tx: 999, ty: 999, scale: 1 }, VW, VH, 400, 300, 0.01)
      expect(out.tx).toBe((VW - 400) / 2)
      expect(out.ty).toBe((VH - 300) / 2)
    })
  })

  describe('with a left inset for the desktop pane', () => {
    it('lets the left edge slide clear of the pane but no further', () => {
      const out = clampTransform({ tx: 5000, ty: 0, scale: min }, VW, VH, MAP_W, MAP_H, min, PANE)
      expect(out.tx).toBe(PANE)
    })

    it('brings Tangerang out from under the pane', () => {
      // Under the pane at any zoom.
      const tangerangX = 232
      const scale = min
      // Centre it beside the pane.
      const wanted = PANE + (VW - PANE) / 2 - tangerangX * scale
      const { tx } = clampTransform({ tx: wanted, ty: 0, scale }, VW, VH, MAP_W, MAP_H, min, PANE)
      // Right of the pane.
      expect(tangerangX * scale + tx).toBeGreaterThan(PANE)
    })

    it('is what today’s clamp would have refused', () => {
      // Without the inset, Tangerang stays hidden.
      const tangerangX = 232
      const scale = min
      const wanted = PANE + (VW - PANE) / 2 - tangerangX * scale
      const { tx } = clampTransform({ tx: wanted, ty: 0, scale }, VW, VH, MAP_W, MAP_H, min)
      expect(tx).toBe(0)
      expect(tangerangX * scale + tx).toBeLessThan(PANE)
    })

    it('still clamps the right edge flush to the true viewport edge', () => {
      // Nothing covers the right.
      const scale = min
      const { tx } = clampTransform({ tx: -1e6, ty: 0, scale }, VW, VH, MAP_W, MAP_H, min, PANE)
      expect(tx).toBeCloseTo(VW - MAP_W * scale, 10)
    })

    // Only the pane; the sheet does move it.
    it('the pane band leaves the vertical axis alone', () => {
      const withPane = clampTransform({ tx: 0, ty: -500, scale: 0.5 }, VW, VH, MAP_W, MAP_H, min, PANE)
      const without = clampTransform({ tx: 0, ty: -500, scale: 0.5 }, VW, VH, MAP_W, MAP_H, min)
      expect(withPane.ty).toBe(without.ty)
    })

    it('centres a too-small map inside the visible band, not the whole viewport', () => {
      const out = clampTransform({ tx: 999, ty: 0, scale: 1 }, VW, VH, 400, 300, 0.01, PANE)
      expect(out.tx).toBe(PANE + (VW - PANE - 400) / 2)
      // Further right than without a pane.
      expect(out.tx).toBeGreaterThan((VW - 400) / 2)
    })

    // The map fills the screen exactly, so nothing could move.
    it('buys pan slack at minimum zoom, where there was none', () => {
      const scale = min
      expect(MAP_W * scale).toBeCloseTo(VW, 6)
      const pinned = clampTransform({ tx: 9999, ty: 0, scale }, VW, VH, MAP_W, MAP_H, min)
      expect(pinned.tx).toBe(0)

      const freed = clampTransform({ tx: 9999, ty: 0, scale }, VW, VH, MAP_W, MAP_H, min, PANE)
      expect(freed.tx).toBe(PANE)
      // Both western ends are clear of the pane.
      for (const worldX of [232 /* KCI-TNG */, 334]) {
        expect(worldX * scale + freed.tx).toBeGreaterThan(PANE)
      }
    })

    it('degrades gracefully when the inset is wider than the viewport', () => {
      // A narrow window.
      const out = clampTransform({ tx: 5000, ty: 0, scale: min }, 300, VH, MAP_W, MAP_H, min, PANE)
      expect(Number.isFinite(out.tx)).toBe(true)
      expect(out.tx).toBeLessThanOrEqual(300)
    })
  })

  describe('with a bottom inset for the phone sheet', () => {
    const min = minScaleFor(PW, PH, MAP_W, MAP_H)

    it('lets the bottom edge slide clear of the sheet but no further', () => {
      const { ty } = clampTransform({ tx: 0, ty: -1e6, scale: min }, PW, PH, MAP_W, MAP_H, min, 0, PEEK)
      expect(ty).toBeCloseTo(PH - PEEK - MAP_H * min, 10)
    })

    it('brings Bogor out from under the sheet', () => {
      // Under the sheet at any zoom.
      const bogorY = 6556.9
      const scale = min
      // Centre it above the sheet.
      const wanted = (PH - PEEK) / 2 - bogorY * scale
      const { ty } = clampTransform({ tx: 0, ty: wanted, scale }, PW, PH, MAP_W, MAP_H, min, 0, PEEK)
      // Above the sheet's edge.
      expect(bogorY * scale + ty).toBeLessThan(PH - PEEK)
    })

    it('is what today’s clamp would have refused', () => {
      // Without the band, Bogor stays hidden.
      const bogorY = 6556.9
      const scale = min
      const wanted = (PH - PEEK) / 2 - bogorY * scale
      const { ty } = clampTransform({ tx: 0, ty: wanted, scale }, PW, PH, MAP_W, MAP_H, min)
      expect(ty).toBe(0)
      expect(bogorY * scale + ty).toBeGreaterThan(PH - PEEK)
    })

    it('still clamps the top edge flush to the true viewport edge', () => {
      // Nothing covers the top.
      const { ty } = clampTransform({ tx: 0, ty: 1e6, scale: min }, PW, PH, MAP_W, MAP_H, min, 0, PEEK)
      expect(ty).toBe(0)
    })

    it('leaves the horizontal axis alone', () => {
      const withSheet = clampTransform({ tx: -300, ty: 0, scale: 0.5 }, PW, PH, MAP_W, MAP_H, min, 0, PEEK)
      const without = clampTransform({ tx: -300, ty: 0, scale: 0.5 }, PW, PH, MAP_W, MAP_H, min)
      expect(withSheet.tx).toBe(without.tx)
    })

    // Never add an offset at the top; that pushes the map behind the sheet.
    it('centres a too-small map in the strip above the sheet, with no leading offset', () => {
      const out = clampTransform({ tx: 0, ty: 999, scale: 1 }, PW, PH, 200, 300, 0.01, 0, PEEK)
      expect(out.ty).toBe((PH - PEEK - 300) / 2)
      // Higher than without a sheet.
      expect(out.ty).toBeLessThan((PH - 300) / 2)
    })

    // The map fills the height exactly, so nothing could move.
    it('buys vertical pan slack at minimum zoom, where there was none', () => {
      const scale = min
      expect(MAP_H * scale).toBeCloseTo(PH, 6)
      const pinned = clampTransform({ tx: 0, ty: -9999, scale }, PW, PH, MAP_W, MAP_H, min)
      expect(pinned.ty).toBe(0)

      const freed = clampTransform({ tx: 0, ty: -9999, scale }, PW, PH, MAP_W, MAP_H, min, 0, PEEK)
      expect(freed.ty).toBeCloseTo(-PEEK, 10)
      // Bogor and Citayam, the far south.
      for (const worldY of [6556.9, 6557.3]) {
        expect(worldY * scale + freed.ty).toBeLessThan(PH - PEEK)
      }
    })

    it('degrades gracefully when the band is taller than the viewport', () => {
      const out = clampTransform({ tx: 0, ty: -5000, scale: min }, PW, 200, MAP_W, MAP_H, min, 0, 9999)
      expect(Number.isFinite(out.ty)).toBe(true)
      expect(out.ty).toBeLessThanOrEqual(0)
    })

    it('is inert when the band is zero, which is every desktop call', () => {
      const deskMin = minScaleFor(VW, VH, MAP_W, MAP_H)
      const t = { tx: -300, ty: -200, scale: 0.5 }
      const explicit = clampTransform(t, VW, VH, MAP_W, MAP_H, deskMin, PANE, 0)
      const omitted = clampTransform(t, VW, VH, MAP_W, MAP_H, deskMin, PANE)
      expect(explicit).toEqual(omitted)
    })

    // Both at once, as when crossing the breakpoint.
    it('applies both bands without either bound leaking onto the other axis', () => {
      const deskMin = minScaleFor(VW, VH, MAP_W, MAP_H)
      const out = clampTransform(
        { tx: 9999, ty: -9999, scale: deskMin }, VW, VH, MAP_W, MAP_H, deskMin, PANE, PEEK
      )
      expect(out.tx).toBe(PANE)
      expect(out.ty).toBeCloseTo(VH - PEEK - MAP_H * deskMin, 10)
    })
  })
})

// For the phone's header.
describe('clampTransform top band', () => {
  const HEADER = 104
  const phoneMin = minScaleFor(PW, PH, MAP_W, MAP_H)

  it('lets the map come down to the bottom of the header, and no further', () => {
    const out = clampTransform({ tx: 0, ty: 500, scale: phoneMin * 4 }, PW, PH, MAP_W, MAP_H, phoneMin, 0, PEEK, HEADER)
    expect(out.ty).toBe(HEADER)
  })

  it('keeps the lower bound where the sheet puts it', () => {
    const s = phoneMin * 4
    const out = clampTransform({ tx: 0, ty: -1e6, scale: s }, PW, PH, MAP_W, MAP_H, phoneMin, 0, PEEK, HEADER)
    expect(out.ty).toBeCloseTo(PH - PEEK - MAP_H * s, 10)
  })

  it('centres a too-small map in the strip between header and sheet', () => {
    const s = 0.001
    const out = clampTransform({ tx: 0, ty: 0, scale: s }, PW, PH, MAP_W, MAP_H, s, 0, PEEK, HEADER)
    expect(out.ty).toBeCloseTo(HEADER + (PH - HEADER - PEEK - MAP_H * s) / 2, 10)
  })

  it('changes nothing without a header', () => {
    const t = { tx: -100, ty: -200, scale: phoneMin * 4 }
    expect(clampTransform(t, PW, PH, MAP_W, MAP_H, phoneMin, 0, PEEK, 0))
      .toEqual(clampTransform(t, PW, PH, MAP_W, MAP_H, phoneMin, 0, PEEK))
  })
})
