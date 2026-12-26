/**
 * Bounds on every headway. Use relative imports; tsx can't resolve the aliases here. The cap guards
 * against once-a-day services, the floor against meaningless precision.
 */
export const HEADWAY_CAP_S = 3600
export const HEADWAY_FLOOR_S = 120

export const clampHeadway = (seconds: number): number =>
  Math.max(HEADWAY_FLOOR_S, Math.min(HEADWAY_CAP_S, Math.round(seconds)))
