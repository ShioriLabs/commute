/** Easing for the map's phases. */

/** Keep the lower clamp: a frame can start before the event, and a negative value overshoots. */
export function clamp01(p: number): number {
  return Math.max(0, Math.min(1, p))
}

/** easeOutCubic, for every fade on the map. */
export function easeOut(p: number): number {
  return 1 - Math.pow(1 - p, 3)
}
