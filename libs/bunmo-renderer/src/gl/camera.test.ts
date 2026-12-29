import { describe, expect, it } from 'vitest'
import { fit, MIN_ZOOM, zoomAt } from './camera'

const size = { width: 1000, height: 800 }
const middle = { x: 500, y: 400 }
const square = (side: number) => ({ minX: 0, minY: 0, maxX: side, maxY: side })

describe('camera', () => {
  it('fits maps of any size', () => {
    expect(fit(square(40000), size).zoom).toBeCloseTo(0.017)
    expect(fit(square(40000), { width: 100, height: 100 }).zoom).toBeGreaterThan(0)
    expect(fit(square(1000), { width: -40, height: 800 }).zoom).toBe(MIN_ZOOM)
  })

  it('zooms out until a large map fits, and as far as ever on a small one', () => {
    const out = (side: number) => zoomAt({ x: 0, y: 0, zoom: 1 }, size, middle, 1e-6, fit(square(side), size).zoom).zoom
    expect(out(40000)).toBeCloseTo(0.017)
    expect(out(1000)).toBe(MIN_ZOOM)
  })

  it('stays put when the map shrank below the current zoom', () => {
    expect(zoomAt({ x: 0, y: 0, zoom: 0.02 }, size, middle, 0.5, 0.6).zoom).toBe(0.02)
  })
})
