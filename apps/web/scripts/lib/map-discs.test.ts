import { describe, expect, it } from 'vitest'
import { findDiscs, nearestDisc, sameKind } from './map-discs'
import type { Raster } from './map-pdf'

// Grey background, black ring of outer radius `ro`, white inside radius `ri`.
function ring(size: number, scale: number, cx: number, cy: number, ro: number, ri: number, glyph = false): Raster {
  const w = size * scale
  const data = new Uint8Array(w * w * 3).fill(240)
  for (let py = 0; py < w; py++) {
    for (let px = 0; px < w; px++) {
      const x = (px + 0.5) / scale
      const y = (py + 0.5) / scale
      const d = Math.hypot(x - cx, y - cy)
      const o = (py * w + px) * 3
      let v = 240
      if (d <= ro) v = 0
      if (d <= ri) v = 255
      if (glyph && Math.abs(x - cx) < 2 && Math.abs(y - cy) < 5) v = 0
      data[o] = data[o + 1] = data[o + 2] = v
    }
  }
  return { x0: 100, y0: 200, scale, width: w, height: w, data }
}

describe('findDiscs', () => {
  it('centres a white disc in world space', () => {
    const [d] = findDiscs(ring(40, 4, 20, 20, 11, 9))
    expect(d.cx).toBeCloseTo(120, 0)
    expect(d.cy).toBeCloseTo(220, 0)
    expect(d.w).toBeCloseTo(18, 0)
  })

  it('keeps the centre when a glyph punches a hole in the disc', () => {
    const [d] = findDiscs(ring(40, 4, 20, 20, 11, 9, true))
    expect(d.cx).toBeCloseTo(120, 0)
    expect(d.cy).toBeCloseTo(220, 0)
  })

  it('drops a disc cut by the crop edge', () => {
    expect(findDiscs(ring(40, 4, 3, 20, 11, 9))).toEqual([])
  })

  it('ignores white that is not enclosed (the light background)', () => {
    const found = findDiscs(ring(40, 4, 20, 20, 11, 9), 230)
    expect(found).toHaveLength(1)
    expect(found[0].w).toBeCloseTo(18, 0)
  })
})

describe('nearestDisc / sameKind', () => {
  const a = { cx: 0, cy: 0, w: 17.8, h: 17.8, area: 240 }
  const b = { cx: 3, cy: 0, w: 20.8, h: 17, area: 190 }
  it('picks the closest within range', () => {
    expect(nearestDisc([a, b], 2.9, 0, 4)).toBe(b)
    expect(nearestDisc([a, b], 10, 0, 4)).toBeNull()
  })
  it('tells a halte disc from a direction triangle', () => {
    expect(sameKind(a, b)).toBe(false)
    expect(sameKind(a, { ...a, w: 18.3 })).toBe(true)
  })
})
