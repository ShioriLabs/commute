import { clamp01 } from './map-phase-tick'

// Tap feedback on the map's surface (WebGL only): a faint ripple for taps on
// empty map, a cloth-like press for taps on a point. Screen space, CSS px.

export const RIPPLE_MS = 450
export const RIPPLE_MAX_RADIUS_PX = 90
export const RIPPLE_WIDTH_PX = 14
export const RIPPLE_AMPLITUDE_PX = 2

export const PRESS_RADIUS_MIN_PX = 40
export const PRESS_RADIUS_MAX_PX = 60
// How far the artwork is drawn into the dimple at full depth, as a fraction of the distance to its centre.
export const PRESS_PULL = 0.16
// Slope lighting strength at full depth.
export const PRESS_SHADE = 0.1
// Pressing in: critically damped, settles in ~100ms.
const PRESS_IN_OMEGA = 40
const PRESS_IN_ZETA = 1
// Letting go: one small overshoot (~10%), settles in ~300ms.
const PRESS_OUT_OMEGA = 22
const PRESS_OUT_ZETA = 0.6
const SETTLED_DEPTH = 0.004
const SETTLED_VELOCITY = 0.05
// Longest step one frame may integrate; a stall must not blow the spring up.
const MAX_STEP_S = 1 / 30

export const MAX_IMPULSES = 4

export type ImpulseState =
  | { kind: 'ripple', id: number, x: number, y: number, start: number }
  | { kind: 'press', id: number, x: number, y: number, radius: number, released: boolean, depth: number, velocity: number }

// What the renderer draws this frame.
export interface SurfaceImpulse {
  kind: 'ripple' | 'press'
  x: number
  y: number
  // Ripple: ring progress 0..1. Press: depth, 0 = flat, 1 = fully pressed, negative = bulging on the rebound.
  amount: number
  // Press only.
  radius: number
}

export function pressRadius(shapeHalfExtentPx: number): number {
  return Math.min(PRESS_RADIUS_MAX_PX, Math.max(PRESS_RADIUS_MIN_PX, shapeHalfExtentPx + 24))
}

/** Advances every impulse to `now` (ms) over `dtMs`, dropping the finished ones. */
export function stepImpulses(impulses: readonly ImpulseState[], now: number, dtMs: number): ImpulseState[] {
  const next: ImpulseState[] = []
  for (const impulse of impulses) {
    if (impulse.kind === 'ripple') {
      if (now - impulse.start < RIPPLE_MS) next.push(impulse)
      continue
    }
    const stepped = stepPress(impulse, dtMs)
    if (!stepped.released || Math.abs(stepped.depth) > SETTLED_DEPTH || Math.abs(stepped.velocity) > SETTLED_VELOCITY) next.push(stepped)
  }
  return next
}

function stepPress(press: Extract<ImpulseState, { kind: 'press' }>, dtMs: number): Extract<ImpulseState, { kind: 'press' }> {
  const target = press.released ? 0 : 1
  const omega = press.released ? PRESS_OUT_OMEGA : PRESS_IN_OMEGA
  const zeta = press.released ? PRESS_OUT_ZETA : PRESS_IN_ZETA
  let { depth, velocity } = press
  // Substeps keep semi-implicit Euler stable at the stiff press-in spring.
  let remaining = Math.min(Math.max(dtMs, 0) / 1000, MAX_STEP_S)
  while (remaining > 0) {
    const h = Math.min(remaining, 1 / 240)
    const accel = -omega * omega * (depth - target) - 2 * zeta * omega * velocity
    velocity += accel * h
    depth += velocity * h
    remaining -= h
  }
  return { ...press, depth, velocity }
}

export function surfaceFrame(impulses: readonly ImpulseState[], now: number): SurfaceImpulse[] {
  return impulses.slice(-MAX_IMPULSES).map(impulse => impulse.kind === 'ripple'
    ? { kind: 'ripple', x: impulse.x, y: impulse.y, amount: clamp01((now - impulse.start) / RIPPLE_MS), radius: RIPPLE_MAX_RADIUS_PX }
    : { kind: 'press', x: impulse.x, y: impulse.y, amount: impulse.depth, radius: impulse.radius })
}
