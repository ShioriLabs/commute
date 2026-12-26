import type { DayAggregate } from './aggregate'
import { buildPool, column, fitPooled, MIN_DAY_HEALTHY_S, type ModelSpec, type Pool, type RateModel } from './fit'

// Backtest models on held-out days: `loo` trains on every other day, `rolling` on earlier ones. A
// cell ships only if its stratum (frequent or sparse) beats the fallback by Poisson deviance, which
// counts empty hours, without doing worse where buses ran. Measures consistency, not bias.

export const TRUTH_MIN_ARRIVALS = 4
export const MIN_TRAIN_DAYS = 3
/** Cells at least this far apart are "sparse". */
export const SPARSE_HEADWAY_S = 900

/** Poisson deviance of an observed count against an expected one. */
export function poissonDeviance(count: number, expected: number): number {
  const logTerm = count > 0 ? count * Math.log(count / expected) - count : 0
  return 2 * (logTerm + expected)
}

/** Allowed deviance over the baseline where buses ran. Above 1, since a few percent is noise. */
export const BUSES_TOLERANCE = 1.05
/** Skip that guard below this many buckets. */
export const MIN_BUSES_BUCKETS = 30

export interface StratumStats {
  n: number
  /** Summed deviance; divide by n for the mean. */
  devModel: number
  devBaseline: number
  /** The same, only where buses arrived. */
  nBuses: number
  devModelBuses: number
  devBaselineBuses: number
}

export interface ColumnStrata {
  frequent: StratumStats
  sparse: StratumStats
}

const emptyStratum = (): StratumStats => ({ n: 0, devModel: 0, devBaseline: 0, nBuses: 0, devModelBuses: 0, devBaselineBuses: 0 })

export interface GtfsLookup {
  (key: string): number | undefined
}

export function gtfsRawSpec(gtfs: GtfsLookup): ModelSpec {
  return { name: 'gtfsRaw', fit: () => ({ headway: key => gtfs(key) }) }
}

/** GTFS times the median observed/GTFS ratio per column. */
export function gtfsScaledSpec(gtfs: GtfsLookup): ModelSpec {
  return {
    name: 'gtfsScaled',
    fit(pool: Pool): RateModel {
      const pooled = fitPooled(pool)
      const scales = new Map<number, number>()
      for (let c = 0; c < 48; c++) {
        const ratios: number[] = []
        for (const key of pool.keys.keys()) {
          const dayType = c < 24 ? 'WD' : 'WE'
          const observed = pooled.headway(key, dayType, c % 24)
          const g = gtfs(key)
          if (observed !== undefined && g) ratios.push(observed / g)
        }
        if (ratios.length >= 20) scales.set(c, ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)]!)
      }
      return {
        headway(key, dayType, hour) {
          const g = gtfs(key)
          const scale = scales.get(column(dayType, hour))
          if (!g || scale === undefined) return undefined
          return g * scale
        }
      }
    }
  }
}

export interface ModelScore {
  /** Share of truth buckets the model predicted. */
  coverage: number
  /** Over buckets every model predicted. */
  median: number
  p75: number
}

export interface BacktestSummary {
  mode: 'loo' | 'rolling'
  folds: number
  truthBuckets: number
  intersection: number
  models: Record<string, ModelScore>
  /** Median error per column and model, over shared buckets. */
  byColumn: Record<number, { n: number, median: Record<string, number> }>
  /** The shipped model against its baseline, over buckets both predicted. Set with `focus`. */
  pair?: Record<number, { n: number, model: number, baseline: number }>
  /** Poisson deviance against the baseline, by stratum. Vouching reads this. Set with `focus`. */
  strata?: Record<number, ColumnStrata>
}

const quantile = (xs: number[], q: number) => {
  if (xs.length === 0) return NaN
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(q * (s.length - 1))]!
}

export function backtest(
  days: readonly DayAggregate[],
  specs: readonly ModelSpec[],
  gtfs: GtfsLookup,
  mode: 'loo' | 'rolling',
  // Score only held-out days of this kind.
  dayType?: 'WD' | 'WE',
  // The shipped model and its baseline.
  focus?: { model: string, baseline: string }
): BacktestSummary {
  const ordered = [...days].sort((a, b) => a.day.localeCompare(b.day))
  type Item = { column: number, errors: Map<string, number> }
  const items: Item[] = []
  let folds = 0
  let truthBuckets = 0
  const strata: Record<number, ColumnStrata> = {}

  ordered.forEach((held, index) => {
    if (dayType && held.dayType !== dayType) return
    const train = mode === 'loo'
      ? ordered.filter(d => d.day !== held.day)
      : ordered.slice(0, index)
    if (train.length < MIN_TRAIN_DAYS) return
    folds++
    const pool = buildPool(train)
    const fold = { day: held.day, dayType: held.dayType }
    const models = specs.map(spec => [spec.name, spec.fit(pool, fold)] as const)
    const focusModels = focus
      ? {
          model: models.find(([name]) => name === focus.model)?.[1],
          baseline: models.find(([name]) => name === focus.baseline)?.[1]
        }
      : undefined

    for (let hour = 0; hour < 24; hour++) {
      const healthy = held.healthySecByHour[hour] ?? 0
      if (healthy < MIN_DAY_HEALTHY_S) continue
      for (const [key, hours] of Object.entries(held.keys)) {
        const cell = hours[hour]
        if (!cell || cell[0] < TRUTH_MIN_ARRIVALS || !gtfs(key)) continue
        truthBuckets++
        const truth = healthy / cell[0]
        const errors = new Map<string, number>()
        for (const [name, model] of models) {
          const predicted = model.headway(key, held.dayType, hour)
          if (predicted !== undefined && predicted > 0) errors.set(name, Math.abs(Math.log(predicted / truth)))
        }
        items.push({ column: column(held.dayType, hour), errors })
      }

      if (!focusModels?.model || !focusModels.baseline) continue
      // Include keys with zero arrivals, so not being served counts.
      const c = column(held.dayType, hour)
      const universe = new Set<string>()
      for (const [key, byHour] of Object.entries(held.keys)) if (byHour[hour]) universe.add(key)
      for (const [key, counts] of pool.keys) if (counts.n[c]! > 0) universe.add(key)
      for (const key of universe) {
        const predicted = focusModels.model.headway(key, held.dayType, hour)
        const fallback = focusModels.baseline.headway(key, held.dayType, hour)
        if (predicted === undefined || fallback === undefined || predicted <= 0 || fallback <= 0) continue
        const count = held.keys[key]?.[hour]?.[0] ?? 0
        const row = strata[c] ??= { frequent: emptyStratum(), sparse: emptyStratum() }
        // Use the stratum of the cell that ships for this key.
        const level = focusModels.model.stratumHeadway?.(key, held.dayType, hour) ?? predicted
        const stratum = level >= SPARSE_HEADWAY_S ? row.sparse : row.frequent
        const devModel = poissonDeviance(count, healthy / predicted)
        const devBaseline = poissonDeviance(count, healthy / fallback)
        stratum.n++
        stratum.devModel += devModel
        stratum.devBaseline += devBaseline
        if (count > 0) {
          stratum.nBuses++
          stratum.devModelBuses += devModel
          stratum.devBaselineBuses += devBaseline
        }
      }
    }
  })

  const all = items.filter(item => specs.every(spec => item.errors.has(spec.name)))
  const models: Record<string, ModelScore> = {}
  for (const spec of specs) {
    const errs = all.map(item => item.errors.get(spec.name)!)
    models[spec.name] = {
      coverage: truthBuckets === 0 ? 0 : items.filter(item => item.errors.has(spec.name)).length / truthBuckets,
      median: quantile(errs, 0.5),
      p75: quantile(errs, 0.75)
    }
  }
  const byColumn: BacktestSummary['byColumn'] = {}
  for (const item of all) {
    const row = byColumn[item.column] ??= { n: 0, median: {} }
    row.n++
  }
  for (const c of Object.keys(byColumn).map(Number)) {
    const subset = all.filter(item => item.column === c)
    for (const spec of specs) {
      byColumn[c]!.median[spec.name] = quantile(subset.map(item => item.errors.get(spec.name)!), 0.5)
    }
  }

  let pair: BacktestSummary['pair']
  if (focus) {
    pair = {}
    const both = items.filter(item => item.errors.has(focus.model) && item.errors.has(focus.baseline))
    const columns = new Set(both.map(item => item.column))
    for (const c of columns) {
      const subset = both.filter(item => item.column === c)
      pair[c] = {
        n: subset.length,
        model: quantile(subset.map(item => item.errors.get(focus.model)!), 0.5),
        baseline: quantile(subset.map(item => item.errors.get(focus.baseline)!), 0.5)
      }
    }
  }
  return { mode, folds, truthBuckets, intersection: all.length, models, byColumn, pair, strata: focus ? strata : undefined }
}

/** Buckets a stratum needs before it can be vouched for. */
export const MIN_VALIDATION_BUCKETS = 100

export interface VouchedStrata {
  frequent: boolean
  sparse: boolean
}

/** `unscored` means too few buckets; `loses` means the fallback did better. */
export function stratumVerdict(s: StratumStats): 'wins' | 'loses' | 'unscored' {
  if (s.n < MIN_VALIDATION_BUCKETS) return 'unscored'
  if (!(s.devModel < s.devBaseline)) return 'loses'
  // Must also hold up where buses ran.
  if (s.nBuses >= MIN_BUSES_BUCKETS && s.devModelBuses > s.devBaselineBuses * BUSES_TOLERANCE) return 'loses'
  return 'wins'
}

/** Strata that beat the baseline. Unscored ones don't ship. */
export function vouchedStrata(summary: BacktestSummary): Map<number, VouchedStrata> {
  const out = new Map<number, VouchedStrata>()
  for (const [c, row] of Object.entries(summary.strata ?? {})) {
    const verdict = { frequent: stratumVerdict(row.frequent) === 'wins', sparse: stratumVerdict(row.sparse) === 'wins' }
    if (verdict.frequent || verdict.sparse) out.set(Number(c), verdict)
  }
  return out
}

/** Profile cells that ship, keyed `${line}@${dir}|${column}`. */
export function selectShippedCells(
  rates: ReadonlyMap<string, number>,
  strata: ReadonlyMap<number, VouchedStrata>
): Set<string> {
  const out = new Set<string>()
  for (const [id, perSecond] of rates) {
    const column = Number(id.slice(id.lastIndexOf('|') + 1))
    const verdict = strata.get(column)
    if (!verdict) continue
    const sparse = 1 / perSecond >= SPARSE_HEADWAY_S
    if (sparse ? verdict.sparse : verdict.frequent) out.add(id)
  }
  return out
}

/** Cells the backtest rejected. Never interpolate these back in. */
export function heldBackCells(
  rates: ReadonlyMap<string, number>,
  summary: BacktestSummary
): Set<string> {
  const out = new Set<string>()
  for (const [id, perSecond] of rates) {
    const row = summary.strata?.[Number(id.slice(id.lastIndexOf('|') + 1))]
    if (!row) continue
    const stratum = 1 / perSecond >= SPARSE_HEADWAY_S ? row.sparse : row.frequent
    if (stratumVerdict(stratum) === 'loses') out.add(id)
  }
  return out
}

/** Columns with a shipped stratum. Falls back to median errors without a `focus`. */
export function vouchedColumns(summary: BacktestSummary, model: string, baseline: string): Set<number> {
  if (summary.strata) return new Set(vouchedStrata(summary).keys())

  const out = new Set<number>()
  if (summary.pair) {
    for (const [c, row] of Object.entries(summary.pair)) {
      if (row.n >= MIN_VALIDATION_BUCKETS && row.model < row.baseline) out.add(Number(c))
    }
    return out
  }
  for (const [c, row] of Object.entries(summary.byColumn)) {
    if (row.n >= MIN_VALIDATION_BUCKETS && row.median[model]! < row.median[baseline]!) out.add(Number(c))
  }
  return out
}
