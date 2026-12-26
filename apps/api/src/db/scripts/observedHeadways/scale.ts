import { clampHeadway } from '../../../utils/headwayBounds'
import { columnDayType, columnHour, type FactorisedModel, lineDirOf } from './fit'

/**
 * Scale schedule headways per column where nothing better exists, then cap them. Measure per-stop
 * and directional scales separately, and take caps from vouched columns only.
 */
export const MIN_CAP_LINES = 8
export const CAP_QUANTILE = 0.9
export const MIN_SCALE_RATIOS_DIR = 20

export const MIN_SCALE_RATIOS = 20

export interface ColumnScale {
  /** Column id such as `WD:10`. */
  id: string
  scale: number
  /** Scale for directional schedule values. */
  scaleDir?: number
  /** Upper bound in seconds. Undefined with too few lines. */
  cap?: number
  /** False when interpolated. */
  measured: boolean
}

/** The planner's schedule value: per stop, else per line. */
export type BaseLookup = (day: 'WD' | 'SAT' | 'SUN', key: string) => number | undefined

/** Directional schedule value for `line@stop@dir`, if any. */
export type DirBaseLookup = (key: string) => number | undefined

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

/** Mean of both directions' headways at a stop, clamped like the runtime. */
export function plannerValue(model: FactorisedModel, lineStop: string, column: number): number | undefined {
  const values: number[] = []
  for (const dir of ['F', 'R'] as const) {
    const key = `${lineStop}@${dir}`
    const profile = model.profile.get(`${lineDirOf(key)}|${column}`)
    const factor = model.factor.get(key)
    if (profile !== undefined && factor !== undefined) values.push(1 / (profile * factor))
  }
  if (values.length === 0) return undefined
  return clampHeadway(values.reduce((a, b) => a + b, 0) / values.length)
}

/** Columns the model has data for. */
export function columnsWithData(model: FactorisedModel): number[] {
  const columns = new Set<number>()
  for (const id of model.profile.keys()) columns.add(Number(id.slice(id.lastIndexOf('|') + 1)))
  return [...columns].sort((a, b) => a - b)
}

export function computeColumnScales(
  model: FactorisedModel,
  base: BaseLookup,
  baseDir: DirBaseLookup,
  // Columns caps are measured from.
  capColumns: ReadonlySet<number>
): ColumnScale[] {
  const lineStops = new Set<string>()
  for (const key of model.factor.keys()) lineStops.add(key.slice(0, key.lastIndexOf('@')))

  const measured = new Map<string, number>()
  const measuredDir = new Map<string, number>()
  const caps = new Map<string, number>()
  for (const column of columnsWithData(model)) {
    const dayType = columnDayType(column)
    const id = `${dayType}:${columnHour(column)}`
    const days = dayType === 'WD' ? (['WD'] as const) : (['SAT', 'SUN'] as const)

    const ratios: number[] = []
    const ratiosDir: number[] = []
    for (const lineStop of lineStops) {
      const line = lineStop.slice(0, lineStop.indexOf('@'))
      const observed = plannerValue(model, lineStop, column)
      if (observed !== undefined) {
        for (const day of days) {
          const reference = base(day, lineStop) ?? base(day, line)
          if (reference !== undefined && reference > 0) ratios.push(observed / reference)
        }
      }
      for (const dir of ['F', 'R'] as const) {
        const key = `${lineStop}@${dir}`
        const profile = model.profile.get(`${lineDirOf(key)}|${column}`)
        const factor = model.factor.get(key)
        const reference = baseDir(key)
        if (profile === undefined || factor === undefined || reference === undefined || reference <= 0) continue
        ratiosDir.push(clampHeadway(1 / (profile * factor)) / reference)
      }
    }
    if (ratios.length >= MIN_SCALE_RATIOS) measured.set(id, median(ratios))
    if (ratiosDir.length >= MIN_SCALE_RATIOS_DIR) measuredDir.set(id, median(ratiosDir))

    if (!capColumns.has(column)) continue

    // Mean of a line's directions at an average stop.
    const byLine = new Map<string, number[]>()
    for (const [pid, perSecond] of model.profile) {
      const [lineDir, columnText] = pid.split('|') as [string, string]
      if (Number(columnText) !== column) continue
      const line = lineDir.slice(0, lineDir.lastIndexOf('@'))
      byLine.set(line, [...(byLine.get(line) ?? []), 1 / perSecond])
    }
    const levels = [...byLine.values()].map(v => v.reduce((a, b) => a + b, 0) / v.length).sort((a, b) => a - b)
    if (levels.length >= MIN_CAP_LINES) {
      // Clamp, so the cap shares the headways' bounds.
      caps.set(id, clampHeadway(levels[Math.floor(CAP_QUANTILE * (levels.length - 1))]!))
    }
  }

  /** Read a table at an hour, blending its nearest measured hours and holding the ends. */
  const across = (table: ReadonlyMap<string, number>, dayType: string, hour: number): number | undefined => {
    const direct = table.get(`${dayType}:${hour}`)
    if (direct !== undefined) return direct
    const known = [...Array(24).keys()].filter(h => table.has(`${dayType}:${h}`))
    const lower = [...known].reverse().find(h => h < hour)
    const upper = known.find(h => h > hour)
    if (lower === undefined && upper === undefined) return undefined
    const a = lower === undefined ? undefined : table.get(`${dayType}:${lower}`)
    const b = upper === undefined ? undefined : table.get(`${dayType}:${upper}`)
    if (a === undefined) return b
    if (b === undefined) return a
    return a + ((b - a) * (hour - lower!)) / (upper! - lower!)
  }

  const out: ColumnScale[] = []
  for (const dayType of ['WD', 'WE'] as const) {
    // Nothing to ship without a measured scale.
    if (![...Array(24).keys()].some(h => measured.has(`${dayType}:${h}`))) continue
    for (let hour = 0; hour < 24; hour++) {
      const id = `${dayType}:${hour}`
      out.push({
        id,
        scale: across(measured, dayType, hour)!,
        scaleDir: across(measuredDir, dayType, hour),
        cap: across(caps, dayType, hour),
        measured: measured.has(id)
      })
    }
  }
  return out
}
