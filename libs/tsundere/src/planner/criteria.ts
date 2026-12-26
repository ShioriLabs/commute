/** What a journey is judged on. Keep the axes separate; one weighted number would choose for the rider. */
export interface Criteria {
  /** Vehicle boardings. Equals the round index. */
  boardings: number
  /** In-vehicle metres. Real distance, never a routing weight. */
  rideDistanceM: number
  /**
   * Surveyed footpath metres, as shown to the rider. Gate to gate, so it leaves out the platforms;
   * see `concourseWalkM`.
   */
  walkDistanceM: number
  /** Estimated in-station walking the survey leaves out. Compare with it, never show it. */
  concourseWalkM: number
  /** Walk hops. Never compared alone; each costs `WALK_LEG_COST_M`. */
  walks: number
  /** Expected wait, summed over boardings. From headways, not a timetable. */
  waitS: number
  /** Journey fare, or null when unknown. Null means "can't compare", never zero or infinity. */
  fare: number | null
}

/**
 * Comparison tolerances. Without them a one-metre difference keeps both journeys and bags never
 * stop growing. Compare relative to the pair; rounding to a grid splits 5049 from 5051.
 */
export const DISTANCE_BUCKET_M = 100
export const WAIT_BUCKET_S = 60

/** Round to a grid, for labelJourneys only. Never for dominance. */
export const bucket = (value: number, size: number) => Math.round(value / size)

/** What a metre on foot costs against a metre aboard. Keep it equal to the AVERAGE walking weight. */
const WALK_DISTANCE_COST = 2

/**
 * The fixed cost of getting off to walk, per hop, in metres. Without it, alighting early to cut a
 * corner looks nearly free. A cost only, so never add it to a distance or time shown to the rider.
 */
export const WALK_LEG_COST_M = 400

/** All the walking a journey asks for, allowance included. For comparisons; show `walkDistanceM` instead. */
export function effectiveWalkM(criteria: Criteria): number {
  return criteria.walkDistanceM + criteria.concourseWalkM
}

/**
 * Riding and walking on one axis. Otherwise getting off to walk beside the line and re-boarding
 * always survives, for saving ride metres.
 */
const travelCostM = (criteria: Criteria) =>
  criteria.rideDistanceM
  + effectiveWalkM(criteria) * WALK_DISTANCE_COST
  + criteria.walks * WALK_LEG_COST_M

/** Whether `a` is at least as good on every axis and better on one. Skip fare when either is unknown. */
export function dominates(a: Criteria, b: Criteria): boolean {
  // The hottest function here. Keep it allocation-free, cheapest check first.
  let strictlyBetter = false

  if (a.boardings > b.boardings) return false
  if (a.boardings < b.boardings) strictlyBetter = true

  // "No worse" is within a tolerance; "better" must clear it.
  const aTravel = travelCostM(a)
  const bTravel = travelCostM(b)
  if (aTravel > bTravel + DISTANCE_BUCKET_M) return false
  if (aTravel < bTravel - DISTANCE_BUCKET_M) strictlyBetter = true

  const aWalk = effectiveWalkM(a)
  const bWalk = effectiveWalkM(b)
  if (aWalk > bWalk + DISTANCE_BUCKET_M) return false
  if (aWalk < bWalk - DISTANCE_BUCKET_M) strictlyBetter = true

  if (a.waitS > b.waitS + WAIT_BUCKET_S) return false
  if (a.waitS < b.waitS - WAIT_BUCKET_S) strictlyBetter = true

  // Skip when either fare is unknown.
  if (a.fare !== null && b.fare !== null) {
    if (a.fare > b.fare) return false
    if (a.fare < b.fare) strictlyBetter = true
  }

  return strictlyBetter
}

/**
 * Weights to score a journey as one number, in ride metres. For ranking and eviction only, never
 * for pruning.
 */
export interface RankWeights {
  rideDistanceM: number
  walkDistanceM: number
  waitS: number
  boardings: number
  /** Per walk hop, whatever the walking speed. */
  walks: number
  fare: number
}

export const DEFAULT_RANK_WEIGHTS: RankWeights = {
  rideDistanceM: 1,
  walkDistanceM: 2,
  waitS: 10,
  boardings: 600,
  walks: WALK_LEG_COST_M,
  fare: 0
}

/** One number for a journey, for ranking and eviction only. */
export function rankScore(criteria: Criteria, weights: RankWeights = DEFAULT_RANK_WEIGHTS): number {
  return criteria.rideDistanceM * weights.rideDistanceM
    + effectiveWalkM(criteria) * weights.walkDistanceM
    + criteria.waitS * weights.waitS
    + criteria.boardings * weights.boardings
    + criteria.walks * weights.walks
    + (criteria.fare ?? 0) * weights.fare
}

/**
 * How fast a rider walks. Sets the pace in departures.ts and how much a long walk counts against a
 * route here.
 */
export type WalkingPreference = 'BRISK' | 'AVERAGE' | 'SLOW' | 'SLOWEST'

/**
 * Weights on walking, relative to riding. AVERAGE must match DEFAULT_RANK_WEIGHTS. Keep SLOWEST
 * finite, so a walk-only route still ranks.
 */
export const WALKING_WEIGHTS: Record<WalkingPreference, number> = {
  BRISK: 1,
  AVERAGE: 2,
  SLOW: 4,
  SLOWEST: 8
}

/** Rank weights for a walking speed. */
export function weightsForWalking(
  preference: WalkingPreference,
  base: RankWeights = DEFAULT_RANK_WEIGHTS
): RankWeights {
  return { ...base, walkDistanceM: WALKING_WEIGHTS[preference] }
}
