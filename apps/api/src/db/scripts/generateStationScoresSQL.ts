import * as fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { STATION_SCORE_MAX } from '@commute/constants'
import { anchorDemand, RIDERSHIP_BY_STATION_ID } from '../data/ridership'
import { TOPOLOGY } from '../data/topology'

// Generate station and hub scores: published ridership where it exists, else an estimate from
// service and structure. Rail only. Run `pnpm --filter api generate:station-scores -- --remote`,
// apply `station_scores.sql`, then bump API_VERSION.

const OUTPUT_SQL_PATH = `${__dirname}/station_scores.sql`
const DB_NAME = 'commute'
const LOCAL = !process.argv.includes('--remote')

/** Operators with timetables. */
const RAIL_OPERATORS = ['KCI', 'MRTJ', 'LRTJ', 'LRTJBDB'] as const
type RailOperator = typeof RAIL_OPERATORS[number]

/** Nominal passengers per vehicle, so operators can be compared. */
const CAPACITY: Record<RailOperator, number> = {
  KCI: 2000, // 12-car KRL, crush load
  MRTJ: 1200, // 6-car Nippon Sharyo
  LRTJBDB: 740, // 6-car
  LRTJ: 270 // 2-car
}

/** Lines with unusual stock. 'A' runs 6-car airport trains. */
const LINE_CAPACITY: Record<string, number> = {
  A: 300
}

/**
 * Fixed log-scale anchors, in seat-passes per day. Never use observed min/max, or one new station
 * rescores all.
 */
const SERVICE_FLOOR = 40_000
const SERVICE_CEIL = 1_500_000

/** Log-scale anchors for measured demand, in passengers per day. */
const DEMAND_FLOOR = 500
const DEMAND_CEIL = 250_000

/** Weights of the estimate. Their sum stays below the measured interchanges on purpose. */
const SERVICE_WEIGHT = 0.60
const STRUCTURE_WEIGHT = 0.30
export const ESTIMATE_MAX = SERVICE_WEIGHT + STRUCTURE_WEIGHT

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

/** Position on a log scale between two fixed anchors. */
function logNormalize(value: number, floor: number, ceil: number): number {
  if (value <= 0) return 0
  return clamp01((Math.log1p(value) - Math.log1p(floor)) / (Math.log1p(ceil) - Math.log1p(floor)))
}

export interface StationFacts {
  /** Seat-passes per day: trips x capacity, over the station's lines. */
  service: number
  /** Distinct lines calling here. */
  lineCount: number
  /** Distinct INTERNAL transfer partners. */
  interchangePartners: number
  hubMember: boolean
  terminus: boolean
  /** Measured passengers per day, when published. */
  measuredDemand?: number
}

/** Service passing through, in [0, 1]. Constant along a line. */
export function serviceTerm(service: number): number {
  return logNormalize(service, SERVICE_FLOOR, SERVICE_CEIL)
}

/** What the network shape says, in [0, 1]. Interchanges weigh most, termini least. */
export function structureTerm(facts: StationFacts): number {
  return clamp01(
    0.35 * Math.min(1, (facts.lineCount - 1) / 2)
    + 0.30 * Math.min(1, facts.interchangePartners / 3)
    + 0.25 * (facts.hubMember ? 1 : 0)
    + 0.10 * (facts.terminus ? 1 : 0)
  )
}

/** Final 0-100 score. Keep it clamped; apps/web/utils/fuzzy-match.ts relies on the bound. */
export function stationScore(facts: StationFacts): number {
  const normalized = facts.measuredDemand !== undefined
    ? logNormalize(facts.measuredDemand, DEMAND_FLOOR, DEMAND_CEIL)
    : SERVICE_WEIGHT * serviceTerm(facts.service) + STRUCTURE_WEIGHT * structureTerm(facts)

  return Math.round(STATION_SCORE_MAX * clamp01(normalized))
}

/** True when the score comes from published ridership. */
export function isAnchored(facts: StationFacts): boolean {
  return facts.measuredDemand !== undefined
}

// I/O

interface Row { [k: string]: string | number | null }

function d1(sql: string): Row[] {
  const args = ['wrangler', 'd1', 'execute', DB_NAME, LOCAL ? '--local' : '--remote', '--json', '--command', sql]
  const out = execFileSync('npx', args, { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })
  // Skip wrangler's preamble before the JSON.
  const json = JSON.parse(out.slice(out.indexOf('[')))
  return json[0]?.results ?? []
}

/** Stations at either end of a path, branch or reverse run. */
function collectTermini(): Set<string> {
  const termini = new Set<string>()
  const add = (operator: string, stops: { station: string }[]) => {
    if (stops.length === 0) return
    termini.add(`${operator}-${stops[0]!.station}`)
    termini.add(`${operator}-${stops[stops.length - 1]!.station}`)
  }
  for (const line of TOPOLOGY) {
    if (line.operator === 'TJ') continue
    add(line.operator, line.path)
    if (line.pathReverse) add(line.operator, line.pathReverse)
    for (const branch of line.branches ?? []) add(line.operator, branch.path)
  }
  return termini
}

const median = (values: number[]): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}

function main() {
  const operatorList = RAIL_OPERATORS.map(operator => `'${operator}'`).join(', ')

  // Take the peak over a line's stations, since a terminus counts one direction only.
  const peakRows = d1(`
    SELECT lineCode, MAX(cnt) AS peak FROM (
      SELECT lineCode, stationId, COUNT(*) AS cnt
      FROM schedules WHERE lineCode <> 'NUL'
      GROUP BY lineCode, stationId
    ) GROUP BY lineCode;
  `)
  const peakByLine = new Map<string, number>(peakRows.map(row => [String(row.lineCode), Number(row.peak)]))

  const stationRows = d1(`SELECT id, name, operator FROM stations WHERE operator IN (${operatorList}) ORDER BY id;`)
  // For stations without stationLines rows, such as the Merak stops.
  const ownDepartureRows = d1(`
    SELECT sc.stationId, COUNT(*) AS cnt FROM schedules sc
    JOIN stations s ON s.id = sc.stationId
    WHERE s.operator IN (${operatorList}) AND sc.lineCode <> 'NUL'
    GROUP BY sc.stationId;
  `)
  const ownDepartures = new Map<string, number>(ownDepartureRows.map(row => [String(row.stationId), Number(row.cnt)]))
  const lineRows = d1(`
    SELECT sl.stationId, sl.lineCode FROM stationLines sl
    JOIN stations s ON s.id = sl.stationId
    WHERE s.operator IN (${operatorList}) GROUP BY sl.stationId, sl.lineCode;
  `)
  // Skip EXTERNAL rows; we don't model those operators.
  const transferRows = d1(`SELECT fromStationId, toStationId FROM transfers WHERE dataType = 'INTERNAL' AND toStationId IS NOT NULL;`)
  const hubRows = d1(`SELECT hubId, stationId FROM hubStations;`)

  const linesByStation = new Map<string, string[]>()
  for (const row of lineRows) {
    const id = String(row.stationId)
    if (!linesByStation.has(id)) linesByStation.set(id, [])
    linesByStation.get(id)!.push(String(row.lineCode))
  }

  // Count both directions; buildGraph makes transfers symmetric.
  const partnersByStation = new Map<string, Set<string>>()
  const link = (from: string, to: string) => {
    if (!partnersByStation.has(from)) partnersByStation.set(from, new Set())
    partnersByStation.get(from)!.add(to)
  }
  for (const row of transferRows) {
    const from = String(row.fromStationId)
    const to = String(row.toStationId)
    link(from, to)
    link(to, from)
  }

  const hubMembers = new Set(hubRows.map(row => String(row.stationId)))
  const hubIdByStation = new Map(hubRows.map(row => [String(row.stationId), String(row.hubId)]))
  const termini = collectTermini()

  const scored: { id: string, name: string, operator: string, score: number, anchored: boolean }[] = []
  for (const row of stationRows) {
    const id = String(row.id)
    const operator = String(row.operator) as RailOperator
    const lines = linesByStation.get(id) ?? []
    const capacity = CAPACITY[operator] ?? 0
    const service = lines.length > 0
      ? lines.reduce((total, lineCode) => total + (peakByLine.get(lineCode) ?? 0) * (LINE_CAPACITY[lineCode] ?? capacity), 0)
      : (ownDepartures.get(id) ?? 0) * capacity
    const anchor = RIDERSHIP_BY_STATION_ID.get(id)

    const facts: StationFacts = {
      service,
      lineCount: lines.length,
      interchangePartners: partnersByStation.get(id)?.size ?? 0,
      hubMember: hubMembers.has(id),
      terminus: termini.has(id),
      ...(anchor ? { measuredDemand: anchorDemand(anchor) } : {})
    }

    scored.push({
      id,
      name: String(row.name),
      operator,
      score: stationScore(facts),
      anchored: isAnchored(facts)
    })
  }

  // Score a hub as its highest member.
  const hubScores = new Map<string, number>()
  for (const station of scored) {
    const hubId = hubIdByStation.get(station.id)
    if (!hubId) continue
    hubScores.set(hubId, Math.max(hubScores.get(hubId) ?? 0, station.score))
  }

  const lines: string[] = [
    '-- Generated by db/scripts/generateStationScoresSQL.ts. Do not edit by hand.',
    '-- Station search/picker ranking. Anchored scores are measured ridership',
    '-- (db/data/ridership.ts); the rest are service+structure estimates.',
    '-- Apply AFTER any TJ reseed, then bump API_VERSION in wrangler.toml.',
    ''
  ]
  // Include zeros, so a dropped station doesn't keep a stale score.
  for (const station of scored) {
    const note = station.anchored ? ' -- measured' : ''
    lines.push(`UPDATE stations SET score = ${station.score}, updatedAt = CURRENT_TIMESTAMP WHERE id = '${station.id}';${note}`)
  }
  lines.push('')
  for (const [hubId, score] of [...hubScores].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`UPDATE hubs SET score = ${score}, updatedAt = CURRENT_TIMESTAMP WHERE id = '${hubId}';`)
  }
  lines.push('')
  fs.writeFileSync(OUTPUT_SQL_PATH, lines.join('\n'), 'utf-8')

  /** summary */
  const anchoredCount = scored.filter(station => station.anchored).length
  console.log(`Wrote ${scored.length} station scores and ${hubScores.size} hub scores to ${OUTPUT_SQL_PATH}`)
  console.log(`  ${anchoredCount} measured, ${scored.length - anchoredCount} estimated\n`)

  for (const operator of RAIL_OPERATORS) {
    const scores = scored.filter(station => station.operator === operator).map(station => station.score)
    if (scores.length === 0) continue
    console.log(`  ${operator.padEnd(8)} n=${String(scores.length).padStart(3)}  min=${Math.min(...scores)}  median=${median(scores)}  max=${Math.max(...scores)}`)
  }

  console.log('\n  Top 15:')
  for (const station of [...scored].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 15)) {
    console.log(`    ${String(station.score).padStart(3)}  ${station.name.padEnd(32)} ${station.anchored ? 'measured' : 'estimated'}`)
  }

  const overflow = scored.filter(station => station.score > STATION_SCORE_MAX || station.score < 0)
  if (overflow.length > 0) {
    console.warn(`\n  WARNING: ${overflow.length} station(s) outside [0, ${STATION_SCORE_MAX}] before clamping — check the constants.`)
  }

  const missingAnchors = [...RIDERSHIP_BY_STATION_ID.keys()].filter(id => !scored.some(station => station.id === id))
  if (missingAnchors.length > 0) {
    console.warn(`\n  WARNING: ${missingAnchors.length} anchor(s) match no station: ${missingAnchors.join(', ')}`)
  }
}

if (require.main === module) main()
