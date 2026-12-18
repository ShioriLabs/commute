import { describe, expect, it } from 'vitest'
import manifest from '../public/maps/fdtj/manifest.json'
import points from '../app/data/points.json'
import {
  FDTJ_ANCHOR_X,
  FDTJ_ANCHOR_Y,
  FDTJ_MAP_H,
  FDTJ_MAP_W,
  FDTJ_PREVIEW_H,
  FDTJ_PREVIEW_W,
  previewCamera,
  cardZoom,
  cardWorldCamera,
  FDTJ_GRID,
  FDTJ_TIERS,
  pickTier,
  visibleTiles
} from './map-morph-camera'

describe('constants stay in sync with the real map assets', () => {
  it('matches manifest.json viewBox and preview size', () => {
    expect(FDTJ_MAP_W).toBe(manifest.viewBox[2])
    expect(FDTJ_MAP_H).toBe(manifest.viewBox[3])
    expect(FDTJ_PREVIEW_W).toBe(manifest.preview.w)
    expect(FDTJ_PREVIEW_H).toBe(manifest.preview.h)
    expect(FDTJ_GRID).toBe(manifest.grid.cols)
    expect(FDTJ_GRID).toBe(manifest.grid.rows)
    expect([...FDTJ_TIERS]).toEqual(manifest.raster.tiers)
  })

  it('matches the KCI-MRI midpoint in points.json', () => {
    const anchor = points.points.find(p => p.id === 'KCI-MRI')
    expect(anchor).toBeDefined()
    expect(FDTJ_ANCHOR_X).toBeCloseTo((anchor!.ax + anchor!.bx) / 2, 9)
    expect(FDTJ_ANCHOR_Y).toBeCloseTo((anchor!.ay + anchor!.by) / 2, 9)
  })
})

describe('previewCamera', () => {
  it('uses scale 0.5 with the anchor centered on a phone viewport', () => {
    const { tx, ty, scale } = previewCamera(390, 844)
    expect(scale).toBe(0.5)
    // Anchor lands under the viewport center: neither clamp binds here because
    // Manggarai sits deep inside the map on both axes.
    expect(tx).toBeCloseTo(390 / 2 - FDTJ_ANCHOR_X * 0.5, 6)
    expect(ty).toBeCloseTo(844 / 2 - FDTJ_ANCHOR_Y * 0.5, 6)
    // And the clamp invariant holds: map edges outside the viewport.
    expect(tx).toBeLessThanOrEqual(0)
    expect(tx).toBeGreaterThanOrEqual(390 - FDTJ_MAP_W * 0.5)
    expect(ty).toBeLessThanOrEqual(0)
    expect(ty).toBeGreaterThanOrEqual(844 - FDTJ_MAP_H * 0.5)
  })

  it('clamps rather than centering on a desktop viewport', () => {
    const { tx, ty, scale } = previewCamera(1280, 720)
    expect(scale).toBe(0.5)
    expect(tx).toBeLessThanOrEqual(0)
    expect(tx).toBeGreaterThanOrEqual(1280 - FDTJ_MAP_W * 0.5)
    expect(ty).toBeLessThanOrEqual(0)
    expect(ty).toBeGreaterThanOrEqual(720 - FDTJ_MAP_H * 0.5)
  })

  it('switches to cover-fit above the 0.5 floor on oversized viewports', () => {
    const { scale } = previewCamera(6000, 4000)
    expect(scale).toBeCloseTo(Math.max(6000 / FDTJ_MAP_W, 4000 / FDTJ_MAP_H), 9)
    expect(scale).toBeGreaterThan(0.5)
  })

  it('centers an axis when the scaled map is smaller than the viewport', () => {
    // A very wide, short viewport: width drives fitScale, so the scaled height
    // can end up smaller than the viewport height and must center.
    const w = 8000
    const h = 400
    const { ty, scale } = previewCamera(w, h)
    const scaledH = FDTJ_MAP_H * scale
    if (scaledH <= h) {
      expect(ty).toBeCloseTo((h - scaledH) / 2, 6)
    } else {
      expect(ty).toBeLessThanOrEqual(0)
    }
  })
})

describe('cardZoom', () => {
  const card = { left: 200, top: 300, width: 168, height: 128 }

  it('covers the card on the binding axis and overflows the other', () => {
    const z = cardZoom(card, 1440, 900)!
    expect(z.scale).toBeCloseTo(Math.max(168 / 1440, 128 / 900), 9)
    // Height binds on a wide desktop: content top/bottom land on the card's.
    expect(z.ty).toBeCloseTo(300, 6)
    expect(z.ty + z.scale * 900).toBeCloseTo(428, 6)
    // Width overflows symmetrically around the card centre.
    expect(z.tx + (z.scale * 1440) / 2).toBeCloseTo(284, 6)
    expect(z.tx).toBeLessThanOrEqual(200)
  })

  it('binds width on a tall phone viewport', () => {
    const z = cardZoom(card, 390, 844)!
    expect(z.scale).toBeCloseTo(168 / 390, 9)
    expect(z.tx).toBeCloseTo(200, 6)
  })

  it('insets the viewport down to the card', () => {
    const z = cardZoom(card, 1440, 900)!
    expect(z.inset).toEqual({ top: 300, right: 1440 - 368, bottom: 900 - 428, left: 200 })
  })

  it('returns null without area', () => {
    expect(cardZoom({ ...card, width: 0 }, 1440, 900)).toBeNull()
    expect(cardZoom(card, 0, 900)).toBeNull()
  })
})

describe('pickTier', () => {
  it('takes the smallest tier that is sharp enough', () => {
    expect(pickTier(0.07)).toBe(0.5)
    expect(pickTier(0.65)).toBe(1)
    expect(pickTier(1.5)).toBe(2)
  })

  it('respects the cap', () => {
    expect(pickTier(1.5, 1)).toBe(1)
    expect(pickTier(9)).toBe(2)
  })
})

describe('visibleTiles', () => {
  it('covers exactly the tiles under a phone viewport', () => {
    const cam = previewCamera(390, 844)
    const tiles = visibleTiles(cam, 390, 844)
    const tw = FDTJ_MAP_W / FDTJ_GRID
    const th = FDTJ_MAP_H / FDTJ_GRID
    const left = -cam.tx / cam.scale
    const top = -cam.ty / cam.scale
    const right = left + 390 / cam.scale
    const bottom = top + 844 / cam.scale
    for (const { r, c } of tiles) {
      expect(c * tw).toBeLessThan(right)
      expect((c + 1) * tw).toBeGreaterThan(left)
      expect(r * th).toBeLessThan(bottom)
      expect((r + 1) * th).toBeGreaterThan(top)
    }
    const cols = new Set(tiles.map(t => t.c)).size
    const rows = new Set(tiles.map(t => t.r)).size
    expect(tiles.length).toBe(cols * rows)
    expect(cols).toBe(Math.floor(right / tw) - Math.floor(left / tw) + 1)
    expect(rows).toBe(Math.floor(bottom / th) - Math.floor(top / th) + 1)
  })
})

describe('cardWorldCamera', () => {
  const card = { left: 200, top: 600, width: 168, height: 128 }

  it('puts Manggarai at the card centre, like the thumbnail', () => {
    const cam = cardWorldCamera(card, 390, 844)!
    expect(cam.tx + FDTJ_ANCHOR_X * cam.scale).toBeCloseTo(card.left + card.width / 2, 6)
    expect(cam.ty + FDTJ_ANCHOR_Y * cam.scale).toBeCloseTo(card.top + card.height / 2, 6)
  })

  it('is the first-frame camera times the card shrink', () => {
    const cam = cardWorldCamera(card, 1440, 900)!
    expect(cam.scale).toBeCloseTo(previewCamera(1440, 900).scale * cardZoom(card, 1440, 900)!.scale, 9)
  })

  it('returns null without area', () => {
    expect(cardWorldCamera({ ...card, height: 0 }, 390, 844)).toBeNull()
  })
})
