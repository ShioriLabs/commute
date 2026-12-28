import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
import { DAY_S } from '@commute/tsundere'
import { TOPOLOGY } from '../data/topology'
import { feedTerminusArrivalS, hopRunTimesS, MAX_TERMINUS_HOP_S, signedStation } from './tripTerminus'

// Generate stop patterns and trip times from `schedules`. Run `pnpm --filter api generate:trips`.
// Traps: KCI's `estimatedArrival` is the terminus time; rows have no sequence, so midnight trips
// sort wrong; KCI trips have gaps; boards never list the terminus. Reject what doesn't validate,
// never guess. See docs/go-mode.md.

const OUT_PATH = `${__dirname}/../data/trips.ts`

/** A backwards jump this big is a midnight crossing. Real dwell noise is far smaller. */
const WRAP_THRESHOLD_S = 6 * 3600

/** Mirror ROUTABLE_LINE_CODES in db/repositories/edges.ts. */
const ROUTABLE_LINE_CODES = new Set(TOPOLOGY.map(t => t.lineCode))

/** Operators whose `estimatedArrival` is per stop. Add one only after checking its feed. */
const PER_STOP_ARRIVAL_OPERATORS = new Set(['MRTJ', 'LRTJBDB', 'APCGK', 'LRTJ'])

/** Closed stations that still have schedule rows. Trim them; reject any other unknown stop. */
const RETIRED_STATIONS = new Set(['KCI-KAT'])

/** Placeholder from the KCI syncer for an unresolved line. */
const UNRESOLVED_LINE = 'NUL'

// local D1 access

/** Read local D1 directly; `wrangler d1 execute` hangs on tables this size. */
function localD1Path(): string {
  const dir = `${__dirname}/../../../.wrangler/state/v3/d1/miniflare-D1DatabaseObject`
  const files = readdirSync(dir).filter(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite')
  if (files.length !== 1) throw new Error(`expected exactly one .sqlite in ${dir}, found ${files.length}`)
  return `${dir}/${files[0]}`
}

function query<T>(sql: string): T[] {
  let raw: string
  try {
    raw = execFileSync('sqlite3', ['-readonly', '-json', localD1Path(), sql], { encoding: 'utf-8', maxBuffer: 1 << 28 })
  } catch (error) {
    throw new Error(`sqlite3 failed (is it installed?): ${(error as Error).message}`)
  }
  return raw.trim() ? JSON.parse(raw) as T[] : []
}

// inputs

interface ScheduleRow {
  stationId: string
  tripNumber: string
  estimatedDeparture: string
  estimatedArrival: string
  lineCode: string
  boundFor: string
  dayMask: number
}

interface EdgeRow { lineCode: string, fromStationId: string, toStationId: string }

/** `HH:MM:SS` to seconds since midnight. */
function toSeconds(time: string): number {
  const [h, m, s] = time.split(':').map(Number)
  return (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0)
}

const operatorOf = (stationId: string) => stationId.slice(0, stationId.indexOf('-'))

// the trip shape this emits

/**
 * One stop on a trip, in seconds since midnight, possibly past DAY_S. Null `arrivalS` means
 * unknown, never zero dwell.
 */
interface TripStop {
  stationId: string
  departureS: number
  arrivalS: number | null
}

interface Trip {
  tripNumber: string
  lineCode: string
  /** WD|SAT|SUN mask from schemas/schedules. */
  dayMask: number
  /** Where the train is signed for; one line runs to several termini. */
  boundFor: string
  stops: TripStop[]
}

type RejectReason
  = 'single-stop'
    | 'unresolved-line'
    | 'not-routable'
    | 'chain-gap'
    | 'multiple-wraps'
    | 'non-monotonic'

interface Reject {
  tripNumber: string
  lineCode: string
  operator: string
  reason: RejectReason
  detail?: string
}

// build

const rows = query<ScheduleRow>(
  `SELECT stationId, tripNumber, estimatedDeparture, estimatedArrival, lineCode, boundFor, dayMask
   FROM schedules ORDER BY tripNumber, dayMask, estimatedDeparture`
)

const edges = query<EdgeRow>('SELECT lineCode, fromStationId, toStationId FROM edges')
const edgeKeys = new Set(edges.map(e => `${e.lineCode}|${e.fromStationId}|${e.toStationId}`))
const hasEdge = (lineCode: string, from: string, to: string) => edgeKeys.has(`${lineCode}|${from}|${to}`)

/** Group by day mask too: MRTJ and LRTJBDB reuse trip numbers across boards. */
const grouped = new Map<string, ScheduleRow[]>()
for (const row of rows) {
  const key = `${row.tripNumber}|${row.dayMask}`
  const bucket = grouped.get(key)
  if (bucket) bucket.push(row)
  else grouped.set(key, [row])
}

const trips: Trip[] = []
/** KCI's terminus arrival per trip. Null when its rows disagree. */
const feedArrivals = new Map<Trip, string | null>()
const rejects: Reject[] = []
/** Hops no edge serves, kept trips included. */
const gapHops: string[] = []
let wrapsRepaired = 0
let trimmedStops = 0

for (const group of grouped.values()) {
  const first = group[0]!
  const { tripNumber, lineCode, dayMask } = first
  const operator = operatorOf(first.stationId)
  const reject = (reason: RejectReason, detail?: string) =>
    rejects.push({ tripNumber, lineCode, operator, reason, detail })

  if (lineCode === UNRESOLVED_LINE) {
    reject('unresolved-line')
    continue
  }
  if (!ROUTABLE_LINE_CODES.has(lineCode)) {
    reject('not-routable')
    continue
  }
  /** Trim closed stops before measuring anything. */
  const trimmed = group.filter(r => !RETIRED_STATIONS.has(r.stationId))
  if (trimmed.length < group.length) trimmedStops += group.length - trimmed.length
  // A single row is a board entry, not a trip.
  if (trimmed.length < 2) {
    reject('single-stop')
    continue
  }

  /** Rotate at the one big backwards jump and add DAY_S after it, so times only go up. */
  const sorted = [...trimmed].sort((a, b) => toSeconds(a.estimatedDeparture) - toSeconds(b.estimatedDeparture))
  const jumps: number[] = []
  for (let i = 1; i < sorted.length; i++) {
    const gap = toSeconds(sorted[i]!.estimatedDeparture) - toSeconds(sorted[i - 1]!.estimatedDeparture)
    if (gap > WRAP_THRESHOLD_S) jumps.push(i)
  }
  if (jumps.length > 1) {
    reject('multiple-wraps', `${jumps.length} candidate wrap points`)
    continue
  }

  const rotation = jumps[0] ?? 0
  const ordered = rotation === 0 ? sorted : [...sorted.slice(rotation), ...sorted.slice(0, rotation)]
  if (rotation !== 0) wrapsRepaired++

  const perStopArrival = PER_STOP_ARRIVAL_OPERATORS.has(operator)
  const stops: TripStop[] = ordered.map((row, index) => {
    // Past the rotation point is the next day.
    const offset = rotation !== 0 && index >= ordered.length - rotation ? DAY_S : 0
    return {
      stationId: row.stationId,
      departureS: toSeconds(row.estimatedDeparture) + offset,
      // KCI repeats the terminus arrival on every row, so drop it.
      arrivalS: perStopArrival ? toSeconds(row.estimatedArrival) + offset : null
    }
  })

  /** Reject trips whose time still runs backwards. */
  const monotonic = stops.every((stop, i) => i === 0 || stop.departureS >= stops[i - 1]!.departureS)
  if (!monotonic) {
    reject('non-monotonic')
    continue
  }

  /**
   * Keep a trip with a hop no edge serves: departures.ts never boards riders across one. Reject it
   * only when no hop is left to ride.
   */
  const gaps = stops.slice(1)
    .map((stop, i) => ({ from: stops[i]!.stationId, to: stop.stationId }))
    .filter(hop => !hasEdge(lineCode, hop.from, hop.to))
  for (const hop of gaps) gapHops.push(`${lineCode} ${hop.from} -> ${hop.to} (${tripNumber})`)
  if (gaps.length === stops.length - 1) {
    reject('chain-gap')
    continue
  }

  const trip: Trip = { tripNumber, lineCode, dayMask, boundFor: first.boundFor, stops }
  trips.push(trip)
  const arrivals = new Set(trimmed.map(r => r.estimatedArrival))
  feedArrivals.set(trip, arrivals.size === 1 ? first.estimatedArrival : null)
}

// terminus

/**
 * Append the terminus when it is one edge past the last row. Take its arrival from the feed (KCI),
 * else from the same hop the other way.
 */
const stationsByLine = new Map<string, { id: string, name: string }[]>()
for (const row of query<{ lineCode: string, id: string, name: string }>(
  'SELECT sl.lineCode, st.id, st.name FROM stationLines sl JOIN stations st ON st.id = sl.stationId'
)) {
  const bucket = stationsByLine.get(row.lineCode)
  if (bucket) bucket.push(row)
  else stationsByLine.set(row.lineCode, [row])
}
const runTimesS = hopRunTimesS(trips)
const terminusAppended = new Map<string, number>()
for (const trip of trips) {
  const last = trip.stops[trip.stops.length - 1]!
  const terminus = signedStation(trip.boundFor, stationsByLine.get(trip.lineCode) ?? [])
  if (!terminus || terminus === last.stationId || !hasEdge(trip.lineCode, last.stationId, terminus)) continue

  const operator = operatorOf(last.stationId)
  const inferred = PER_STOP_ARRIVAL_OPERATORS.has(operator)
  let arrivalS: number | null = null
  if (inferred) {
    const runS = runTimesS.get(`${trip.lineCode}|${terminus}|${last.stationId}`)
    if (runS !== undefined && runS > 0 && runS <= MAX_TERMINUS_HOP_S) arrivalS = last.departureS + runS
  } else {
    const raw = feedArrivals.get(trip)
    if (raw) arrivalS = feedTerminusArrivalS(last.departureS, raw)
  }
  if (arrivalS === null) continue

  // Store the arrival in the departure slot, so each stop keeps one time.
  trip.stops.push({ stationId: terminus, departureS: arrivalS, arrivalS: inferred ? arrivalS : null })
  const key = `${operator} ${inferred ? 'inferred' : 'feed'}`
  terminusAppended.set(key, (terminusAppended.get(key) ?? 0) + 1)
}

// patterns

/** An ordered stop list many trips share. One line can have several. */
const patternKey = (trip: Trip) => `${trip.lineCode}|${trip.stops.map(s => s.stationId).join('>')}`
const patterns = new Map<string, { lineCode: string, stationIds: string[], trips: Trip[] }>()
for (const trip of trips) {
  const key = patternKey(trip)
  const existing = patterns.get(key)
  if (existing) existing.trips.push(trip)
  else patterns.set(key, { lineCode: trip.lineCode, stationIds: trip.stops.map(s => s.stationId), trips: [trip] })
}

// report

const operators = [...new Set(rows.map(r => operatorOf(r.stationId)))].sort()
const countBy = <T>(items: T[], key: (item: T) => string) => {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
  return counts
}

const tripsByOperator = countBy(trips, t => operatorOf(t.stops[0]!.stationId))
const rejectsByOperator = countBy(rejects, r => r.operator)
const patternsByOperator = countBy([...patterns.values()], p => operatorOf(p.stationIds[0]!))

console.log(`Read ${rows.length} schedule rows in ${grouped.size} (trip, dayMask) groups\n`)
console.log('  operator      kept   rejected   patterns   avg stops')
for (const operator of operators) {
  const kept = tripsByOperator.get(operator) ?? 0
  const keptTrips = trips.filter(t => operatorOf(t.stops[0]!.stationId) === operator)
  const avg = kept > 0 ? (keptTrips.reduce((sum, t) => sum + t.stops.length, 0) / kept).toFixed(1) : '—'
  console.log(
    `  ${operator.padEnd(10)}${String(kept).padStart(7)}`
    + `${String(rejectsByOperator.get(operator) ?? 0).padStart(11)}`
    + `${String(patternsByOperator.get(operator) ?? 0).padStart(11)}`
    + `${avg.padStart(12)}`
  )
}

console.log(`\n  total kept ${trips.length}, rejected ${rejects.length}, patterns ${patterns.size}`)
console.log(`  midnight wraps repaired: ${wrapsRepaired}`)
console.log(`  retired stops trimmed:   ${trimmedStops}`)

console.log('\nterminus stops appended:')
for (const [key, count] of [...terminusAppended].sort()) console.log(`  ${key.padEnd(22)} ${String(count).padStart(5)}`)

console.log('\nrejections by reason:')
for (const [reason, count] of [...countBy(rejects, r => r.reason)].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${reason.padEnd(18)}${String(count).padStart(6)}`)
}

/** Check these after an import: a few are trains that skip stops, many mean missing rows. */
if (gapHops.length > 0) {
  console.log(`\nhops no edge serves (${gapHops.length}):`)
  for (const hop of gapHops.slice(0, 12)) console.log(`  ${hop}`)
  if (gapHops.length > 12) console.log(`  … and ${gapHops.length - 12} more`)
}

// emit

// Write stop lists once per pattern to keep the file small.
/** Escape headsigns; they are free text. */
const quote = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, '\\\'')}'`

const patternEntries = [...patterns.values()]
  .sort((a, b) => a.lineCode.localeCompare(b.lineCode) || a.stationIds.length - b.stationIds.length)
  .map((pattern) => {
    const trips = pattern.trips
      .sort((a, b) => a.stops[0]!.departureS - b.stops[0]!.departureS)
      .map(trip => `      { t: '${trip.tripNumber}', d: ${trip.dayMask}, f: ${quote(trip.boundFor)}`
        + `, s: [${trip.stops.map(s => s.departureS).join(', ')}]`
        + `${trip.stops[0]!.arrivalS === null ? '' : `, a: [${trip.stops.map(s => s.arrivalS).join(', ')}]`} }`)
    return `  {\n    line: '${pattern.lineCode}',\n`
      + `    stations: [${pattern.stationIds.map(id => `'${id}'`).join(', ')}],\n`
      + `    trips: [\n${trips.join(',\n')}\n    ]\n  }`
  })

const fileTS = '/**\n'
  + ' * When each vehicle runs, grouped by stop pattern. GENERATED, re-run `pnpm --filter api\n'
  + ' * generate:trips`. Times can exceed 86400 past midnight. `s` is departures, `d` the day mask, `a`\n'
  + ' * arrivals, absent when unknown.\n'
  + ' */\n\n'
  + '/** One trip: departures, optional arrivals, and the days it runs. */\n'
  + 'export interface TripTimes {\n'
  + '  t: string\n'
  + '  d: number\n'
  + '  /** Where the train is signed for. */\n'
  + '  f: string\n'
  + '  s: number[]\n'
  + '  a?: number[]\n'
  + '}\n\n'
  + '/** One stop pattern and its trips. */\n'
  + 'export interface TripPattern {\n'
  + '  line: string\n'
  + '  stations: string[]\n'
  + '  trips: TripTimes[]\n'
  + '}\n\n'
  + 'export const TRIP_PATTERNS: TripPattern[] = [\n'
  + patternEntries.join(',\n')
  + '\n]\n'

writeFileSync(OUT_PATH, fileTS)
const sizeKB = (Buffer.byteLength(fileTS) / 1024).toFixed(0)
console.log(`\nWrote ${patterns.size} patterns / ${trips.length} trips to ${OUT_PATH} (${sizeKB} KB)`)
