import { OBSERVED_CV_PROFILE } from '../db/data/headways.observed'
import { SHARED_CV, SHARED_CV_BLOCKS } from '../db/data/headways.shared'
import type { ServiceDay } from '../db/data/service-hours'
import { dayTypeOf } from './observedHeadways'
import { sharedKey, tjDirOf } from './tjHops'

// How long a rider waits. TJ buses bunch, so h(1 + CV²)/2, pooled over lines on a shared stretch.
// Everything else waits half a headway. See docs/adr/tj-shared-waits.md.

const DAY_S = 86_400
const hourOf = (clockS: number) => Math.floor((((clockS % DAY_S) + DAY_S) % DAY_S) / 3600)

/** Cap the CV, so a wait averages one headway at most. Higher ones come from service starting or stopping. */
export const MAX_WAIT_CV = 1

/** (1 + CV²) for a line-direction, from this hour or a neighbouring one. 1 without data. */
export function bunchingFactor(dayType: 'WD' | 'WE', clockS: number, lineDir: string): number {
  const hour = hourOf(clockS)
  for (const h of [hour, (hour + 23) % 24, (hour + 1) % 24]) {
    const cv = OBSERVED_CV_PROFILE[`${dayType}:${h}:${lineDir}`]
    if (cv !== undefined) return 1 + Math.min(cv, MAX_WAIT_CV) ** 2
  }
  return 1
}

/** First hour of each block ('07-10' is 7). */
const SHARED_BLOCK_STARTS = SHARED_CV_BLOCKS.map(label => Number(label.slice(0, 2)))

function sharedBlockAt(clockS: number): number {
  const hour = hourOf(clockS)
  let block = 0
  SHARED_BLOCK_STARTS.forEach((start, b) => {
    if (hour >= start) block = b
  })
  return block
}

/** For stretches without a fitted CV: merged lines approach a Poisson stream. */
export const UNFITTED_SHARED_CV = 1

/** Match plan.ts DEFAULTS.defaultHeadwayS. */
export const DEFAULT_HEADWAY_S = 900

export interface WaitContext {
  day: ServiceDay
  /** Picks the hour of bunching data, in seconds since midnight. */
  clockS: number
  /** The search's map: `line@stop`, then `line`. */
  headways: ReadonlyMap<string, number>
  /** Off means half a headway. */
  observed: boolean
}

const headwayOf = (headways: ReadonlyMap<string, number>, line: string, stop: string) =>
  headways.get(`${line}@${stop}`) ?? headways.get(line)

/**
 * Expected seconds to board any of `lines` at `stop` towards `next`. `lines[0]` is boarded. Never
 * longer than the best single line's wait.
 */
export function expectedWaitS(
  lines: readonly string[],
  stop: string,
  next: string,
  ctx: WaitContext,
  fallbackHeadwayS?: number
): number | undefined {
  const boarded = lines[0]
  if (boarded === undefined) return undefined
  if (!ctx.observed || !stop.startsWith('TJ-')) {
    const h = headwayOf(ctx.headways, boarded, stop) ?? fallbackHeadwayS
    return h === undefined ? undefined : h / 2
  }

  const dayType = dayTypeOf(ctx.day)
  let rate = 0
  let best = Infinity
  for (const line of lines) {
    const h = headwayOf(ctx.headways, line, stop) ?? fallbackHeadwayS
    if (h === undefined || h <= 0) continue
    rate += 1 / h
    const dir = tjDirOf(line, stop, next)
    const wait = (h / 2) * (dir ? bunchingFactor(dayType, ctx.clockS, `${line}@${dir}`) : 1)
    if (wait < best) best = wait
  }
  if (rate === 0) return undefined
  if (lines.length === 1) return best

  const key = sharedKey(stop, next, lines)
  const cv = SHARED_CV[`${dayType}:${sharedBlockAt(ctx.clockS)}:${key}`] ?? UNFITTED_SHARED_CV
  return Math.min(best, (1 / rate / 2) * (1 + cv * cv))
}
