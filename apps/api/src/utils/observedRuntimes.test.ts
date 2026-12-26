import { describe, expect, it } from 'vitest'
import type { RouteLeg } from '@commute/tsundere'
import { TJ_RUNTIMES } from '../db/data/runtimes.planner'
import { blockAt, budgetTjLeg, budgetWaitS, estimateTjLeg, MIN_PRICED_SHARE } from './observedRuntimes'
import { findInterliningLineCodes } from './interlining'
import { tjDirOf } from './tjHops'
import { bunchingFactor } from './tjWaits'

// Take fixtures from the generated table, so a refit doesn't break them.

type RideLeg = Extract<RouteLeg, { type: 'RIDE' }>

const leg = (lineCode: string, stationIds: string[]): RideLeg => ({
  type: 'RIDE',
  lineCode,
  operator: 'TJ',
  fromStationId: stationIds[0]!,
  toStationId: stationIds.at(-1)!,
  stationIds,
  distanceM: 0
})

const at = (h: number, m = 0) => h * 3600 + m * 60
const MIDDAY = 3 // the 10-16 block

/** A line that prices hops 1..4 on a weekday midday. */
const [lineDir, line] = Object.entries(TJ_RUNTIMES).find(([, l]) => l.WD[MIDDAY] && l.WD[MIDDAY].s.slice(1, 5).every(s => s > 0))!
const code = lineDir.slice(0, lineDir.lastIndexOf('@'))
const bucket = line.WD[MIDDAY]!
const stops = line.stops.slice(1, 6)
const inputs = { day: 'WD' as const, headways: new Map([[code, 600]]), serviceHours: new Map() }

describe('blockAt', () => {
  it('maps the clock onto the runtime blocks, wrapping past midnight', () => {
    expect(blockAt(at(4, 59))).toBe(0)
    expect(blockAt(at(5))).toBe(1)
    expect(blockAt(at(9, 59))).toBe(2)
    expect(blockAt(at(12))).toBe(3)
    expect(blockAt(at(19))).toBe(4)
    expect(blockAt(at(23))).toBe(5)
    expect(blockAt(at(25))).toBe(0)
  })
})

describe('estimateTjLeg', () => {
  const bunching = bunchingFactor('WD', at(12), `${code}@${tjDirOf(code, stops[0]!, stops[1]!)}`)

  it('waits half the headway scaled by bunching, then rides the hops\' medians with the line\'s bias', () => {
    const estimate = estimateTjLeg(leg(code, stops), at(12), inputs)!
    const sum = bucket.s.slice(1, 5).reduce((a, b) => a + b, 0)
    const interior = Math.max(1, line.stops.length - 3)
    const factor = 1 + (bucket.bias - 1) * Math.min(1, 4 / interior)
    expect(estimate.waitS).toBe(Math.round(300 * bunching))
    expect(estimate.rideS).toBe(Math.round(sum * factor))
  })

  it('sums the p75s, unbiased, for the cautious variant', () => {
    const estimate = estimateTjLeg(leg(code, stops), at(12), { ...inputs, statistic: 'p75' })!
    expect(estimate.rideS).toBe(bucket.p75.slice(1, 5).reduce((a, b) => a + b, 0))
  })

  it('prefers the stop\'s own headway over the line\'s', () => {
    const headways = new Map([[code, 600], [`${code}@${stops[0]}`, 240]])
    expect(estimateTjLeg(leg(code, stops), at(12), { ...inputs, headways })!.waitS).toBe(Math.round(120 * bunching))
  })

  // 6 runs the same road, so price the leg on 6.
  it('prices the ride on another line of a shared stretch the boarded one cannot', () => {
    const shared = ['TJ-H00098P', 'TJ-H00114P', 'TJ-H00215P']
    const headways = new Map([['13E', 600], ['6', 600]])
    const on13E = estimateTjLeg(leg('13E', shared), at(12), { ...inputs, headways })
    const on6 = estimateTjLeg(leg('6', shared), at(12), { ...inputs, headways })
    expect(on13E).not.toBeNull()
    expect(on13E!.rideS).toBe(on6!.rideS)
  })

  it('gives up when the line has closed by the time a bus would come', () => {
    const serviceHours = new Map([[code, [at(5), at(12, 2)] as [number, number]]])
    expect(estimateTjLeg(leg(code, stops), at(12), { ...inputs, serviceHours })).toBeNull()
    expect(estimateTjLeg(leg(code, stops), at(11), { ...inputs, serviceHours })).not.toBeNull()
  })

  it('gives up without a headway, on a pair the table does not know, and off TransJakarta', () => {
    expect(estimateTjLeg(leg(code, stops), at(12), { ...inputs, headways: new Map() })).toBeNull()
    expect(estimateTjLeg(leg(code, [stops[1]!, stops[0]!]), at(12), inputs)).toBeNull()
    expect(estimateTjLeg({ ...leg(code, stops), operator: 'KCI' }, at(12), inputs)).toBeNull()
  })

  /** A hole between two measured hops, if there is one. */
  const hole = (() => {
    for (const [ld, l] of Object.entries(TJ_RUNTIMES)) {
      for (const [b, bk] of l.WD.entries()) {
        const i = bk?.s.findIndex((s, k) => s === 0 && k > 0 && bk.s[k - 1]! > 0 && (bk.s[k + 1] ?? 0) > 0 && l.metres[k]! > 0) ?? -1
        if (i > 0) return { lineCode: ld.slice(0, ld.lastIndexOf('@')), line: l, block: b, i }
      }
    }
    return undefined
  })()

  it.skipIf(!hole)('prices an unmeasured hop at the leg\'s own pace only while most of it is measured', () => {
    const { lineCode, line: l, block, i } = hole!
    // Mid-block, so the wait doesn't leave the block.
    const clock = [at(1), at(5, 30), at(8), at(12), at(17), at(21)][block]!
    const around = leg(lineCode, l.stops.slice(i - 1, i + 3))
    const measuredM = l.metres[i - 1]! + l.metres[i + 1]!
    const result = estimateTjLeg(around, clock, { ...inputs, headways: new Map([[lineCode, 600]]) })
    if (measuredM >= MIN_PRICED_SHARE * (measuredM + l.metres[i]!)) {
      const bk = l.WD[block]!
      const measuredS = bk.s[i - 1]! + bk.s[i + 1]!
      const priced = measuredS + l.metres[i]! * (measuredS / measuredM)
      expect(result!.rideS).toBeGreaterThanOrEqual(Math.round(priced))
    } else {
      expect(result).toBeNull()
    }
  })
})

describe('budgetWaitS', () => {
  it('allows 1.5 headways, or one on long headways', () => {
    expect(budgetWaitS('9', 600)).toBe(900)
    expect(budgetWaitS('9', 1200)).toBe(1200)
  })
  it('allows more on lines that ran late too often', () => {
    for (const lineCode of ['1', '3F', '4D']) expect(budgetWaitS(lineCode, 600)).toBeCloseTo(1200)
    expect(budgetWaitS('12', 600)).toBe(1800)
  })
})

describe('budgetTjLeg', () => {
  /** A stretch no other line shares, so the wait is this line's alone. */
  const [aloneDir, alone] = Object.entries(TJ_RUNTIMES).find(([lineDir, l]) => {
    const own = lineDir.slice(0, lineDir.lastIndexOf('@'))
    return l.WD[MIDDAY]?.s.slice(1, 5).every(s => s > 0) && l.WD[0]?.s.slice(1, 5).every(s => s > 0)
      && budgetWaitS(own, 600) === 900
      && findInterliningLineCodes('TJ', l.stops.slice(1, 6).map(id => id.slice(3))).length === 1
  })!
  const own = aloneDir.slice(0, aloneDir.lastIndexOf('@'))
  const ride = leg(own, alone.stops.slice(1, 6))
  const open = { day: 'WD' as const, serviceHours: new Map() }
  const every = (seconds: number) => () => new Map([[own, seconds]])

  it('allows for a slow bus: more wait than expected, and the p75 ride', () => {
    const budget = budgetTjLeg(ride, at(12), { ...open, headwaysAt: every(600) })!
    expect(budget).toEqual({ waitS: 900, rideS: alone.WD[MIDDAY]!.p75.slice(1, 5).reduce((a, b) => a + b, 0) })
    const expected = estimateTjLeg(ride, at(12), { ...open, headways: every(600)() })!
    expect(budget.waitS).toBeGreaterThan(expected.waitS)
  })
  it('reads the headway at the hour of the wait, past midnight too', () => {
    const headwaysAt = (hour: number) => new Map([[own, hour < 5 ? 1800 : 300]])
    expect(budgetTjLeg(ride, at(2), { ...open, headwaysAt })!.waitS).toBe(1800)
    expect(budgetTjLeg(ride, at(26), { ...open, headwaysAt })!.waitS).toBe(1800)
    expect(budgetTjLeg(ride, at(-1), { ...open, headwaysAt })!.waitS).toBe(450)
  })
  it('waits for whichever line comes sooner on a shared stretch', () => {
    const shared = Object.entries(TJ_RUNTIMES).flatMap(([lineDir, l]) => {
      const code = lineDir.slice(0, lineDir.lastIndexOf('@'))
      const stops = l.stops.slice(1, 4)
      const other = findInterliningLineCodes('TJ', stops.map(id => id.slice(3))).find(found => found !== code && budgetWaitS(found, 600) === 900)
      return other && budgetWaitS(code, 600) === 900 && l.WD[MIDDAY]?.s.slice(1, 3).every(s => s > 0) ? [{ code, stops, other }] : []
    })[0]!
    const headwaysAt = () => new Map([[shared.code, 900], [shared.other, 400]])
    expect(budgetTjLeg(leg(shared.code, shared.stops), at(12), { ...open, headwaysAt })!.waitS).toBe(600)
  })
  it('gives nothing when the line is closed, closes during the wait, or has no headway', () => {
    const until = (h: number) => new Map([[own, [at(5), at(h)] as [number, number]]])
    expect(budgetTjLeg(ride, at(23), { ...open, serviceHours: until(22), headwaysAt: every(600) })).toBeNull()
    expect(budgetTjLeg(ride, at(21, 50), { ...open, serviceHours: until(22), headwaysAt: every(600) })).toBeNull()
    expect(budgetTjLeg(ride, at(12), { ...open, headwaysAt: () => new Map() })).toBeNull()
  })
})
