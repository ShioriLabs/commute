/**
 * Counters for what the search did, for benchmarks. Plain fields, not a callback: Bag.insert is the
 * hot path.
 */
export interface PlanInstrument {
  // bag pressure
  /** Labels offered to any bag. */
  inserts: number
  /** Offers that beat dominance, counted before eviction. Subtract `selfEvictions` for those that stayed. */
  acceptedInserts: number
  /** Offers dominated by a label already there. */
  rejectedByDominance: number
  /** Exact duplicates. */
  rejectedByDuplicate: number
  /** Labels removed because a newcomer dominated them. */
  dominatedOut: number
  /** Offers to a bag already at maxSize. */
  saturatedInserts: number
  /** Labels dropped only to respect maxSize. */
  evictions: number
  /** Evictions of the label just offered. */
  selfEvictions: number
  /** Evictions that took a line's last label. */
  evictionsLeavingLineEmpty: number

  // search shape
  /** Edges examined. */
  adjacencyLookups: number
  /** Labels taken off a bag and expanded. */
  labelsExpanded: number
  /** Hops cut by the boardings slack. A heuristic. */
  boardingsBoundPrunes: number
  /** Hops cut because a finished journey dominates them. */
  targetPrunes: number
  /** Hops cut for needing a boarding past the last round. */
  roundBudgetPrunes: number
  /** Highest round reached. Tells whether maxRounds binds. */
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
