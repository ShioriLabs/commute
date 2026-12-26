import { clampHeadway } from '../../../utils/headwayBounds'
import type { DayAggregate, DayType } from './aggregate'

// Fit observed headways three ways: M0 pooled, M1 shrunk towards the line's median, M2 line profile
// times stop factor. All in unclamped seconds.

export const COLUMNS = 48
/** Column of (day type, WIB hour). */
export const column = (dayType: DayType, hour: number) => (dayType === 'WD' ? 0 : 24) + hour
export const columnHour = (c: number) => c % 24
export const columnDayType = (c: number): DayType => (c < 24 ? 'WD' : 'WE')

/** Arrivals and healthy time a key-hour needs to stand alone. */
export const MIN_ARRIVALS = 5
export const MIN_HEALTHY_S = 1800
/** Healthy time a day needs to count towards a column. */
export const MIN_DAY_HEALTHY_S = 900
/** Days and arrivals a profile cell needs to ship. */
export const MIN_COLUMN_DAYS = 3
export const MIN_PROFILE_ARRIVALS = 30
/** Arrivals a stop factor needs. */
export const MIN_STOP_ARRIVALS = 30
/** Give no factor below this; it is probably a detection artefact. */
export const MIN_STOP_FACTOR = 0.3
/** Pull towards the line-direction's mean, in arrivals. */
export const STOP_SHRINK_KAPPA = 5
export const SHRINK_KAPPAS = [2, 4, 6, 12]

export { clampHeadway }

export const lineDirOf = (key: string) => {
  const [line, , dir] = key.split('@')
  return `${line}@${dir}`
}

export interface KeyCounts {
  n: Float64Array
  g: Float64Array
  sumH: Float64Array
  sumH2: Float64Array
}

export interface Pool {
  /** Per column, summed over days. */
  healthySec: Float64Array
  /** Days with enough healthy time in the column. */
  daysOk: Int32Array
  keys: Map<string, KeyCounts>
  days: number
}

export function buildPool(days: readonly DayAggregate[]): Pool {
  const pool: Pool = {
    healthySec: new Float64Array(COLUMNS),
    daysOk: new Int32Array(COLUMNS),
    keys: new Map(),
    days: days.length
  }
  for (const day of days) {
    for (let h = 0; h < 24; h++) {
      const c = column(day.dayType, h)
      const sec = day.healthySecByHour[h] ?? 0
      pool.healthySec[c]! += sec
      if (sec >= MIN_DAY_HEALTHY_S) pool.daysOk[c]!++
    }
    for (const [key, hours] of Object.entries(day.keys)) {
      let counts = pool.keys.get(key)
      if (!counts) {
        counts = { n: new Float64Array(COLUMNS), g: new Float64Array(COLUMNS), sumH: new Float64Array(COLUMNS), sumH2: new Float64Array(COLUMNS) }
        pool.keys.set(key, counts)
      }
      for (const [hour, [n, g, sumH, sumH2]] of Object.entries(hours)) {
        const c = column(day.dayType, Number(hour))
        counts.n[c]! += n
        counts.g[c]! += g
        counts.sumH[c]! += sumH
        counts.sumH2[c]! += sumH2
      }
    }
  }
  return pool
}

export interface RateModel {
  /** Expected seconds between vehicles, or undefined. */
  headway: (key: string, dayType: DayType, hour: number) => number | undefined
  /** Headway that picks the backtest stratum, when not `headway` itself. */
  stratumHeadway?: (key: string, dayType: DayType, hour: number) => number | undefined
}

/** The held-out day in a backtest fold. */
export interface FoldInfo {
  day: string
  dayType: DayType
}

export interface ModelSpec {
  name: string
  fit: (pool: Pool, fold?: FoldInfo) => RateModel
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

/** M0: healthy time / arrivals. */
export function fitPooled(pool: Pool): RateModel {
  return {
    headway(key, dayType, hour) {
      const c = column(dayType, hour)
      const n = pool.keys.get(key)?.n[c] ?? 0
      const s = pool.healthySec[c]!
      if (n < MIN_ARRIVALS || s < MIN_HEALTHY_S) return undefined
      return s / n
    }
  }
}

/** M1: shrink towards the line-direction's median rate. */
export function fitShrunk(pool: Pool, kappa: number): RateModel {
  const priors = new Map<string, number>()
  const rates = new Map<string, number[]>()
  for (const [key, counts] of pool.keys) {
    const ld = lineDirOf(key)
    for (let c = 0; c < COLUMNS; c++) {
      const s = pool.healthySec[c]!
      if (counts.n[c]! < MIN_ARRIVALS || s < MIN_HEALTHY_S) continue
      const id = `${ld}|${c}`
      let list = rates.get(id)
      if (!list) rates.set(id, list = [])
      list.push(counts.n[c]! / s)
    }
  }
  for (const [id, list] of rates) priors.set(id, median(list))

  return {
    headway(key, dayType, hour) {
      const c = column(dayType, hour)
      const s = pool.healthySec[c]!
      const prior = priors.get(`${lineDirOf(key)}|${c}`)
      if (prior === undefined || s < MIN_HEALTHY_S) return undefined
      const n = pool.keys.get(key)?.n[c] ?? 0
      return (s + kappa / prior) / (n + kappa)
    }
  }
}

export interface FactorisedModel extends RateModel {
  /** `${line}@${dir}|${column}` to arrivals per second at an average stop. */
  profile: Map<string, number>
  /** Relative arrival rate of a stop (mean 1). */
  factor: Map<string, number>
}

/** M2: profile times stop factor. */
export function fitFactorised(pool: Pool): FactorisedModel {
  const profile = new Map<string, number>()
  const factor = new Map<string, number>()

  const byLineDir = new Map<string, string[]>()
  for (const key of pool.keys.keys()) {
    const ld = lineDirOf(key)
    let list = byLineDir.get(ld)
    if (!list) byLineDir.set(ld, list = [])
    list.push(key)
  }

  const usable: number[] = []
  for (let c = 0; c < COLUMNS; c++) if (pool.healthySec[c]! >= MIN_HEALTHY_S) usable.push(c)

  for (const [ld, allKeys] of byLineDir) {
    const total = (key: string) => usable.reduce((a, c) => a + pool.keys.get(key)!.n[c]!, 0)
    const enough = allKeys.filter(k => total(k) >= MIN_STOP_ARRIVALS)
    if (enough.length === 0) continue

    /** Iterative proportional fitting over these stops. */
    const ipf = (keys: string[]) => {
      const f = new Array<number>(keys.length).fill(1)
      const p = new Float64Array(COLUMNS)
      const refreshProfile = () => {
        const sumF = f.reduce((a, b) => a + b, 0)
        for (const c of usable) {
          const arrivals = keys.reduce((a, k) => a + pool.keys.get(k)!.n[c]!, 0)
          p[c] = arrivals / (pool.healthySec[c]! * sumF)
        }
      }
      for (let iter = 0; iter < 25; iter++) {
        refreshProfile()
        const expected = usable.reduce((a, c) => a + pool.healthySec[c]! * p[c]!, 0)
        keys.forEach((k, i) => {
          f[i] = (total(k) + STOP_SHRINK_KAPPA) / (expected + STOP_SHRINK_KAPPA)
        })
        const mean = f.reduce((a, b) => a + b, 0) / f.length
        for (let i = 0; i < f.length; i++) f[i]! /= mean
      }
      refreshProfile()
      return { f, p }
    }

    // Fit, drop barely seen stops, then refit without them.
    let keys = enough
    let fit = ipf(keys)
    const kept = keys.filter((_, i) => fit.f[i]! >= MIN_STOP_FACTOR)
    if (kept.length > 0 && kept.length < keys.length) {
      keys = kept
      fit = ipf(keys)
    }
    const { f, p } = fit

    keys.forEach((k, i) => factor.set(k, f[i]!))
    for (const c of usable) {
      const arrivals = keys.reduce((a, k) => a + pool.keys.get(k)!.n[c]!, 0)
      const enoughDays = pool.daysOk[c]! >= MIN_COLUMN_DAYS
      if (enoughDays && arrivals >= MIN_PROFILE_ARRIVALS && p[c]! > 0) profile.set(`${ld}|${c}`, p[c]!)
    }
  }

  return {
    profile,
    factor,
    headway(key, dayType, hour) {
      const base = profile.get(`${lineDirOf(key)}|${column(dayType, hour)}`)
      const relative = factor.get(key)
      if (base === undefined || relative === undefined) return undefined
      return 1 / (base * relative)
    },
    stratumHeadway(key, dayType, hour) {
      const base = profile.get(`${lineDirOf(key)}|${column(dayType, hour)}`)
      return base === undefined ? undefined : 1 / base
    }
  }
}

/** CV of consecutive healthy gaps, pooled over a line-direction. */
export function pooledCv(pool: Pool): Map<string, number> {
  const sums = new Map<string, { g: number, sumH: number, sumH2: number }>()
  for (const [key, counts] of pool.keys) {
    const ld = lineDirOf(key)
    for (let c = 0; c < COLUMNS; c++) {
      if (counts.g[c]! === 0) continue
      const id = `${ld}|${c}`
      const acc = sums.get(id) ?? { g: 0, sumH: 0, sumH2: 0 }
      acc.g += counts.g[c]!
      acc.sumH += counts.sumH[c]!
      acc.sumH2 += counts.sumH2[c]!
      sums.set(id, acc)
    }
  }
  const out = new Map<string, number>()
  for (const [id, a] of sums) {
    if (a.g < MIN_PROFILE_ARRIVALS) continue
    const mean = a.sumH / a.g
    const variance = Math.max(0, a.sumH2 / a.g - mean * mean)
    out.set(id, Math.sqrt(variance) / mean)
  }
  return out
}
