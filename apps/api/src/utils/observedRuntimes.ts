import { inWindow, type RouteLeg, type ServiceWindow } from '@commute/tsundere'
import { TJ_RUNTIME_BLOCKS, TJ_RUNTIMES, type TjRuntimeLine } from '../db/data/runtimes.planner'
import type { ServiceDay } from '../db/data/service-hours'
import { findInterliningLineCodes } from './interlining'
import { dayTypeOf } from './observedHeadways'
import { stationCodeOf } from './ids'
import { expectedWaitS } from './tjWaits'

// Estimate TransJakarta ride times from observed ones. Never stamp these on a leg; clients read leg
// times as timetable facts. See docs/tj-observed-timings.md.

type RideLeg = Extract<RouteLeg, { type: 'RIDE' }>

/** Median, or p75 for a cautious arrival. */
export type RuntimeStatistic = 'median' | 'p75'

/** Share of a leg that must be measured before the rest is extrapolated. */
export const MIN_PRICED_SHARE = 0.5

const DAY_S = 86_400

/** First hour of each block ('07-10' is 7). */
const BLOCK_STARTS = TJ_RUNTIME_BLOCKS.map(label => Number(label.slice(0, 2)))

/** The block a moment falls in. Wraps past midnight. */
export function blockAt(clockS: number): number {
  const hour = Math.floor((((clockS % DAY_S) + DAY_S) % DAY_S) / 3600)
  let block = 0
  BLOCK_STARTS.forEach((start, b) => {
    if (hour >= start) block = b
  })
  return block
}

interface HopRef {
  line: TjRuntimeLine
  hop: number
}

let index: Map<string, HopRef> | undefined

/** `${line}|${from}>${to}` to the table and hop position. */
function getIndex(): Map<string, HopRef> {
  if (index) return index
  index = new Map()
  for (const [lineDir, line] of Object.entries(TJ_RUNTIMES)) {
    const code = lineDir.slice(0, lineDir.lastIndexOf('@'))
    for (let hop = 0; hop < line.stops.length - 1; hop++) {
      index.set(`${code}|${line.stops[hop]}>${line.stops[hop + 1]}`, { line, hop })
    }
  }
  return index
}

export interface TjEstimateInputs {
  day: ServiceDay
  /** The search's headway map. */
  headways: ReadonlyMap<string, number>
  /** Service windows for the day. */
  serviceHours: ReadonlyMap<string, ServiceWindow>
  /** Observed headways in force. Off waits half a headway. */
  observed?: boolean
  statistic?: RuntimeStatistic
}

/**
 * Expected wait and ride for one TJ leg, or null when it can't be estimated. Sums hop medians by
 * the block the clock is in, then corrects the median's bias.
 */
export function estimateTjLeg(leg: RideLeg, atS: number, inputs: TjEstimateInputs): { waitS: number, rideS: number } | null {
  if (leg.operator !== 'TJ' || leg.stationIds.length < 2) return null
  const openAt = (lineCode: string, clockS: number) => {
    const window = inputs.serviceHours.get(lineCode)
    return !window || inWindow(((clockS % DAY_S) + DAY_S) % DAY_S, window)
  }
  const sharing = findInterliningLineCodes('TJ', leg.stationIds.map(id => stationCodeOf('TJ', id)))
  const serving = [leg.lineCode, ...sharing.filter(code => code !== leg.lineCode)].filter(code => openAt(code, atS))
  if (serving.length === 0) return null

  const wait = expectedWaitS(serving, leg.fromStationId, leg.stationIds[1]!, {
    day: inputs.day,
    clockS: atS,
    headways: inputs.headways,
    observed: inputs.observed ?? true
  })
  if (wait === undefined) return null
  const waitS = Math.round(wait)
  const boardS = atS + waitS
  if (!serving.some(code => openAt(code, boardS))) return null

  for (const lineCode of serving) {
    const rideS = rideOn(lineCode, leg, boardS, inputs)
    if (rideS !== null) return { waitS, rideS }
  }
  return null
}

/** The ride on one line, or null when the table can't price it. */
function rideOn(lineCode: string, leg: RideLeg, boardS: number, inputs: TjEstimateInputs): number | null {
  const dayType = dayTypeOf(inputs.day)
  const statistic = inputs.statistic ?? 'median'
  const idx = getIndex()
  let clockS = boardS
  let measuredS = 0
  let measuredM = 0
  let unmeasuredM = 0
  let line: TjRuntimeLine | undefined
  for (let i = 0; i < leg.stationIds.length - 1; i++) {
    const ref = idx.get(`${lineCode}|${leg.stationIds[i]}>${leg.stationIds[i + 1]}`)
    if (!ref) return null
    line = ref.line
    const metres = ref.line.metres[ref.hop]!
    const bucket = ref.line[dayType][blockAt(clockS)]
    const seconds = bucket ? (statistic === 'p75' ? bucket.p75 : bucket.s)[ref.hop]! : 0
    if (seconds > 0) {
      measuredS += seconds
      measuredM += metres
      clockS += seconds
    } else {
      // Unknown metres have no price.
      if (metres <= 0) return null
      unmeasuredM += metres
    }
  }
  if (measuredM <= 0 || measuredM < MIN_PRICED_SHARE * (measuredM + unmeasuredM)) return null

  let rideS = measuredS + unmeasuredM * (measuredS / measuredM)
  if (statistic === 'median' && line) {
    const bias = line[dayType][blockAt(boardS)]?.bias ?? 1
    const interior = Math.max(1, line.stops.length - 3)
    rideS *= 1 + (bias - 1) * Math.min(1, (leg.stationIds.length - 1) / interior)
  }
  return Math.round(rideS)
}
