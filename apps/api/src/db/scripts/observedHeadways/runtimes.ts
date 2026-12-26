import type { LineTopology } from '../../data/topology'
import type { DayType } from './aggregate'
import { blockLabel, type DayTrips, RUNTIME_BLOCKS } from './dayTrips'
import { quote } from './render'

// Fit TJ run times and service windows. A hop is OBSERVED (its median), SCALED from the
// best-covered block, or DISTANCE at the line's pace. Drop strata the backtest doesn't vouch for.
// See docs/tj-observed-timings.md.

export const MIN_HOP_N = 30
/** Full trips a block needs to scale hops. */
export const MIN_TRIPS = 10
/** Share of hops with a cell before a pace may price the rest. */
export const MIN_PACE_SHARE = 0.5
/** Held-out hops a truth bucket needs. */
export const MIN_HELD_OUT_HOPS = 5
/** Held-out full trips a truth bucket needs. */
export const MIN_HELD_OUT_TRIPS = 3
/** Truth buckets a stratum needs to be vouched for. */
export const MIN_STRATUM_BUCKETS = 50
/** Cap on correcting summed medians. A bigger gap has another cause. */
export const MAX_TRIP_BIAS = 1.15
/** First and last buses must agree this closely across days. */
export const WINDOW_AGREE_S = 1800
/** Passings a day needs to count as service. */
export const MIN_DAY_PASSINGS = 10

const DAY_TYPES: readonly DayType[] = ['WD', 'WE']

export type Basis = 'OBSERVED' | 'SCALED' | 'DISTANCE'

const sorted = (xs: readonly number[]) => [...xs].sort((a, b) => a - b)
const quantile = (s: readonly number[], q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))]!
const median = (xs: readonly number[]) => quantile(sorted(xs), 0.5)
const naturalCompare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

// geometry

export interface LineGeometry {
  /** Station ids in travel order, without pass-throughs. */
  stops: string[]
  /** Metres of hop i, from cumM. Undefined where unknown. */
  hopMetres: (number | undefined)[]
}

type TopologyLine = Pick<LineTopology, 'operator' | 'lineCode' | 'path' | 'pathReverse'>

/** `${line}@${dir}` to stops and hop lengths, ordered as `buildOrder`. */
export function lineGeometry(topology: readonly TopologyLine[]): Map<string, LineGeometry> {
  const out = new Map<string, LineGeometry>()
  for (const line of topology) {
    if (line.operator !== 'TJ') continue
    const forward = line.path.filter(s => !s.passThrough)
    const total = line.path.at(-1)?.cumM
    const reverse = line.pathReverse
      ? line.pathReverse.filter(s => !s.passThrough).map(s => ({ station: s.station, cumM: s.cumM }))
      : [...forward].reverse().map(s => ({
          station: s.station,
          cumM: s.cumM === undefined || total === undefined ? undefined : total - s.cumM
        }))
    const geometry = (stops: readonly { station: string, cumM?: number }[]): LineGeometry => ({
      stops: stops.map(s => s.station),
      hopMetres: stops.slice(1).map((s, i) => {
        const a = stops[i]!.cumM
        return s.cumM === undefined || a === undefined ? undefined : s.cumM - a
      })
    })
    out.set(`${line.lineCode}@F`, geometry(forward))
    out.set(`${line.lineCode}@R`, geometry(reverse))
  }
  return out
}

// pooling

export interface TripPool {
  /** `${dt}|${line}@${dir}|${hop}|${block}` to hop seconds. */
  hops: Map<string, number[]>
  /** `${dt}|${line}@${dir}|${block}` to trip seconds. */
  trips: Map<string, number[]>
}

export function poolTrips(days: readonly DayTrips[]): TripPool {
  const pool: TripPool = { hops: new Map(), trips: new Map() }
  const add = (map: Map<string, number[]>, key: string, xs: readonly number[]) => {
    const list = map.get(key)
    if (list) list.push(...xs)
    else map.set(key, [...xs])
  }
  for (const day of days) {
    for (const [key, xs] of Object.entries(day.hops)) add(pool.hops, `${day.dayType}|${key}`, xs)
    for (const [key, xs] of Object.entries(day.trips)) add(pool.trips, `${day.dayType}|${key}`, xs)
  }
  return pool
}

// fit

export interface HopCell {
  s: number
  p75: number
  basis: Basis
}

export interface TripCell {
  s: number
  p75: number
  n: number
}

export interface RuntimeFit {
  /** `${dt}|${line}@${dir}|${hop}|${block}` to cell. */
  hops: Map<string, HopCell>
  /** `${dt}|${line}@${dir}|${block}` to full-trip time. */
  trips: Map<string, TripCell>
  /** Hops never seen while a neighbour often was. */
  mismatches: Map<string, number[]>
}

export type StratumFilter = (dt: DayType, block: number, basis: Basis) => boolean

const hopKey = (dt: DayType, ld: string, hop: number, block: number) => `${dt}|${ld}|${hop}|${block}`

/** Hops never reported next to a well-seen one. The topology is probably wrong there. */
function findMismatches(pool: TripPool, ld: string, hopCount: number): number[] {
  const total = (i: number) => {
    let n = 0
    for (const dt of DAY_TYPES) {
      for (let b = 0; b < RUNTIME_BLOCKS.length; b++) n += pool.hops.get(hopKey(dt, ld, i, b))?.length ?? 0
    }
    return n
  }
  const out: number[] = []
  for (let i = 1; i <= hopCount - 2; i++) {
    if (total(i) === 0 && Math.max(total(i - 1), total(i + 1)) >= MIN_HOP_N) out.push(i)
  }
  return out
}

export function fitRuntimes(
  pool: TripPool,
  geometry: ReadonlyMap<string, LineGeometry>,
  allow: StratumFilter = () => true
): RuntimeFit {
  const fit: RuntimeFit = { hops: new Map(), trips: new Map(), mismatches: new Map() }
  for (const [ld, geo] of geometry) {
    const hopCount = geo.stops.length - 1
    if (hopCount < 3) continue
    const mismatches = findMismatches(pool, ld, hopCount)
    if (mismatches.length > 0) fit.mismatches.set(ld, mismatches)

    for (const dt of DAY_TYPES) {
      const tripCells = RUNTIME_BLOCKS.map((_, b) => {
        const xs = pool.trips.get(`${dt}|${ld}|${b}`)
        if (!xs || xs.length < MIN_TRIPS) return undefined
        const s = sorted(xs)
        const cell: TripCell = { s: quantile(s, 0.5), p75: quantile(s, 0.75), n: s.length }
        fit.trips.set(`${dt}|${ld}|${b}`, cell)
        return cell
      })
      let ref = -1
      tripCells.forEach((c, b) => {
        if (c && (ref < 0 || c.n > tripCells[ref]!.n)) ref = b
      })

      const observed = (i: number, b: number): HopCell | undefined => {
        const xs = pool.hops.get(hopKey(dt, ld, i, b))
        if (!xs || xs.length < MIN_HOP_N) return undefined
        const s = sorted(xs)
        return { s: quantile(s, 0.5), p75: quantile(s, 0.75), basis: 'OBSERVED' }
      }

      for (let b = 0; b < RUNTIME_BLOCKS.length; b++) {
        const chosen = new Map<number, HopCell>()
        for (let i = 1; i <= hopCount - 2; i++) {
          const own = observed(i, b)
          if (own) {
            if (allow(dt, b, 'OBSERVED')) chosen.set(i, own)
            continue
          }
          const base = ref >= 0 && ref !== b ? observed(i, ref) : undefined
          const here = tripCells[b], there = ref >= 0 ? tripCells[ref] : undefined
          if (base && here && there && allow(dt, b, 'SCALED')) {
            const ratio = here.s / there.s
            chosen.set(i, { s: Math.round(base.s * ratio), p75: Math.round(base.p75 * ratio), basis: 'SCALED' })
          }
        }

        // Pace for the hops nobody can measure.
        let seconds = 0, seconds75 = 0, metres = 0, priced = 0
        for (const [i, cell] of chosen) {
          const m = geo.hopMetres[i]
          if (m === undefined || m <= 0) continue
          seconds += cell.s
          seconds75 += cell.p75
          metres += m
          priced++
        }
        if (priced > 0 && priced >= MIN_PACE_SHARE * (hopCount - 2) && allow(dt, b, 'DISTANCE')) {
          for (const i of [0, hopCount - 1, ...mismatches]) {
            const m = geo.hopMetres[i]
            if (m === undefined || m <= 0) continue
            chosen.set(i, { s: Math.round(m * seconds / metres), p75: Math.round(m * seconds75 / metres), basis: 'DISTANCE' })
          }
        }
        for (const [i, cell] of chosen) fit.hops.set(hopKey(dt, ld, i, b), cell)
      }
    }
  }
  return fit
}

// backtest

export interface StratumScore {
  dt: DayType
  block: number
  basis: Basis
  buckets: number
  /** Median |log(predicted / held-out median)|. */
  model: number
  baseline: number
}

export interface TripScore {
  dt: DayType
  block: number
  buckets: number
  model: number
  /** The same, corrected by `tripBias`. */
  biased: number
  baseline: number
}

/** Full-trip median over the sum of its hop medians, clamped to [1, MAX_TRIP_BIAS]. */
export function tripBias(
  fit: RuntimeFit,
  geometry: ReadonlyMap<string, LineGeometry>,
  allow: (dt: DayType, block: number) => boolean = () => true
): Map<string, number> {
  const out = new Map<string, number>()
  for (const [key, trip] of fit.trips) {
    const [dt, ld, block] = key.split('|') as [DayType, string, string]
    if (!allow(dt, Number(block))) continue
    const geo = geometry.get(ld)
    if (!geo) continue
    let sum = 0
    let complete = true
    for (let i = 1; i <= geo.stops.length - 3; i++) {
      const cell = fit.hops.get(hopKey(dt, ld, i, Number(block)))
      if (!cell) {
        complete = false
        break
      }
      sum += cell.s
    }
    if (!complete || sum <= 0) continue
    out.set(key, Math.min(MAX_TRIP_BIAS, Math.max(1, trip.s / sum)))
  }
  return out
}

/** The baseline: one pace per line-direction. */
function linePaces(pool: TripPool, geometry: ReadonlyMap<string, LineGeometry>): Map<string, number> {
  const paces = new Map<string, number[]>()
  for (const [key, xs] of pool.hops) {
    const [, ld, hop] = key.split('|') as [string, string, string]
    const geo = geometry.get(ld)
    const m = geo?.hopMetres[Number(hop)]
    if (!geo || m === undefined || m <= 0) continue
    let list = paces.get(ld)
    if (!list) paces.set(ld, list = [])
    for (const s of xs) list.push(s / m)
  }
  return new Map([...paces].map(([ld, xs]) => [ld, median(xs)]))
}

export function backtest(days: readonly DayTrips[], geometry: ReadonlyMap<string, LineGeometry>): {
  strata: StratumScore[]
  trips: TripScore[]
} {
  const hopErr = new Map<string, { model: number[], baseline: number[] }>()
  const tripErr = new Map<string, { model: number[], biased: number[], baseline: number[] }>()
  const push = (map: typeof hopErr, key: string, model: number, baseline: number) => {
    let e = map.get(key)
    if (!e) map.set(key, e = { model: [], baseline: [] })
    e.model.push(model)
    e.baseline.push(baseline)
  }

  for (const held of days) {
    const train = poolTrips(days.filter(d => d !== held))
    const fit = fitRuntimes(train, geometry)
    const bias = tripBias(fit, geometry)
    const paces = linePaces(train, geometry)
    const dt = held.dayType

    for (const [key, xs] of Object.entries(held.hops)) {
      if (xs.length < MIN_HELD_OUT_HOPS) continue
      const [ld, hop, block] = key.split('|') as [string, string, string]
      const geo = geometry.get(ld), pace = paces.get(ld)
      const i = Number(hop), m = geo?.hopMetres[i]
      if (!geo || pace === undefined || m === undefined || m <= 0) continue
      if (i < 1 || i > geo.stops.length - 3) continue
      const cell = fit.hops.get(hopKey(dt, ld, i, Number(block)))
      if (!cell) continue
      const truth = median(xs)
      if (truth <= 0) continue
      push(hopErr, `${dt}|${block}|${cell.basis}`, Math.abs(Math.log(cell.s / truth)), Math.abs(Math.log((m * pace) / truth)))
    }

    for (const [key, xs] of Object.entries(held.trips)) {
      if (xs.length < MIN_HELD_OUT_TRIPS) continue
      const [ld, block] = key.split('|') as [string, string]
      const geo = geometry.get(ld), pace = paces.get(ld)
      if (!geo || pace === undefined) continue
      let predicted = 0, base = 0, complete = true
      for (let i = 1; i <= geo.stops.length - 3; i++) {
        const cell = fit.hops.get(hopKey(dt, ld, i, Number(block)))
        const m = geo.hopMetres[i]
        if (!cell || m === undefined) {
          complete = false
          break
        }
        predicted += cell.s
        base += m * pace
      }
      if (!complete) continue
      const truth = median(xs)
      const corrected = predicted * (bias.get(`${dt}|${ld}|${block}`) ?? 1)
      let e = tripErr.get(`${dt}|${block}`)
      if (!e) tripErr.set(`${dt}|${block}`, e = { model: [], biased: [], baseline: [] })
      e.model.push(Math.abs(Math.log(predicted / truth)))
      e.biased.push(Math.abs(Math.log(corrected / truth)))
      e.baseline.push(Math.abs(Math.log(base / truth)))
    }
  }

  const strata = [...hopErr].map(([key, e]) => {
    const [dt, block, basis] = key.split('|') as [DayType, string, Basis]
    return { dt, block: Number(block), basis, buckets: e.model.length, model: median(e.model), baseline: median(e.baseline) }
  })
  const trips = [...tripErr].map(([key, e]) => {
    const [dt, block] = key.split('|') as [DayType, string]
    return { dt, block: Number(block), buckets: e.model.length, model: median(e.model), biased: median(e.biased), baseline: median(e.baseline) }
  })
  const byStratum = (a: { dt: string, block: number }, b: { dt: string, block: number }) =>
    a.dt.localeCompare(b.dt) || a.block - b.block
  return { strata: strata.sort((a, b) => byStratum(a, b) || a.basis.localeCompare(b.basis)), trips: trips.sort(byStratum) }
}

/** Strata that beat the baseline. DISTANCE can't be scored, so it ships with its block's measured strata. */
export function vouchedStrata(strata: readonly StratumScore[]): StratumFilter {
  const ok = new Set(strata
    .filter(s => s.buckets >= MIN_STRATUM_BUCKETS && s.model < s.baseline)
    .map(s => `${s.dt}|${s.block}|${s.basis}`))
  return (dt, block, basis) => basis === 'DISTANCE' || ok.has(`${dt}|${block}|${basis}`)
}

/** Strata where the trip bias helps; elsewhere it can overfit. */
export function vouchedBias(trips: readonly TripScore[]): (dt: DayType, block: number) => boolean {
  const ok = new Set(trips.filter(t => t.biased < t.model).map(t => `${t.dt}|${t.block}`))
  return (dt, block) => ok.has(`${dt}|${block}`)
}

// service windows

export type WindowDay = 'WD' | 'SAT' | 'SUN'

export interface WindowCell {
  /** Seconds since WIB midnight. */
  first?: number
  last?: number
  /** Seen in NIGHT_HOURS on enough days. */
  allDay?: true
  /** Trusted days behind the value. */
  days: number
}

const secOfDay = (t: number) => Math.round(((t + 7 * 3_600_000) % 86_400_000) / 1000)

/** Median of the values that agree within WINDOW_AGREE_S, when there are enough. */
function agreed(xs: readonly number[], minDays: number): { value: number, days: number } | undefined {
  if (xs.length < minDays) return undefined
  const m = median(xs)
  const near = xs.filter(x => Math.abs(x - m) <= WINDOW_AGREE_S)
  if (near.length < minDays || near.length < (2 / 3) * xs.length) return undefined
  return { value: median(near), days: near.length }
}

/** First and last bus per line-direction and day. Needs 3 agreeing weekdays or both weekend days. */
export function fitWindows(days: readonly DayTrips[]): Map<string, Partial<Record<WindowDay, WindowCell>>> {
  const edges = new Map<string, { firsts: number[], lasts: number[], ran: number, nights: number }>()
  for (const day of days) {
    for (const [ld, e] of Object.entries(day.edges)) {
      if (e.count < MIN_DAY_PASSINGS) continue
      const key = `${ld}|${day.serviceDay}`
      let entry = edges.get(key)
      if (!entry) edges.set(key, entry = { firsts: [], lasts: [], ran: 0, nights: 0 })
      entry.ran++
      if (e.night) entry.nights++
      if (e.firstOk) entry.firsts.push(secOfDay(e.first))
      if (e.lastOk) entry.lasts.push(secOfDay(e.last))
    }
  }
  const out = new Map<string, Partial<Record<WindowDay, WindowCell>>>()
  for (const [key, { firsts, lasts, ran, nights }] of edges) {
    const [ld, sd] = key.split('|') as [string, WindowDay]
    const minDays = sd === 'WD' ? 3 : 2
    const first = agreed(firsts, minDays), last = agreed(lasts, minDays)
    let cell: WindowCell
    if (nights >= minDays && nights >= (2 / 3) * ran) {
      cell = { allDay: true, days: nights }
    } else if (!first && !last) {
      continue
    } else {
      cell = { days: Math.min(first?.days ?? Infinity, last?.days ?? Infinity) }
      if (first) cell.first = first.value
      if (last) cell.last = last.value
    }
    let entry = out.get(ld)
    if (!entry) out.set(ld, entry = {})
    entry[sd] = cell
  }
  return out
}

// render

export interface RuntimesInput {
  fit: RuntimeFit
  windows: ReadonlyMap<string, Partial<Record<WindowDay, WindowCell>>>
  geometry: ReadonlyMap<string, LineGeometry>
  range: { from: string, to: string }
  dayCounts: Record<WindowDay, number>
}

const stationId = (stop: string) => `TJ-${stop}`

export function renderRuntimes(input: RuntimesInput): string {
  const hopRows: [string, string][] = []
  for (const [key, cell] of input.fit.hops) {
    const [dt, ld, hop, block] = key.split('|') as [DayType, string, string, string]
    const stops = input.geometry.get(ld)!.stops
    const i = Number(hop)
    hopRows.push([
      `${dt}:${blockLabel(Number(block))}:${ld}:${stationId(stops[i]!)}>${stationId(stops[i + 1]!)}`,
      `[${cell.s}, ${cell.p75}, ${quote(cell.basis)}]`
    ])
  }
  const tripRows: [string, string][] = [...input.fit.trips].map(([key, cell]) => {
    const [dt, ld, block] = key.split('|') as [DayType, string, string]
    return [`${dt}:${blockLabel(Number(block))}:${ld}`, `[${cell.s}, ${cell.p75}, ${cell.n}]`]
  })
  const windowRows: [string, string][] = [...input.windows].map(([ld, byDay]) => {
    const parts = (['WD', 'SAT', 'SUN'] as const).flatMap((sd) => {
      const c = byDay[sd]
      if (!c) return []
      const fields = [
        c.first !== undefined ? `first: ${c.first}` : undefined,
        c.last !== undefined ? `last: ${c.last}` : undefined,
        c.allDay ? 'allDay: true' : undefined,
        `days: ${c.days}`
      ].filter(Boolean)
      return [`${sd}: { ${fields.join(', ')} }`]
    })
    return [ld, `{ ${parts.join(', ')} }`]
  })
  const mismatchRows: [string, string][] = [...input.fit.mismatches].map(([ld, hops]) => {
    const stops = input.geometry.get(ld)!.stops
    return [ld, `[${hops.map(i => quote(`${stationId(stops[i]!)}>${stationId(stops[i + 1]!)}`)).join(', ')}]`]
  })
  const table = (rows: [string, string][], indent = '  ') =>
    rows.sort((a, b) => naturalCompare(a[0], b[0])).map(([k, v]) => `${indent}${quote(k)}: ${v}`).join(',\n')

  return [
    '/**',
    ' * Observed TransJakarta run times and service windows from ward\'s snapshots. GENERATED, re-run',
    ' * `pnpm --filter api fit:tj-runtimes`. Not read at runtime. See scripts/fitTjRuntimes.ts and',
    ' * docs/tj-observed-timings.md.',
    ' */',
    '',
    `export const OBSERVED_RUNTIME_BLOCKS = [${RUNTIME_BLOCKS.map((_, b) => quote(blockLabel(b))).join(', ')}] as const`,
    '',
    'export const OBSERVED_RUNTIMES_META = {',
    `  from: ${quote(input.range.from)},`,
    `  to: ${quote(input.range.to)},`,
    `  days: { WD: ${input.dayCounts.WD}, SAT: ${input.dayCounts.SAT}, SUN: ${input.dayCounts.SUN} },`,
    `  minHopN: ${MIN_HOP_N},`,
    `  minTrips: ${MIN_TRIPS},`,
    '  // Hops never reported while a neighbour was: likely topology disagreements.',
    '  mismatchedHops: {',
    table(mismatchRows, '    '),
    '  } as Record<string, readonly string[]>',
    '} as const',
    '',
    'export type RuntimeBasis = \'OBSERVED\' | \'SCALED\' | \'DISTANCE\'',
    '',
    'export const OBSERVED_HOP_S: Record<string, readonly [number, number, RuntimeBasis]> = {',
    table(hopRows),
    '}',
    '',
    'export const OBSERVED_TRIP_S: Record<string, readonly [number, number, number]> = {',
    table(tripRows),
    '}',
    '',
    'export interface ObservedWindow {',
    '  first?: number',
    '  last?: number',
    '  allDay?: true',
    '  days: number',
    '}',
    '',
    'export const OBSERVED_SERVICE_WINDOWS: Record<string, Partial<Record<\'WD\' | \'SAT\' | \'SUN\', ObservedWindow>>> = {',
    table(windowRows),
    '}',
    ''
  ].join('\n')
}

// compact planner table

export interface PlannerRuntimesInput {
  fit: RuntimeFit
  bias: ReadonlyMap<string, number>
  geometry: ReadonlyMap<string, LineGeometry>
  range: { from: string, to: string }
}

/** The slice utils/observedRuntimes.ts reads, laid out by position. 0 means no cell. */
export function renderPlannerRuntimes(input: PlannerRuntimesInput): string {
  const rows: [string, string][] = []
  for (const [ld, geo] of input.geometry) {
    const hopCount = geo.stops.length - 1
    let any = false
    const buckets = (dt: DayType) => RUNTIME_BLOCKS.map((_, b) => {
      const s: number[] = [], p75: number[] = []
      let cells = 0
      for (let i = 0; i < hopCount; i++) {
        const cell = input.fit.hops.get(hopKey(dt, ld, i, b))
        s.push(cell?.s ?? 0)
        p75.push(cell?.p75 ?? 0)
        if (cell) cells++
      }
      if (cells === 0) return 'null'
      any = true
      const bias = input.bias.get(`${dt}|${ld}|${b}`) ?? 1
      return `{ s: [${s.join(', ')}], p75: [${p75.join(', ')}], bias: ${Number(bias.toFixed(3))} }`
    })
    const wd = buckets('WD'), we = buckets('WE')
    if (!any) continue
    rows.push([ld, [
      '{',
      `    stops: [${geo.stops.map(stop => quote(stationId(stop))).join(', ')}],`,
      `    metres: [${geo.hopMetres.map(m => m ?? 0).join(', ')}],`,
      `    WD: [\n      ${wd.join(',\n      ')}\n    ],`,
      `    WE: [\n      ${we.join(',\n      ')}\n    ]`,
      '  }'
    ].join('\n')])
  }
  rows.sort((a, b) => naturalCompare(a[0], b[0]))

  return [
    '/**',
    ' * Observed TransJakarta run times, compact, for the trip planner. GENERATED, re-run `pnpm --filter',
    ' * api fit:tj-runtimes`. Read through utils/observedRuntimes.ts, never directly. See',
    ' * docs/tj-observed-timings.md.',
    ' */',
    '',
    `export const TJ_RUNTIME_BLOCKS = [${RUNTIME_BLOCKS.map((_, b) => quote(blockLabel(b))).join(', ')}] as const`,
    '',
    'export const TJ_RUNTIMES_META = {',
    `  from: ${quote(input.range.from)},`,
    `  to: ${quote(input.range.to)}`,
    '} as const',
    '',
    'export interface TjRuntimeBucket {',
    '  s: readonly number[]',
    '  p75: readonly number[]',
    '  bias: number',
    '}',
    '',
    'export interface TjRuntimeLine {',
    '  stops: readonly string[]',
    '  metres: readonly number[]',
    '  WD: readonly (TjRuntimeBucket | null)[]',
    '  WE: readonly (TjRuntimeBucket | null)[]',
    '}',
    '',
    'export const TJ_RUNTIMES: Record<string, TjRuntimeLine> = {',
    rows.map(([k, v]) => `  ${quote(k)}: ${v}`).join(',\n'),
    '}',
    ''
  ].join('\n')
}
