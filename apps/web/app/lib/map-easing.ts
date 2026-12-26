/** The camera flight's curve, in JS. Never use --ease-ios-spring here; it is too abrupt for a camera. */

/** cubic-bezier(0.45, 0.25, 0.2, 1). Must never overshoot. */
const P1X = 0.45
const P1Y = 0.25
const P2X = 0.2
const P2Y = 1

/** Computed once. Only the middle points vary. */
const CX = 3 * P1X
const BX = 3 * (P2X - P1X) - CX
const AX = 1 - CX - BX

const CY = 3 * P1Y
const BY = 3 * (P2Y - P1Y) - CY
const AY = 1 - CY - BY

const sampleX = (t: number) => ((AX * t + BX) * t + CX) * t
const sampleY = (t: number) => ((AY * t + BY) * t + CY) * t
const slopeX = (t: number) => (3 * AX * t + 2 * BX) * t + CX

/** Solve x(t) = p, then return y. Return 0 and 1 exactly, so the flight lands on its target. */
export function easeCameraFlight(p: number): number {
  if (p <= 0) return 0
  if (p >= 1) return 1

  let t = p
  for (let i = 0; i < 8; i++) {
    const error = sampleX(t) - p
    if (Math.abs(error) < 1e-7) break
    const d = slopeX(t)
    if (Math.abs(d) < 1e-7) break
    t -= error / d
  }
  return sampleY(t)
}
