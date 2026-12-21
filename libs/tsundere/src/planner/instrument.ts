/*
 * Counters a caller can hand the planner to find out what the search did.
 *
 * Exposes internal caps and heuristics (maxBagSize, boardings slack, eviction)
 * that otherwise vanish when plan() returns.
 *
 * Plain mutable object with bare numeric fields instead of a callback:
 * Bag.insert is the hot path (36.8% of samples in a profile). A per-insert
 * closure call is megamorphic across call sites, while checking an undefined
 * `instrument` field adds no measurable overhead and allocates nothing.
 *
 * Optional measurement hook; unused in normal routing.
 */
export interface PlanInstrument {
  // bag pressure
  /** Labels offered to any bag. */
  inserts: number
  /**
   * Offers that got past dominance and into the bag.
   *
   * Counted before eviction runs, so an immediately evicted label increments
   * both this and `selfEvictions`. `acceptedInserts - selfEvictions` is the
   * count that stayed.
   */
  acceptedInserts: number
  /** Offers refused because a comparable label already dominated them. */
  rejectedByDominance: number
  /** Offers refused as an exact duplicate on every axis. */
  rejectedByDuplicate: number
  /** Existing labels compacted away because the newcomer dominated them. */
  dominatedOut: number
  /** Offers made to a bag already at maxSize (the cap binding). */
  saturatedInserts: number
  /** Labels dropped purely to respect maxSize. */
  evictions: number
  /** Evictions where the victim was the label just offered. */
  selfEvictions: number
  /**
   * Evictions that left the bag holding nothing on the victim's line.
   *
   * Dominance is scoped per-line so a rival line cannot delete a line's state,
   * but eviction ranks across the whole bag and can still drop a line's last
   * label. This counter measures how often that happens.
   */
  evictionsLeavingLineEmpty: number

  // search shape
  /**
   * Edges examined. The unit the planner's own comments already quote (206 vs
   * 4438 on LRTJBDB-DKA -> LRTJBDB-JTM), so it stays comparable to the record.
   */
  adjacencyLookups: number
  /** Labels taken off a bag and expanded. */
  labelsExpanded: number
  /** Hops cut by the boardings slack (heuristic bound, not exact). */
  boardingsBoundPrunes: number
  /** Hops cut because a finished journey already dominated them. */
  targetPrunes: number
  /** Hops cut for needing a boarding the round budget cannot pay for. */
  roundBudgetPrunes: number
  /** Highest round reached. Says whether maxRounds is binding at all. */
  roundsUsed: number
  /** Labels offered to the destination bag. */
  destinationInserts: number
}

export const newInstrument = (): PlanInstrument => ({
  inserts: 0,
  acceptedInserts: 0,
  rejectedByDominance: 0,
  rejectedByDuplicate: 0,
  dominatedOut: 0,
  saturatedInserts: 0,
  evictions: 0,
  selfEvictions: 0,
  evictionsLeavingLineEmpty: 0,
  adjacencyLookups: 0,
  labelsExpanded: 0,
  boardingsBoundPrunes: 0,
  targetPrunes: 0,
  roundBudgetPrunes: 0,
  roundsUsed: 0,
  destinationInserts: 0
})
