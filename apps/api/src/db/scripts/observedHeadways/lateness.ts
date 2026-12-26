/** Pure helpers for the arrive-by lateness backtest. See docs/arrive-by.md. */

/** A trip's passing times (ms), by stop index. */
export type TripTimes = Map<number, number>

/** Passings at one stop, by time. */
export type StopPassings = { t: number, at: TripTimes }[]

/** Leave longer holes; the bus may have left service. */
export const FILL_MAX_MS = 20 * 60_000

/**
 * Interpolate passings missing inside a trip, or the replay skips real buses. Mutates `at`, returns
 * how many were added.
 */
export function fillHoles(at: TripTimes, maxGapMs: number = FILL_MAX_MS): number {
  const seen = [...at.keys()].sort((a, b) => a - b)
  let added = 0
  for (let k = 1; k < seen.length; k++) {
    const a = seen[k - 1]!, b = seen[k]!
    const ta = at.get(a)!, tb = at.get(b)!
    if (b - a < 2 || tb - ta > maxGapMs) continue
    for (let x = a + 1; x < b; x++) {
      at.set(x, ta + (tb - ta) * (x - a) / (b - a))
      added++
    }
  }
  return added
}

export type ReplayResult =
  | { kind: 'rode', boardT: number, alightT: number, skipped: number }
  | { kind: 'inactive' }
  | { kind: 'noBus', skipped: number }

/** First bus from `t` that reaches `alight`. `inactive` when no bus passed in the `activeWithinMs` before. */
export function replay(
  atBoard: StopPassings,
  t: number,
  alight: number,
  { maxWaitMs, activeWithinMs }: { maxWaitMs: number, activeWithinMs: number }
): ReplayResult {
  let lo = 0, hi = atBoard.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (atBoard[mid]!.t < t) lo = mid + 1
    else hi = mid
  }
  if (lo === 0 || t - atBoard[lo - 1]!.t > activeWithinMs) return { kind: 'inactive' }

  let skipped = 0
  for (let k = lo; k < atBoard.length && atBoard[k]!.t - t <= maxWaitMs; k++) {
    const bus = atBoard[k]!
    const alightT = bus.at.get(alight)
    if (alightT !== undefined && alightT > bus.t) return { kind: 'rode', boardT: bus.t, alightT, skipped }
    skipped++
  }
  return { kind: 'noBus', skipped }
}

/** Budget one headway of wait from here up, 1.5 below. */
export const ARRIVE_BY_LONG_HEADWAY_S = 20 * 60

/** Arrive-by budget for a TJ leg: 1.5 headways of wait, or 1 at 20 min and over, plus the p75 ride. */
export function arriveByBudgetS(headwayS: number, rideP75S: number): number {
  return (headwayS >= ARRIVE_BY_LONG_HEADWAY_S ? 1 : 1.5) * headwayS + rideP75S
}
