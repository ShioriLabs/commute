import * as fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { TRIP_PATTERNS } from '../data/trips'
import { DAY_MASK } from '../schemas/schedules'
import { rideMinutesToCore } from './density/ride-time'
import { CAPACITY, hourlyLevels, LINE_CAPACITY, type LevelRange, type StationInput } from './density/model'
import type { DayBucket } from './density/roles'
import { resolveVolumes } from './density/volume'

/**
 * Generate db/data/density.ts. Run `pnpm --filter api generate:density -- --remote`; local D1 is
 * stale. `--persist-to <dir>` reads a local D1 kept elsewhere. See docs/station-density.md.
 */
const OUTPUT = `${__dirname}/../data/density.ts`
const DB_NAME = 'commute'
const LOCAL = !process.argv.includes('--remote')
const PERSIST_AT = process.argv.indexOf('--persist-to')
const PERSIST_TO = PERSIST_AT === -1 ? [] : ['--persist-to', process.argv[PERSIST_AT + 1]!]
const DAYS: DayBucket[] = ['WD', 'SAT', 'SUN']

interface Row { [k: string]: string | number | null }
function d1(sql: string): Row[] {
  const target = LOCAL ? ['--local', ...PERSIST_TO] : ['--remote']
  const args = ['wrangler', 'd1', 'execute', DB_NAME, ...target, '--json', '--command', sql]
  const out = execFileSync('npx', args, { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })
  // Skip wrangler's preamble before the JSON.
  return JSON.parse(out.slice(out.indexOf('[')))[0]?.results ?? []
}

/** One hour as a pair of digits, '-' for no estimate. */
const encode = (levels: LevelRange[], side: 'min' | 'max') => levels.map(l => l === null ? '-' : String(l[side])).join('')

function main() {
  const operators = Object.keys(CAPACITY).map(o => `'${o}'`).join(',')
  const stations = d1(`SELECT id, operator, score FROM stations WHERE searchable = 1 AND operator IN (${operators})`)
  const deps = d1(`SELECT stationId, lineCode, dayMask, CAST(substr(estimatedDeparture, 1, 2) AS INTEGER) AS h, COUNT(*) AS n
    FROM schedules WHERE lineCode != 'NUL' GROUP BY stationId, lineCode, dayMask, h`)
  const operatorOf = new Map(stations.map(s => [String(s.id), String(s.operator) as StationInput['operator']]))

  // Count departures in trains of the usual stock. See LINE_CAPACITY.
  const byStation = new Map<string, Record<DayBucket, number[]>>()
  const linesAt = new Map<string, Set<string>>()
  for (const r of deps) {
    const id = String(r.stationId)
    const operator = operatorOf.get(id)
    if (!operator) continue
    linesAt.set(id, (linesAt.get(id) ?? new Set()).add(String(r.lineCode)))
    const weight = (LINE_CAPACITY[String(r.lineCode)] ?? CAPACITY[operator]) / CAPACITY[operator]
    if (!byStation.has(id)) byStation.set(id, { WD: new Array(24).fill(0), SAT: new Array(24).fill(0), SUN: new Array(24).fill(0) })
    for (const day of DAYS) {
      if (Number(r.dayMask) & DAY_MASK[day]) {
        const hours = byStation.get(id)![day]
        const h = Number(r.h) % 24
        hours[h] = hours[h]! + Number(r.n) * weight
      }
    }
  }

  const ride = rideMinutesToCore(TRIP_PATTERNS)
  /** Share the network total only among stations with a board. */
  const volumes = resolveVolumes(stations
    .filter(s => byStation.has(String(s.id)))
    .map(s => ({
      id: String(s.id),
      operator: String(s.operator) as StationInput['operator'],
      score: Number(s.score ?? 0),
      rideMin: ride.get(String(s.id)),
      airportOnly: [...linesAt.get(String(s.id)) ?? []].every(line => line === 'A')
    })))
  const lines: string[] = []
  for (const s of stations) {
    const id = String(s.id)
    const departures = byStation.get(id)
    if (!departures) continue
    const input: StationInput = {
      stationId: id,
      operator: String(s.operator) as StationInput['operator'],
      ...volumes.get(id)!,
      rideMin: ride.get(id),
      departures
    }
    const days = DAYS
      .map(day => [day, hourlyLevels(input, day)] as const)
      .filter(([, levels]) => levels.some(l => l !== null))
      .map(([day, levels]) => `${day}: { min: '${encode(levels, 'min')}', max: '${encode(levels, 'max')}' }`)
    if (days.length) lines.push(`  '${id}': { ${days.join(', ')} }`)
  }
  lines.sort()

  fs.writeFileSync(OUTPUT, `/**
 * Forecast crowding per station, day type and hour: two 24-character strings, low and high.
 * GENERATED, re-run \`pnpm --filter api generate:density -- --remote\`. See docs/station-density.md.
 */
export interface DensityDay { min: string, max: string }

export const DENSITY_LEVELS: Record<string, Partial<Record<'WD' | 'SAT' | 'SUN', DensityDay>>> = {
${lines.join(',\n')}
}
`)
  console.log(`wrote ${lines.length} stations to ${OUTPUT}${LOCAL ? ' (LOCAL D1, re-run with --remote before shipping)' : ''}`)
}

main()
