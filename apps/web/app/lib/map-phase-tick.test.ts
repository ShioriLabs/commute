import { describe, expect, it } from 'vitest'
import { easeOut, clamp01 } from './map-phase-tick'

describe('easeOut', () => {
  it('eases out cubically, anchored at both ends', () => {
    expect(easeOut(0)).toBe(0)
    expect(easeOut(1)).toBe(1)
    // Half the time is well past half the way.
    expect(easeOut(0.5)).toBeGreaterThan(0.8)
  })
})

// A frame can start before the event, so p can be below 0.
describe('clamp01', () => {
  it('holds a phase at its origin when the frame predates its start', () => {
    expect(clamp01(-0.035)).toBe(0)
    expect(easeOut(clamp01(-0.035))).toBe(0)
  })

  it('never lets easeOut exceed full strength', () => {
    for (const p of [-1, -0.035, 0, 0.5, 1, 1.5]) {
      const eased = easeOut(clamp01(p))
      expect(eased).toBeGreaterThanOrEqual(0)
      expect(eased).toBeLessThanOrEqual(1)
    }
  })

  it('leaves ordinary progress alone', () => {
    expect(clamp01(0.25)).toBe(0.25)
  })
})
