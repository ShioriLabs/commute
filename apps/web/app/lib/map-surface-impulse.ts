import { clamp01 } from './map-phase-tick'

// Tap feedback, WebGL only: a ripple on empty map, a press on a point. In CSS px.

export const RIPPLE_MS = 450
export const RIPPLE_MAX_RADIUS_PX = 90
export const RIPPLE_WIDTH_PX = 14
export const RIPPLE_AMPLITUDE_PX = 2

export const PRESS_RADIUS_MIN_PX = 40
export const PRESS_RADIUS_MAX_PX = 60
/** How far the map is pulled in, as a share of the distance to the centre. */
export const PRESS_PULL = 0.16
/** How strong the shading is. */
export const PRESS_SHADE = 0.1
/** Pressing in, about 100ms. */
const PRESS_IN_OMEGA = 40
const PRESS_IN_ZETA = 1
/** Letting go, about 300ms with a small overshoot. */
const PRESS_OUT_OMEGA = 22
const PRESS_OUT_ZETA = 0.6
const SETTLED_DEPTH = 0.004
const SETTLED_VELOCITY = 0.05
/** The longest step, so a stall can't break the spring. */
const MAX_STEP_S = 1 / 30

export const MAX_IMPULSES = 4

export type ImpulseState =
  | { kind: 'ripple', id: number, x: number, y: number, start: number }
  | { kind: 'press', id: number, x: number, y: number, radius: number, released: boolean, depth: number, velocity: number }

/** For the renderer, per frame. */
export interface SurfaceImpulse {
  kind: 'ripple' | 'press'
  x: number
  y: number
  /** Ripple: progress. Press: depth, negative on the rebound. */
  amount: number
  /** Press only. */
  radius: number
}

export function pressRadius(shapeHalfExtentPx: number): number {
  return Math.min(PRESS_RADIUS_MAX_PX, Math.max(PRESS_RADIUS_MIN_PX, shapeHalfExtentPx + 24))
}

/** Move all to `now`, and drop the finished ones. */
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
  // Small steps keep the spring stable.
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
