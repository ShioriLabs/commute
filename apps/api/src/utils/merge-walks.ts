import type { FareResultLeg, FareResultTransferLeg } from '@commute/schemas'
import type { WalkNotes } from 'utils/journey-notes'

// Merge back-to-back walks into one leg, rounded up. Keep each hop in `hopsM` for timing;
// `stripWalkHops` removes it from responses.

/** Round to WALK_STEP_NEAR below this, WALK_STEP_FAR from it. */
const WALK_NEAR_LIMIT_M = 500
const WALK_STEP_NEAR_M = 50
const WALK_STEP_FAR_M = 100

/** Round up to 50 m below 500 m, else to 100 m. */
export function roundWalkM(distanceM: number): number {
  const step = distanceM < WALK_NEAR_LIMIT_M ? WALK_STEP_NEAR_M : WALK_STEP_FAR_M
  return Math.ceil(distanceM / step) * step
}

/** Never fold a paid corridor; it has its own fare row. */
const isPlainWalk = (leg: FareResultLeg): leg is FareResultTransferLeg =>
  leg.type === 'TRANSFER' && leg.fare === undefined && leg.corridorLabel === undefined

/** A merged walk as cached. */
export type CachedWalkLeg = FareResultTransferLeg & WalkNotes & { hopsM?: readonly number[] }

/** The hops of a merged walk, if it is one. */
export const hopsOf = (leg: FareResultLeg): readonly number[] | undefined =>
  leg.type === 'TRANSFER' ? (leg as CachedWalkLeg).hopsM : undefined

export interface MergedWalks {
  legs: FareResultLeg[]
  /** Subtract from the transfer count. */
  absorbed: number
}

/** A lone walk keeps its exact distance. */
export function mergeConsecutiveWalks(legs: readonly FareResultLeg[]): MergedWalks {
  const merged: FareResultLeg[] = []
  let absorbed = 0

  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i]!
    if (!isPlainWalk(leg)) {
      merged.push(leg)
      continue
    }

    const run: FareResultTransferLeg[] = [leg]
    while (i + 1 < legs.length && isPlainWalk(legs[i + 1]!)) {
      run.push(legs[++i] as FareResultTransferLeg)
    }

    if (run.length === 1) {
      merged.push(leg)
      continue
    }

    const hopsM = run.flatMap(walk => hopsOf(walk) ?? [walk.distanceM])
    const walk: CachedWalkLeg = {
      type: 'TRANSFER',
      from: run[0]!.from,
      to: run.at(-1)!.to,
      distanceM: roundWalkM(hopsM.reduce((sum, hop) => sum + hop, 0)),
      // Out of the first station, into the last. Doors in between are dropped.
      ...(run[0]!.fromExit && { fromExit: run[0]!.fromExit }),
      ...(run.at(-1)!.toExit && { toExit: run.at(-1)!.toExit }),
      ...(run.every(hop => (hop as CachedWalkLeg).noTap) && { noTap: true as const }),
      hopsM
    }
    merged.push(walk)
    absorbed += run.length - 1
  }

  return { legs: merged, absorbed }
}

const withoutHops = (legs: readonly FareResultLeg[]): FareResultLeg[] =>
  legs.map((leg) => {
    if (hopsOf(leg) === undefined) return leg
    const wire: CachedWalkLeg = { ...(leg as CachedWalkLeg) }
    delete wire.hopsM
    return wire
  })

/** Remove `hopsM` from a response body. */
export function stripWalkHops<T>(body: T): T {
  if (typeof body !== 'object' || body === null) return body
  const shaped = body as { legs?: FareResultLeg[], journeys?: { legs: FareResultLeg[] }[] }
  return {
    ...body,
    ...(shaped.legs ? { legs: withoutHops(shaped.legs) } : {}),
    ...(shaped.journeys ? { journeys: shaped.journeys.map(journey => ({ ...journey, legs: withoutHops(journey.legs) })) } : {})
  }
}
