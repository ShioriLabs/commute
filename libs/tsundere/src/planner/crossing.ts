/**
 * Level crossings inside a station. At Sudirman, LRT exit C lands on platform 1, and trains towards
 * Manggarai leave from platform 2, over a crossing that shuts for every train: the rider's own, and
 * KA Bandara passing through. Seen on site (2026-11-11): shuts one to two minutes before a train,
 * opens ten seconds after. The other way is round by the concourse. Each train gets a cutoff, the
 * latest clock at the approach that still catches it; earlier is always fine.
 */

import { tripsFrom, type IndexedPattern, type Trip, type TripIndex } from './trips'

/** A train running through a station without stopping, timed between its neighbours. */
export interface PassingLine {
  lineCode: string
  /** The stop before the station; `fraction` is measured from here. */
  from: string
  /** The stop after it. Must be next to `from` on the pattern, in either order. */
  to: string
  /** Where the station sits between `from` and `to`, as a share of the run time. */
  fraction: number
}

export interface LevelCrossing {
  /** The transfer leg that lands on the near side, as `from>to`. */
  transfer: string
  /** The station the crossing is in. */
  station: string
  /** Next stops of trains from the far platform. Others need no crossing. */
  farSideNextStops: readonly string[]
  /** Metres across the tracks. */
  crossWalkM: number
  /** Metres round by the concourse instead. */
  concourseDetourM: number
  /** How long before a train the crossing shuts. */
  leadS: number
  /** How long after a train it opens. */
  clearS: number
  /** Assumed dwell where the feed has no arrivals (KCI). */
  dwellS: number
  passing: readonly PassingLine[]
}

/**
 * PLACEHOLDERS until timed on site; only `leadS` and `clearS` were observed. `fraction` comes from
 * Commuter Line run times (4:00 of 4:30).
 */
export const LEVEL_CROSSINGS: readonly LevelCrossing[] = [
  {
    transfer: 'LRTJBDB-DKA>KCI-SUD',
    station: 'KCI-SUD',
    farSideNextStops: ['KCI-MRI'],
    crossWalkM: 25, // UNMEASURED
    concourseDetourM: 250, // UNMEASURED
    leadS: 120,
    clearS: 10,
    dwellS: 30, // UNMEASURED
    passing: [{ lineCode: 'A', from: 'KCI-MRI', to: 'KCI-SUDB', fraction: 0.9 }] // fraction UNMEASURED
  }
]

const BY_TRANSFER = new Map(LEVEL_CROSSINGS.map(crossing => [crossing.transfer, crossing]))

/** The crossing a transfer leg lands in front of, if any. */
export const crossingForTransfer = (fromStationId: string, toStationId: string): LevelCrossing | undefined =>
  BY_TRANSFER.get(`${fromStationId}>${toStationId}`)

/** Whether boarding this leg means crossing to the far platform. */
export const boardsOnFarSide = (crossing: LevelCrossing, stationIds: readonly string[]): boolean =>
  stationIds[0] === crossing.station && crossing.farSideNextStops.includes(stationIds[1] ?? '')

/** Merged closures, sorted: each `[start, end]`. */
type Blocks = readonly (readonly [number, number])[]

/** Every train's closure, merged. Memoised per index and day mask. */
const blockCache = new WeakMap<TripIndex, Map<string, Blocks>>()

export function closureBlocks(trips: TripIndex, crossing: LevelCrossing, dayMask: number): Blocks {
  let perIndex = blockCache.get(trips)
  if (!perIndex) {
    perIndex = new Map()
    blockCache.set(trips, perIndex)
  }
  const key = `${crossing.transfer}|${dayMask}`
  const cached = perIndex.get(key)
  if (cached) return cached

  const intervals: [number, number][] = []
  const runs = (trip: Trip) => (trip.dayMask & dayMask) !== 0

  // Trains that stop here, on either track.
  for (const pattern of trips.byStop.get(crossing.station) ?? []) {
    const at = pattern.stopIndex.get(crossing.station)!
    for (const trip of pattern.trips) {
      if (!runs(trip)) continue
      const departureS = trip.departuresS[at]!
      const arrivalS = trip.arrivalsS?.[at] ?? departureS - crossing.dwellS
      intervals.push([arrivalS - crossing.leadS, departureS + crossing.clearS])
    }
  }

  // Trains that pass through.
  for (const passing of crossing.passing) {
    for (const pattern of trips.byLine.get(passing.lineCode) ?? []) {
      const from = pattern.stopIndex.get(passing.from)
      const to = pattern.stopIndex.get(passing.to)
      if (from === undefined || to === undefined || Math.abs(from - to) !== 1) continue
      for (const trip of pattern.trips) {
        if (!runs(trip)) continue
        const fromS = trip.departuresS[from]!
        const toS = trip.departuresS[to]!
        const passS = fromS + passing.fraction * (toS - fromS)
        intervals.push([passS - crossing.leadS, passS + crossing.clearS])
      }
    }
  }

  intervals.sort((a, b) => a[0] - b[0])
  const blocks: [number, number][] = []
  for (const [start, end] of intervals) {
    const last = blocks.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else blocks.push([start, end])
  }
  perIndex.set(key, blocks)
  return blocks
}

/** The block containing `atS`, or undefined when the crossing is open. */
function blockAt(blocks: Blocks, atS: number): readonly [number, number] | undefined {
  let low = 0
  let high = blocks.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (blocks[mid]![1] < atS) low = mid + 1
    else high = mid
  }
  const block = blocks[low]
  return block && block[0] <= atS ? block : undefined
}

/** When a rider at the approach catches one train, and which way. */
export interface CrossingCutoff {
  /** The latest clock that catches it, either way. */
  cutoffS: number
  /** The latest clock that catches it over the crossing. */
  crossingCutoffS: number
}

/**
 * One train's cutoffs, leaving the far platform at `departureS`. Over the tracks, the rider must
 * cross before the closure that runs into their own train. The concourse never shuts; it is only
 * longer.
 */
export function cutoffFor(
  crossing: LevelCrossing,
  blocks: Blocks,
  arrivalS: number,
  departureS: number,
  walkSecondsAt: (distanceM: number) => number
): CrossingCutoff {
  const ownClosureS = arrivalS - crossing.leadS
  const block = blockAt(blocks, ownClosureS)
  const shutFromS = block ? block[0] : ownClosureS
  const crossingCutoffS = Math.min(shutFromS - 1, departureS - walkSecondsAt(crossing.crossWalkM))
  const concourseCutoffS = departureS - walkSecondsAt(crossing.concourseDetourM)
  return { cutoffS: Math.max(crossingCutoffS, concourseCutoffS), crossingCutoffS }
}

/** When a train on `pattern` stops at the crossing's station. */
export const arrivalAt = (crossing: LevelCrossing, trip: Trip, boardIndex: number): number =>
  trip.arrivalsS?.[boardIndex] ?? trip.departuresS[boardIndex]! - crossing.dwellS

/** Trains a rider at the approach at `clockS` can catch, soonest first, with their cutoffs. */
export function * catchableFrom(
  pattern: IndexedPattern,
  boardIndex: number,
  clockS: number,
  dayMask: number,
  cutoffOf: (trip: Trip) => CrossingCutoff
): Generator<{ trip: Trip, cutoff: CrossingCutoff }> {
  for (const trip of tripsFrom(pattern, boardIndex, clockS, dayMask)) {
    const cutoff = cutoffOf(trip)
    if (clockS <= cutoff.cutoffS) yield { trip, cutoff }
  }
}
