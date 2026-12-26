import { columnDayType, columnHour } from './fit'

/**
 * Fill unmeasured hours from the line-direction's own profile: linear across gaps up to
 * MAX_GAP_HOURS, held for HOLD_HOURS past the ends. Never alters measured cells.
 */
export const MAX_GAP_HOURS = 8
export const HOLD_HOURS = 2

/** `${line}@${dir}|${column}` to seconds. Returns interpolated cells only. */
export function interpolateProfiles(measured: ReadonlyMap<string, number>): Map<string, number> {
  const byLineDirDay = new Map<string, Map<number, number>>()
  for (const [id, seconds] of measured) {
    const [lineDir, columnText] = id.split('|') as [string, string]
    const column = Number(columnText)
    const group = `${lineDir}|${columnDayType(column)}`
    let hours = byLineDirDay.get(group)
    if (!hours) byLineDirDay.set(group, hours = new Map())
    hours.set(columnHour(column), seconds)
  }

  const out = new Map<string, number>()
  for (const [group, hours] of byLineDirDay) {
    const [lineDir, dayType] = group.split('|') as [string, string]
    const known = [...hours.keys()].sort((a, b) => a - b)
    for (let hour = 0; hour < 24; hour++) {
      if (hours.has(hour)) continue
      const lower = [...known].reverse().find(h => h < hour)
      const upper = known.find(h => h > hour)
      let seconds: number | undefined
      if (lower !== undefined && upper !== undefined) {
        if (upper - lower <= MAX_GAP_HOURS) {
          const a = hours.get(lower)!
          const b = hours.get(upper)!
          seconds = a + ((b - a) * (hour - lower)) / (upper - lower)
        }
      } else if (lower !== undefined && hour - lower <= HOLD_HOURS) {
        seconds = hours.get(lower)
      } else if (upper !== undefined && upper - hour <= HOLD_HOURS) {
        seconds = hours.get(upper)
      }
      if (seconds === undefined) continue
      const column = (dayType === 'WD' ? 0 : 24) + hour
      out.set(`${lineDir}|${column}`, seconds)
    }
  }
  return out
}

/**
 * Reject a column when it differs from the model's own values by more than this in the median; the
 * hour was observed and service changed.
 */
export const CONFLICT_TOLERANCE = Math.log(1.3)

/** Drop a single cell this far off, even in an accepted column. */
export const CELL_VETO = Math.log(2)

export interface ConflictResult {
  accepted: Map<string, number>
  /** Dropped where the model saw too little service to fit. */
  sparseVetoed: number
  /** Columns dropped, alone or with their span. */
  rejectedColumns: number[]
  /** Median |log(interp/model)| per column. */
  deviations: Map<number, number>
  /** Dropped by CELL_VETO. */
  vetoedCells: number
  /** Dropped because the backtest rejected them. */
  heldBackDropped: number
}

/**
 * Drop interpolation the data contradicts. Judge all hours between two measured ones together, or
 * part of a night ramp ships. Also drop `heldBack` cells and those in `dataColumns` without a model
 * value.
 */
export function rejectConflicting(
  candidates: ReadonlyMap<string, number>,
  // The model's own headways, vouched or not.
  reference: ReadonlyMap<string, number>,
  measuredColumns: ReadonlySet<number>,
  // Columns with enough healthy days to fit.
  dataColumns: ReadonlySet<number> = new Set(),
  heldBack: ReadonlySet<string> = new Set(),
  tolerance: number = CONFLICT_TOLERANCE,
  cellVeto: number = CELL_VETO
): ConflictResult {
  const columnOf = (id: string) => Number(id.slice(id.lastIndexOf('|') + 1))
  const interpolated = new Map([...candidates].filter(([id]) => !heldBack.has(id)))
  const heldBackDropped = candidates.size - interpolated.size

  const deviations = new Map<number, number[]>()
  for (const [id, seconds] of interpolated) {
    const own = reference.get(id)
    if (own === undefined || own <= 0) continue
    const column = columnOf(id)
    let list = deviations.get(column)
    if (!list) deviations.set(column, list = [])
    list.push(Math.abs(Math.log(seconds / own)))
  }
  const median = new Map<number, number>()
  for (const [column, list] of deviations) {
    const sorted = [...list].sort((a, b) => a - b)
    median.set(column, sorted[Math.floor(sorted.length / 2)]!)
  }

  /** The nearest measured hours on either side. */
  const spanOf = (column: number): string => {
    const dayType = columnDayType(column)
    const hour = columnHour(column)
    const base = dayType === 'WD' ? 0 : 24
    let lower = -1
    let upper = 24
    for (let h = 0; h < 24; h++) {
      if (!measuredColumns.has(base + h)) continue
      if (h < hour) lower = h
      else if (h > hour) {
        upper = h
        break
      }
    }
    return `${dayType}:${lower}:${upper}`
  }

  const failing = new Set<string>()
  for (const [column, value] of median) {
    if (value > tolerance) failing.add(spanOf(column))
  }
  const rejected = new Set<number>()
  for (const id of interpolated.keys()) {
    const column = columnOf(id)
    if (failing.has(spanOf(column))) rejected.add(column)
  }

  const accepted = new Map<string, number>()
  let vetoedCells = 0
  let sparseVetoed = 0
  for (const [id, seconds] of interpolated) {
    const column = columnOf(id)
    if (rejected.has(column)) continue
    const own = reference.get(id)
    if (own === undefined && dataColumns.has(column)) {
      sparseVetoed++
      continue
    }
    if (own !== undefined && own > 0 && Math.abs(Math.log(seconds / own)) > cellVeto) {
      vetoedCells++
      continue
    }
    accepted.set(id, seconds)
  }
  return { accepted, rejectedColumns: [...rejected].sort((a, b) => a - b), deviations: median, vetoedCells, sparseVetoed, heldBackDropped }
}
