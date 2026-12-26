import { describe, expect, it } from 'vitest'
import { easeCameraFlight } from './map-easing'

describe('easeCameraFlight', () => {
  it('lands exactly on both endpoints', () => {
    // Exactly 1, or the camera stops just short.
    expect(easeCameraFlight(0)).toBe(0)
    expect(easeCameraFlight(1)).toBe(1)
  })

  it('clamps progress outside 0..1', () => {
    expect(easeCameraFlight(-0.5)).toBe(0)
    expect(easeCameraFlight(1.5)).toBe(1)
  })

  it('never overshoots its destination', () => {
    // It must never overshoot.
    for (let i = 0; i <= 1000; i++) {
      const y = easeCameraFlight(i / 1000)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(1)
    }
  })

  it('rises monotonically', () => {
    let prev = -1
    for (let i = 0; i <= 1000; i++) {
      const y = easeCameraFlight(i / 1000)
      expect(y).toBeGreaterThanOrEqual(prev)
      prev = y
    }
  })

  it('front-loads the travel', () => {
    // It must not start slowly.
    expect(easeCameraFlight(0.25)).toBeGreaterThan(0.25)
    expect(easeCameraFlight(0.5)).toBeGreaterThan(0.75)
  })

  it('ramps in instead of lurching', () => {
    // --ease-ios-spring felt like a jump, so limit the peak.
    let peak = 0
    const STEPS = 2000
    for (let i = 0; i < STEPS; i++) {
      const a = i / STEPS
      const b = (i + 1) / STEPS
      peak = Math.max(peak, (easeCameraFlight(b) - easeCameraFlight(a)) / (b - a))
    }
    expect(peak).toBeLessThan(3)
    // Nor peak in the first fifth.
    expect(easeCameraFlight(0.2)).toBeLessThan(0.3)
  })

  it('holds the control points it was tuned to', () => {
    // From cubic-bezier(0.45, 0.25, 0.2, 1), tuned by eye.
    expect(easeCameraFlight(0.1)).toBeCloseTo(0.073, 2)
    expect(easeCameraFlight(0.25)).toBeCloseTo(0.296, 2)
    expect(easeCameraFlight(0.5)).toBeCloseTo(0.814, 2)
  })
})
