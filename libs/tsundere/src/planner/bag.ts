import { dominates, rankScore, type Criteria, type RankWeights } from './criteria'
import type { PlanInstrument } from './instrument'

/** One non-dominated way to reach a (stop, round). Arriving on two lines is two labels. */
export interface Label<T> {
  criteria: Criteria
  /** The line boarded to get here, or null if walked. Decides whether the next hop is a line change. */
  incomingLine: string | null
  /** Caller's back-pointer. Opaque here. */
  trace: T
}

export interface BagOptions {
  /**
   * Labels to keep per (stop, round). Lossy: a full bag evicts its worst, sparing a line's last
   * label when it can. Without a cap, overlapping TJ corridors never finish.
   */
  maxSize: number
  weights?: RankWeights
  /** Compare labels across lines. Only for the destination, where the journey is over. */
  comparesAcrossLines?: boolean
  /** Optional counters. See PlanInstrument. */
  instrument?: PlanInstrument
}

function sameCriteria(a: Criteria, b: Criteria): boolean {
  return a.boardings === b.boardings
    && a.rideDistanceM === b.rideDistanceM
    && a.walkDistanceM === b.walkDistanceM
    && a.concourseWalkM === b.concourseWalkM
    && a.walks === b.walks
    && a.waitS === b.waitS
    && a.fare === b.fare
}

export class Bag<T> {
  #labels: Label<T>[] = []
  readonly #maxSize: number
  readonly #weights: RankWeights | undefined
  readonly #comparesAcrossLines: boolean
  readonly #instrument: PlanInstrument | undefined

  constructor({ maxSize, weights, comparesAcrossLines = false, instrument }: BagOptions) {
    this.#maxSize = maxSize
    this.#weights = weights
    this.#comparesAcrossLines = comparesAcrossLines
    this.#instrument = instrument
  }

  get size(): number {
    return this.#labels.length
  }

  /** A snapshot, for reading results out. */
  labels(): readonly Label<T>[] {
    return this.#labels
  }

  /**
   * Offer a label. True if kept, which means the stop is worth expanding again. Never create a named
   * function in here: Wrangler's `keep_names` makes each one slow, and this is the hottest path.
   */
  insert(label: Label<T>): boolean {
    /**
     * Compare only labels on the same line. Across lines, TJ 6 deleted the 6V label and with it the
     * one-seat ride to Pasar Santa.
     */
    const acrossLines = this.#comparesAcrossLines
    const line = label.incomingLine

    const instrument = this.#instrument
    if (instrument) {
      instrument.inserts++
      if (this.#labels.length >= this.#maxSize) instrument.saturatedInserts++
    }

    for (const existing of this.#labels) {
      if (!acrossLines && existing.incomingLine !== line) continue
      if (dominates(existing.criteria, label.criteria)) {
        if (instrument) instrument.rejectedByDominance++
        return false
      }
      // Skip exact duplicates. Compare the criteria directly; "neither dominates" is also true of a
      // real tradeoff.
      if (sameCriteria(existing.criteria, label.criteria)) {
        if (instrument) instrument.rejectedByDuplicate++
        return false
      }
    }

    // Compact in place; `filter` allocates on the hottest path.
    let kept = 0
    for (let i = 0; i < this.#labels.length; i++) {
      const existing = this.#labels[i]!
      const comparable = acrossLines || existing.incomingLine === line
      if (!comparable || !dominates(label.criteria, existing.criteria)) this.#labels[kept++] = existing
    }
    if (instrument) {
      instrument.dominatedOut += this.#labels.length - kept
      instrument.acceptedInserts++
    }
    this.#labels.length = kept
    this.#labels.push(label)

    if (this.#labels.length > this.#maxSize) {
      // Spare a line's last label, or eviction undoes the per-line dominance above. Not at the
      // destination, where the line no longer matters.
      let worstIndex = -1
      let worstScore = -Infinity
      let fallbackIndex = 0
      let fallbackScore = -Infinity
      for (let i = 0; i < this.#labels.length; i++) {
        const candidate = this.#labels[i]!
        const score = rankScore(candidate.criteria, this.#weights)
        if (score > fallbackScore) {
          fallbackScore = score
          fallbackIndex = i
        }
        if (this.#comparesAcrossLines || this.#hasAnotherOnLine(i)) {
          if (score > worstScore) {
            worstScore = score
            worstIndex = i
          }
        }
      }
      // Every label is its line's last, so drop the worst. The cap must hold.
      if (worstIndex === -1) worstIndex = fallbackIndex
      const evicted = this.#labels[worstIndex]!
      this.#labels.splice(worstIndex, 1)
      if (instrument) {
        instrument.evictions++
        if (evicted === label) instrument.selfEvictions++
        // Runs only when the bag is full.
        if (!this.#comparesAcrossLines
          && !this.#labels.some(l => l.incomingLine === evicted.incomingLine)) {
          instrument.evictionsLeavingLineEmpty++
        }
      }
      // The offered label was the one evicted, so nothing changed.
      if (evicted === label) return false
    }

    return true
  }

  /** Whether another label shares index `at`'s line. A scan beats a Map at this size. */
  #hasAnotherOnLine(at: number): boolean {
    const line = this.#labels[at]!.incomingLine
    for (let i = 0; i < this.#labels.length; i++) {
      if (i !== at && this.#labels[i]!.incomingLine === line) return true
    }
    return false
  }

  /** True when anything here dominates `criteria`. For target pruning. */
  isDominated(criteria: Criteria): boolean {
    for (const existing of this.#labels) {
      if (dominates(existing.criteria, criteria)) return true
    }
    return false
  }
}
