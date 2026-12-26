import { clampHeadway, columnDayType, columnHour, type FactorisedModel, type Pool, pooledCv } from './fit'
import type { ColumnScale } from './scale'

// Render headways.observed.ts. Keep it sorted and without a timestamp, so re-runs match byte for byte.

export interface OverlayInput {
  model: FactorisedModel
  pool: Pool
  modelName: string
  /** First and last WIB day fitted, YYYYMMDD. */
  range: { from: string, to: string }
  dayCounts: { WD: number, WE: number }
  /** Interpolated cells, `${line}@${dir}|${column}` to seconds. */
  interpolated: ReadonlyMap<string, number>
  /** Columns whose interpolation was rejected. */
  rejectedColumns: readonly number[]
  /** GTFS scale per column. See scale.ts. */
  scales: readonly ColumnScale[]
  /** Columns with a vouched stratum. */
  vouched: ReadonlySet<number>
  /** Cells that ship. Omit to ship every cell of a vouched column. */
  shippedCells?: ReadonlySet<string>
  /** One-line backtest results for the header. */
  backtestLines: string[]
}

const naturalCompare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })

/** Quote a string as a TypeScript literal. */
export const quote = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, '\\\'')}'`

export function profileKey(ld: string, column: number): string {
  return `${columnDayType(column)}:${columnHour(column)}:${ld}`
}

export function renderOverlay(input: OverlayInput): string {
  const { model, pool } = input
  const profile = [...model.profile]
    .filter(([id]) => input.shippedCells
      ? input.shippedCells.has(id)
      : input.vouched.has(Number(id.split('|')[1])))
    .map(([id, perSecond]) => {
      const [ld, column] = id.split('|')
      return [profileKey(ld!, Number(column)), clampHeadway(1 / perSecond)] as const
    })
    .sort(([a], [b]) => naturalCompare(a, b))
  const interpolated = [...input.interpolated]
    .map(([id, seconds]) => {
      const [ld, column] = id.split('|')
      return [profileKey(ld!, Number(column)), clampHeadway(seconds)] as const
    })
    .sort(([a], [b]) => naturalCompare(a, b))
  /** Drop stop factors whose line-direction ships no profile. */
  const shippedLineDirs = new Set(profile.map(([key]) => key.split(':').slice(2).join(':')))
  const factors = [...model.factor]
    .filter(([key]) => shippedLineDirs.has(`${key.slice(0, key.indexOf('@'))}@${key.slice(-1)}`))
    .map(([key, f]) => [key, Math.round(f * 100) / 100] as const)
    .sort(([a], [b]) => naturalCompare(a, b))

  const healthyHours: Record<string, number> = {}
  for (let c = 0; c < pool.healthySec.length; c++) {
    const hours = pool.healthySec[c]! / 3600
    if (hours >= 0.05) healthyHours[`${columnDayType(c)}:${columnHour(c)}`] = Math.round(hours * 10) / 10
  }
  const shipped = new Set(profile.map(([key]) => key))
  const cv = [...pooledCv(pool)]
    .map(([id, value]) => {
      const [ld, column] = id.split('|')
      return [profileKey(ld!, Number(column)), Math.round(value * 100) / 100] as const
    })
    .filter(([key]) => shipped.has(key))
    .sort(([a], [b]) => naturalCompare(a, b))

  const present = new Set(profile.map(([key]) => key.split(':').slice(0, 2).join(':')))
  const hoursPresent = (dayType: string) => {
    const hours = [...present].filter(k => k.startsWith(`${dayType}:`)).map(k => Number(k.split(':')[1])).sort((a, b) => a - b)
    return hours.length === 0 ? 'none' : hours.map(h => String(h).padStart(2, '0')).join(' ')
  }

  const scaleEntries = [...input.scales]
    .map(s => [s.id, Math.round(s.scale * 1000) / 1000] as const)
    .sort(([a], [b]) => naturalCompare(a, b))
  const scaleDirEntries = input.scales
    .filter((s): s is ColumnScale & { scaleDir: number } => s.scaleDir !== undefined)
    .map(s => [s.id, Math.round(s.scaleDir * 1000) / 1000] as const)
    .sort(([a], [b]) => naturalCompare(a, b))
  const rejectedIds = input.rejectedColumns.map(c => `${columnDayType(c)}:${columnHour(c)}`)
  const capEntries = input.scales
    .filter((s): s is ColumnScale & { cap: number } => s.cap !== undefined)
    .map(s => [s.id, Math.round(s.cap)] as const)
    .sort(([a], [b]) => naturalCompare(a, b))
  const scaleMeasured = input.scales.filter(s => s.measured).map(s => s.id).sort(naturalCompare)

  const header = [
    '/**',
    ' * Observed TransJakarta headways from ward\'s snapshots. GENERATED, re-run `pnpm --filter api',
    ' * fit:headways`. Read through utils/observedHeadways.ts. See scripts/fitObservedHeadways.ts and',
    ' * docs/adr/ward-collector.md.',
    ' *',
    ` * Hours present, WIB: weekday ${hoursPresent('WD')}; weekend ${hoursPresent('WE')}.`,
    ...input.backtestLines.map(line => ` * ${line}`),
    ' */',
    ''
  ].join('\n')

  const entries = (rows: ReadonlyArray<readonly [string, number]>) =>
    rows.map(([k, v]) => `  ${quote(k)}: ${v}`).join(',\n')

  const meta = [
    '{',
    `  model: ${quote(input.modelName)},`,
    `  from: ${quote(input.range.from)},`,
    `  to: ${quote(input.range.to)},`,
    `  days: { WD: ${input.dayCounts.WD}, WE: ${input.dayCounts.WE} },`,
    `  scaleMeasured: [${scaleMeasured.map(quote).join(', ')}],`,
    `  interpolationRejected: [${rejectedIds.map(quote).join(', ')}],`,
    '  // Healthy hours behind each `${dayType}:${hour}`.',
    '  healthyHours: {',
    Object.entries(healthyHours).sort(([a], [b]) => naturalCompare(a, b)).map(([k, v]) => `    ${quote(k)}: ${v}`).join(',\n'),
    '  }',
    '}'
  ].join('\n')

  return `${header}
/** Headway at an average stop, keyed \`\${dayType}:\${hour}:\${line}@\${dir}\`. */
export const OBSERVED_PROFILE_S: Record<string, number> = {
${entries(profile)}
}

/** Relative arrival rate of a stop (mean 1), keyed \`\${line}@\${stationId}@\${dir}\`. */
export const OBSERVED_STOP_FACTOR: Record<string, number> = {
${entries(factors)}
}

/** Interpolated cells for hours with no measured one. Never overlaps the profile. */
export const OBSERVED_PROFILE_INTERP_S: Record<string, number> = {
${entries(interpolated)}
}

/** Schedule-to-observed multiplier per \`\${dayType}:\${hour}\`, for when the profile is absent. */
export const OBSERVED_GTFS_SCALE: Record<string, number> = {
${entries(scaleEntries)}
}

/** As OBSERVED_GTFS_SCALE, for directional values (\`line@stop@dir\`). */
export const OBSERVED_GTFS_SCALE_DIR: Record<string, number> = {
${entries(scaleDirEntries)}
}

/** Ceiling for the scaled schedule value per \`\${dayType}:\${hour}\`. */
export const OBSERVED_GTFS_CAP_S: Record<string, number> = {
${entries(capEntries)}
}

/** Diagnostic: CV of consecutive headways, keyed like the profile. */
export const OBSERVED_CV_PROFILE: Record<string, number> = {
${entries(cv)}
}

export const OBSERVED_META = ${meta} as const
`
}
