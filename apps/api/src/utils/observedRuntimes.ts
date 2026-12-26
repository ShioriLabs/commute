import { inWindow, type RouteLeg, type ServiceWindow } from '@commute/tsundere'
import { TJ_RUNTIME_BLOCKS, TJ_RUNTIMES, type TjRuntimeLine } from '../db/data/runtimes.planner'
import type { ServiceDay } from '../db/data/service-hours'
import { findInterliningLineCodes } from './interlining'
import { dayTypeOf, plannerHeadways } from './observedHeadways'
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

/** Whether a line runs at a moment. Unknown lines count as open. */
function isOpen(lineCode: string, clockS: number, serviceHours: TjEstimateInputs['serviceHours']): boolean {
  const window = serviceHours.get(lineCode)
  return !window || inWindow(((clockS % DAY_S) + DAY_S) % DAY_S, window)
}

/** Working back from a deadline asks about one leg dozens of times. */
const linesOnLeg = new WeakMap<RideLeg, string[]>()

/** The leg's own line first, then others that cover it, when open. */
function servingLines(leg: RideLeg, atS: number, serviceHours: TjEstimateInputs['serviceHours']): string[] {
  let lines = linesOnLeg.get(leg)
  if (!lines) {
    const sharing = findInterliningLineCodes('TJ', leg.stationIds.map(id => stationCodeOf('TJ', id)))
    linesOnLeg.set(leg, lines = [leg.lineCode, ...sharing.filter(code => code !== leg.lineCode)])
  }
  return lines.filter(code => isOpen(code, atS, serviceHours))
}

/**
 * Expected wait and ride for one TJ leg, or null when it can't be estimated. Sums hop medians by
 * the block the clock is in, then corrects the median's bias.
 */
export function estimateTjLeg(leg: RideLeg, atS: number, inputs: TjEstimateInputs): { waitS: number, rideS: number } | null {
  if (leg.operator !== 'TJ' || leg.stationIds.length < 2) return null
  const serving = servingLines(leg, atS, inputs.serviceHours)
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
  if (!serving.some(code => isOpen(code, boardS, inputs.serviceHours))) return null

  for (const lineCode of serving) {
    const rideS = rideOn(lineCode, leg, boardS, inputs)
    if (rideS !== null) return { waitS, rideS }
  }
  return null
}

/** Budget one headway of wait from here up, 1.5 below. */
const LONG_HEADWAY_S = 20 * 60

/** Extra wait for lines that ran late too often in the backtest. See docs/arrive-by.md. */
const WAIT_MARGIN: Readonly<Record<string, number>> = { '1': 4 / 3, '3F': 4 / 3, '4D': 4 / 3, '12': 2 }

/** The wait to allow for one line when the rider must not be late. */
export function budgetWaitS(lineCode: string, headwayS: number): number {
  return (headwayS >= LONG_HEADWAY_S ? 1 : 1.5) * (WAIT_MARGIN[lineCode] ?? 1) * headwayS
}

export interface TjBudgetInputs extends Pick<TjEstimateInputs, 'day' | 'serviceHours'> {
  /** For tests. Defaults to the planner's. */
  headwaysAt?: (hour: number) => ReadonlyMap<string, number>
}

/**
 * The wait and ride to allow for one TJ leg when working back from a deadline, or null. Late about
 * 1 time in 13. Read the headway at the hour of the wait, not the search's; nights run far fewer buses.
 */
export function budgetTjLeg(leg: RideLeg, atS: number, inputs: TjBudgetInputs): { waitS: number, rideS: number } | null {
  if (leg.operator !== 'TJ' || leg.stationIds.length < 2) return null
  const { day, serviceHours, headwaysAt = (hour: number) => plannerHeadways(day, hour, true) } = inputs
  const headways = headwaysAt(Math.floor((((atS % DAY_S) + DAY_S) % DAY_S) / 3600))
  const serving = servingLines(leg, atS, serviceHours)
  const waits = serving.flatMap((code) => {
    const headwayS = headways.get(`${code}@${leg.fromStationId}`) ?? headways.get(code)
    return headwayS ? [budgetWaitS(code, headwayS)] : []
  })
  if (waits.length === 0) return null
  const waitS = Math.round(Math.min(...waits))
  const boardS = atS + waitS
  if (!serving.some(code => isOpen(code, boardS, serviceHours))) return null

  for (const lineCode of serving) {
    const rideS = rideOn(lineCode, leg, boardS, { day, statistic: 'p75' })
    if (rideS !== null) return { waitS, rideS }
  }
  return null
}

/** The ride on one line, or null when the table can't price it. */
function rideOn(lineCode: string, leg: RideLeg, boardS: number, inputs: Pick<TjEstimateInputs, 'day' | 'statistic'>): number | null {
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
