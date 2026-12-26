import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import { TOPOLOGY } from '../data/topology'
import { clampHeadway } from '../../utils/headwayBounds'

// Generate headways per line and stop: TJ from GTFS `frequencies.txt`, rail from the median gap in
// `schedules`. Run `pnpm --filter api generate:headways`.

const FEED_DIR = `${__dirname}/file_gtfs`
const OUT_PATH = `${__dirname}/../data/headways.ts`

// Bounds live in utils/headwayBounds.ts.

/** Match SCOPE_DESC in generateTJSQL.ts, or unroutable lines leak in. */
const SCOPE_DESC = new Set(['BRT', 'Angkutan Umum Integrasi'])

/** Stale in the feed: `HJ` ended in 2025, `X` ran two days in 2005. */
const STALE_SERVICES = new Set(['HJ', 'X'])

/** Bits of a service mask. Keep SAT and SUN apart; the feed runs them differently. */
export const DAY_NAMES = ['WD', 'SAT', 'SUN'] as const
export type DayName = (typeof DAY_NAMES)[number]

const WEEKDAY_COLUMNS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'] as const

/** One GTFS calendar.txt row. */
export type CalendarRow = Record<string, string>

/** Day buckets a service feeds, read from its weekday columns. */
export function dayBits(service: CalendarRow | undefined): DayName[] {
  if (!service) return []
  const bits: DayName[] = []
  if (WEEKDAY_COLUMNS.some(day => service[day] === '1')) bits.push('WD')
  if (service.saturday === '1') bits.push('SAT')
  if (service.sunday === '1') bits.push('SUN')
  return bits
}

/** Pack day names into a WD|SAT|SUN mask. */
export function packDayMask(days: readonly DayName[]): number {
  return days.reduce((mask, day) => mask | (1 << (DAY_NAMES.length - 1 - DAY_NAMES.indexOf(day))), 0)
}

/** Hand corrections, applied last. If this fills up, fix the source data instead. */
const OVERRIDES: Record<string, number> = {}

/** minimal CSV parser (matches generateTJTopology.ts) */
function parseCSV(text: string): Record<string, string>[] {
  const rows: Record<string, string>[] = []
  const lines = text.replace(/\r\n/g, '\n').trim().split('\n')
  const header = lines[0]!.split(',')
  for (const line of lines.slice(1)) {
    const cells = line.split(',')
    const row: Record<string, string> = {}
    header.forEach((key, i) => {
      row[key] = cells[i] ?? ''
    })
    rows.push(row)
  }
  return rows
}

const load = (file: string) => parseCSV(fs.readFileSync(`${FEED_DIR}/${file}`, 'utf-8'))

const toSeconds = (hhmmss: string): number => {
  const [h, m, s] = hhmmss.split(':').map(Number)
  return (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0)
}

const clamp = clampHeadway

/** Add the frequencies of services sharing a stop; averaging them inflates the wait. */
const combine = (headways: number[]): number => 1 / headways.reduce((sum, h) => sum + 1 / h, 0)

/** Key for the per-stop map, by full station id. */
const stopKey = (lineCode: string, stationId: string) => `${lineCode}@${stationId}`

/** `F` follows TOPOLOGY `path`, `R` follows `pathReverse`. */
type Direction = 'F' | 'R'

/** Key for the per-direction map. */
const dirKey = (lineCode: string, stationId: string, dir: Direction) =>
  `${stopKey(lineCode, stationId)}@${dir}`

/** Stop order per direction. Use both: on TJ, `pathReverse` isn't the mirror of `path`. */
function directionIndices(): Map<string, { F: Map<string, number>, R: Map<string, number> }> {
  const out = new Map<string, { F: Map<string, number>, R: Map<string, number> }>()
  for (const line of TOPOLOGY) {
    if (line.operator !== 'TJ') continue
    const reverse = line.pathReverse ?? line.path
    out.set(line.lineCode, {
      F: new Map(line.path.map((s, i) => [s.station, i])),
      R: new Map(reverse.map((s, i) => [s.station, i]))
    })
  }
  return out
}

/**
 * How well a stop sequence fits a direction: how ordered its stops are, times how much of the trip
 * matches.
 */
function fitScore(sequence: string[], order: Map<string, number>): number {
  const indices = sequence.map(s => order.get(s)).filter((v): v is number => v !== undefined)
  if (indices.length < 2) return -1
  let ascending = 0
  for (let i = 1; i < indices.length; i++) if (indices[i]! > indices[i - 1]!) ascending++
  return (ascending / (indices.length - 1)) * Math.min(1, indices.length / sequence.length)
}

/**
 * Directions a trip serves: both when it loops or can't be told. Never use GTFS `direction_id`; it
 * is broken in this feed.
 */
function tripDirections(
  sequence: string[],
  order: { F: Map<string, number>, R: Map<string, number> } | undefined
): Direction[] {
  const BOTH: Direction[] = ['F', 'R']
  if (!order || sequence.length < 2) return BOTH
  // A circuit serves both directions.
  if (sequence[0] === sequence[sequence.length - 1]) return BOTH

  const forward = fitScore(sequence, order.F)
  const reverse = fitScore(sequence, order.R)
  const CONFIDENT = 0.6
  if (forward >= reverse && forward > CONFIDENT) return ['F']
  if (reverse > forward && reverse > CONFIDENT) return ['R']
  return BOTH
}

/**
 * (line, station) pairs TOPOLOGY serves. Required: the feed keeps stale variants at stops a line no
 * longer serves.
 */
function topologyPairs(): Set<string> {
  const pairs = new Set<string>()
  for (const line of TOPOLOGY) {
    for (const segment of [line.path, line.pathReverse, ...(line.branches ?? []).map(b => b.path)]) {
      for (const stop of segment ?? []) {
        // Nothing calls here, so there is no wait to measure.
        if (stop.passThrough) continue
        pairs.add(stopKey(line.lineCode, `${line.operator}-${stop.station}`))
      }
    }
  }
  return pairs
}

// The same gate per direction, since a loop trip can pass a stop it serves only one way.
/** Terminus per line and direction, for "arah ..." labels. */
function lineTerminiMap(): Map<string, { F: string, R: string }> {
  const out = new Map<string, { F: string, R: string }>()
  for (const line of TOPOLOGY) {
    if (line.operator !== 'TJ') continue
    const reverse = line.pathReverse ?? [...line.path].reverse()
    out.set(line.lineCode, {
      F: `${line.operator}-${line.path[line.path.length - 1]!.station}`,
      R: `${line.operator}-${reverse[reverse.length - 1]!.station}`
    })
  }
  return out
}

function topologyDirectionPairs(): Set<string> {
  const pairs = new Set<string>()
  for (const line of TOPOLOGY) {
    if (line.operator !== 'TJ') continue
    const reverse = line.pathReverse ?? line.path
    for (const stop of line.path) pairs.add(dirKey(line.lineCode, `${line.operator}-${stop.station}`, 'F'))
    for (const stop of reverse) pairs.add(dirKey(line.lineCode, `${line.operator}-${stop.station}`, 'R'))
  }
  return pairs
}

interface Derived {
  /** Per-(line, station) headway, seconds. */
  perStop: Map<string, number>
  /** Only where the two directions differ. */
  perDirection: Map<string, number>
  /** Per-line fallback, seconds. */
  perLine: Map<string, number>
  /** Lines that run only at weekends. */
  weekendOnly: Set<string>
  /** Days each line runs. Absent means every day. */
  dayMask: Map<string, number>
  /** `${day}:${key}` headways that differ from the weekday. Sparse. */
  dayHeadways: Map<string, number>
  /** Pairs that fell back to their line's value. */
  fellBack: string[]
}

/**
 * Combined TJ frequency per (line, stop), on weekdays. Key on `route_id`, which stationLines and
 * edges use, not `route_short_name`.
 */
function tjHeadways(topology: Set<string>, topologyByDirection: Set<string>): Derived {
  const lineTermini = lineTerminiMap()
  const trips = new Map(load('trips.txt').map(t => [t.trip_id!, t]))
  const scopedRoutes = new Set(
    load('routes.txt').filter(r => SCOPE_DESC.has(r.route_desc!)).map(r => r.route_id!)
  )
  const calendar = new Map(load('calendar.txt').map(c => [c.service_id!, c]))

  const dayBitsFor = (serviceId: string): DayName[] => dayBits(calendar.get(serviceId))

  // Never merge Saturday and Sunday: `HM` adds Sunday trips on top of `SH`.
  const headwaysByDay: Record<DayName, Map<string, number[]>> = {
    WD: new Map(), SAT: new Map(), SUN: new Map()
  }
  const linesByDay: Record<DayName, Set<string>> = {
    WD: new Set(), SAT: new Set(), SUN: new Set()
  }
  for (const row of load('frequencies.txt')) {
    const trip = trips.get(row.trip_id!)
    if (!trip || !scopedRoutes.has(trip.route_id!) || STALE_SERVICES.has(trip.service_id!)) continue

    const headway = Number(row.headway_secs)
    if (!Number.isFinite(headway) || headway <= 0) continue

    for (const day of dayBitsFor(trip.service_id!)) {
      linesByDay[day].add(trip.route_id!)
      const bucket = headwaysByDay[day]
      bucket.set(row.trip_id!, [...(bucket.get(row.trip_id!) ?? []), headway])
    }
  }

  // Every scoped trip, whatever its day, or weekend-only lines lose their per-stop rows.
  const scopedTrips = new Set<string>([
    ...headwaysByDay.WD.keys(), ...headwaysByDay.SAT.keys(), ...headwaysByDay.SUN.keys()
  ])

  /** Collapse platforms onto their parent halte, as generateTJSQL does. */
  const stops = new Map(load('stops.txt').map(s => [s.stop_id!, s]))
  const collapse = (id: string): string => {
    const stop = stops.get(id)
    return stop?.parent_station ? stop.parent_station : id
  }

  // Gather whole sequences first; direction is decided from all of a trip's stops.
  const sequences = new Map<string, { seq: number, station: string }[]>()
  for (const row of load('stop_times.txt')) {
    if (!scopedTrips.has(row.trip_id!)) continue
    const list = sequences.get(row.trip_id!) ?? []
    list.push({ seq: Number(row.stop_sequence), station: collapse(row.stop_id!) })
    sequences.set(row.trip_id!, list)
  }
  for (const list of sequences.values()) list.sort((a, b) => a.seq - b.seq)

  const indices = directionIndices()
  const directionCounts = { F: 0, R: 0, BOTH: 0 }

  /** Derive one day bucket. Every bucket shares this. */
  const deriveBucket = (bucketHeadways: Map<string, number[]>) => {
    const perStopHeadways = new Map<string, number[]>()
    const perDirHeadways = new Map<string, number[]>()
    const perLineHeadways = new Map<string, number[]>()

    for (const [tripId, headways] of bucketHeadways) {
      const trip = trips.get(tripId)!
      const line = trip.route_id!
      const ordered = (sequences.get(tripId) ?? []).map(r => r.station)
      const directions = tripDirections(ordered, indices.get(line))
      directionCounts[directions.length === 2 ? 'BOTH' : directions[0]!]++

      // Count a trip once per stop, even on a loop.
      for (const station of new Set(ordered)) {
        const stationId = `TJ-${station}`
        const key = stopKey(line, stationId)
        perStopHeadways.set(key, [...(perStopHeadways.get(key) ?? []), ...headways])
        for (const dir of directions) {
          const dk = dirKey(line, stationId, dir)
          perDirHeadways.set(dk, [...(perDirHeadways.get(dk) ?? []), ...headways])
        }
      }
    }
    for (const [tripId, headways] of bucketHeadways) {
      const line = trips.get(tripId)!.route_id!
      perLineHeadways.set(line, [...(perLineHeadways.get(line) ?? []), ...headways])
    }

    const perStop = new Map<string, number>()
    for (const [key, headways] of perStopHeadways) {
      if (topology.has(key)) perStop.set(key, clamp(combine(headways)))
    }
    const perLine = new Map<string, number>()
    for (const [line, headways] of perLineHeadways) perLine.set(line, clamp(combine(headways)))

    // Keep only pairs whose directions differ, and always emit both halves.
    const perDirection = new Map<string, number>()
    for (const key of perStop.keys()) {
      const servesForward = topologyByDirection.has(`${key}@F`)
      const servesReverse = topologyByDirection.has(`${key}@R`)
      const forward = servesForward ? perDirHeadways.get(`${key}@F`) : undefined
      const reverse = servesReverse ? perDirHeadways.get(`${key}@R`) : undefined

      // A one-way halte gets one labelled row, so read the halves independently.
      if (servesForward !== servesReverse) {
        const only = servesForward ? 'F' : 'R'
        const headways = servesForward ? forward : reverse
        if (headways) perDirection.set(`${key}@${only}`, clamp(combine(headways)))
        continue
      }

      // Skip termini: nobody boards towards the halte they are standing at.
      const [lineCode, stationId] = [key.slice(0, key.indexOf('@')), key.slice(key.indexOf('@') + 1)]
      const terminus = lineTermini.get(lineCode)
      if (terminus && (terminus.F === stationId || terminus.R === stationId)) continue

      if (!forward || !reverse) continue
      const f = clamp(combine(forward))
      const r = clamp(combine(reverse))
      // Same both ways, so the combined value covers it.
      if (f === r) continue
      perDirection.set(`${key}@F`, f)
      perDirection.set(`${key}@R`, r)
    }

    return { perStop, perDirection, perLine }
  }

  const buckets = {
    WD: deriveBucket(headwaysByDay.WD),
    SAT: deriveBucket(headwaysByDay.SAT),
    SUN: deriveBucket(headwaysByDay.SUN)
  }
  const { perStop, perDirection, perLine } = buckets.WD

  /** Collect pairs without data, but don't store them; `source: 'STOP'` must mean measured. */
  const fellBack = [...topology]
    .filter(key => !perStop.has(key) && perLine.has(key.split('@')[0]!))

  console.log(`  TJ trips by direction: F=${directionCounts.F} R=${directionCounts.R} both/loop=${directionCounts.BOTH}`)

  // Days each line runs. Include unroutable lines, which /headway still shows.
  const dayMask = new Map<string, number>()
  for (const day of DAY_NAMES) {
    for (const line of linesByDay[day]) {
      dayMask.set(line, (dayMask.get(line) ?? 0) | packDayMask([day]))
    }
  }

  // Keep only values that differ from the weekday; a miss falls back to it.
  const dayHeadways = new Map<string, number>()
  for (const day of DAY_NAMES) {
    if (day === 'WD') continue
    const bucket = buckets[day]
    for (const [key, value] of bucket.perLine) {
      if (perLine.get(key) !== value) dayHeadways.set(`${day}:${key}`, value)
    }
    for (const [key, value] of bucket.perStop) {
      if (perStop.get(key) !== value) dayHeadways.set(`${day}:${key}`, value)
    }
  }

  return {
    perStop,
    perDirection,
    perLine,
    // Lines with no weekday bit.
    weekendOnly: new Set([...dayMask].filter(([, m]) => (m & 0b100) === 0).map(([l]) => l)),
    dayMask,
    dayHeadways,
    fellBack
  }
}

/** Median rail gap per (line, station). Use distinct departure times, or shared minutes count as zero. */
function railHeadways(): Derived {
  // Weekday boards only; mixing day types halves the gap. Use `& 4`, so every-day boards count.
  const sql = `SELECT lineCode, stationId, boundFor, estimatedDeparture FROM schedules
               WHERE lineCode IS NOT NULL AND lineCode != 'NUL'
                 AND (dayMask & 4) != 0`
  const raw = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'commute', '--local', '--command', sql, '--json'],
    { cwd: `${__dirname}/../../..`, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 }
  )
  const rows = JSON.parse(raw.slice(raw.indexOf('[')))[0].results as {
    lineCode: string
    stationId: string
    estimatedDeparture: string
  }[]

  // Group by station: a rider waits at one stop.
  const byStop = new Map<string, Set<number>>()
  for (const row of rows) {
    const key = stopKey(row.lineCode, row.stationId)
    const times = byStop.get(key) ?? new Set<number>()
    times.add(toSeconds(row.estimatedDeparture.slice(-8)))
    byStop.set(key, times)
  }

  const median = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)]!
  }

  const perStop = new Map<string, number>()
  const gapsByLine = new Map<string, number[]>()
  for (const [key, times] of byStop) {
    const line = key.split('@')[0]!
    const sorted = [...times].sort((a, b) => a - b)
    const gaps: number[] = []
    for (let i = 1; i < sorted.length; i++) {
      const gap = sorted[i]! - sorted[i - 1]!
      // Over two hours is the overnight break.
      if (gap > 0 && gap <= 7200) gaps.push(gap)
    }
    if (gaps.length === 0) continue
    perStop.set(key, clamp(median(gaps)))
    gapsByLine.set(line, [...(gapsByLine.get(line) ?? []), ...gaps])
  }

  const perLine = new Map<string, number>()
  for (const [line, gaps] of gapsByLine) perLine.set(line, clamp(median(gaps)))

  // Rail shows real departures, so skip the directional split.
  // Treat every line as running all three days.
  return {
    perStop,
    perDirection: new Map(),
    perLine,
    weekendOnly: new Set(),
    dayMask: new Map(),
    dayHeadways: new Map(),
    fellBack: []
  }
}

/** Guard the run, so importing the helpers doesn't regenerate. */
function main(): void {
  const topology = topologyPairs()
  const tj = tjHeadways(topology, topologyDirectionPairs())
  const rail = railHeadways()

  const perLine = new Map([...tj.perLine, ...rail.perLine])
  const perStop = new Map([...tj.perStop, ...rail.perStop])
  for (const [line, seconds] of Object.entries(OVERRIDES)) perLine.set(line, clamp(seconds))

  const perDirection = new Map([...tj.perDirection, ...rail.perDirection])

  // Store ids, so renaming a station needs no regeneration.
  const termini = lineTerminiMap()

  const weekendOnly = [...tj.weekendOnly].sort((a, b) => a.localeCompare(b))
  const maskEntries = [...tj.dayMask].filter(([, m]) => m !== 0b111).sort(([a], [b]) => a.localeCompare(b))
  const dayHeadwayEntries = [...tj.dayHeadways].sort(([a], [b]) => a.localeCompare(b))
  const lineEntries = [...perLine].sort(([a], [b]) => a.localeCompare(b))
  const stopEntries = [...perStop].sort(([a], [b]) => a.localeCompare(b))
  const dirEntries = [...perDirection].sort(([a], [b]) => a.localeCompare(b))
  const terminusEntries = [...termini].sort(([a], [b]) => a.localeCompare(b))
  const overridden = new Set(Object.keys(OVERRIDES))

  const fileTS = '/**\n'
    + ' * Average seconds between vehicles, per line, stop and direction. GENERATED, re-run `pnpm --filter\n'
    + ' * api generate:headways`. See generateHeadways.ts.\n'
    + ' */\n\n'
    + '/** Per-line fallback for stops with no value of their own. */\n'
    + 'export const HEADWAYS_S: Record<string, number> = {\n'
    + lineEntries.map(([line, s]) => `  '${line}': ${s}${overridden.has(line) ? ' // HAND-OVERRIDE' : ''}`).join(',\n')
    + '\n}\n\n'
    + '/** Keyed `${lineCode}@${stationId}`. */\n'
    + 'export const STOP_HEADWAYS_S: Record<string, number> = {\n'
    + stopEntries.map(([key, s]) => `  '${key}': ${s}`).join(',\n')
    + '\n}\n\n'
    + '/** Weekend-only lines. Give them no weekday value. */\n'
    + `export const WEEKEND_ONLY_LINES: readonly string[] = [${weekendOnly.map(l => `'${l}'`).join(', ')}]\n\n`
    + '/**\n'
    + ' * Only where the two directions differ. `F` follows TOPOLOGY `path`, `R` follows `pathReverse`;\n'
    + ' * both are always present.\n'
    + ' */\n'
    + 'export const DIRECTIONAL_HEADWAYS_S: Record<string, number> = {\n'
    + dirEntries.map(([key, s]) => `  '${key}': ${s}`).join(',\n')
    + '\n}\n\n'
    + '/** Days each line runs: WD | SAT | SUN. Absent means every day. Test bits, not equality. */\n'
    + 'export const LINE_DAY_MASK: Record<string, number> = {\n'
    + maskEntries.map(([line, m]) => `  '${line}': 0b${m.toString(2).padStart(3, '0')}`).join(',\n')
    + '\n}\n\n'
    + '/**\n'
    + ' * Values that differ from the weekday, keyed `${day}:${weekdayKey}`. A miss means the weekday value\n'
    + ' * applies.\n'
    + ' */\n'
    + 'export const DAY_HEADWAYS_S: Record<string, number> = {\n'
    + dayHeadwayEntries.map(([key, s]) => `  '${key}': ${s}`).join(',\n')
    + '\n}\n\n'
    + '/** Terminus station id per line and direction, for "arah ..." labels. */\n'
    + 'export const LINE_TERMINI: Record<string, { F: string, R: string }> = {\n'
    + terminusEntries.map(([line, t]) => `  '${line}': { F: '${t.F}', R: '${t.R}' }`).join(',\n')
    + '\n}\n'

  fs.writeFileSync(OUT_PATH, fileTS)

  console.log(`Wrote ${lineEntries.length} line headways and ${stopEntries.length} stop headways to ${OUT_PATH}`)
  const twoWay = dirEntries.filter(([k]) => perDirection.has(`${k.slice(0, -1)}${k.endsWith('F') ? 'R' : 'F'}`)).length
  console.log(`  Directional:          ${twoWay / 2} split pairs + ${dirEntries.length - twoWay} one-way stops = ${dirEntries.length} entries`)
  console.log(`  Termini:              ${terminusEntries.length} corridors`)
  console.log(`  TJ   — ${tj.perLine.size} lines, ${tj.perStop.size} stop pairs (of ${topology.size} in TOPOLOGY)`)
  console.log(`  Rail — ${rail.perLine.size} lines, ${rail.perStop.size} stop pairs`)
  if (weekendOnly.length > 0) console.log(`  Weekend-only lines:   ${weekendOnly.join(', ')}`)
  if (tj.fellBack.length > 0) console.log(`  Line-level fallbacks: ${tj.fellBack.sort().join(', ')}`)
  if (overridden.size > 0) console.log(`  Hand overrides:       ${[...overridden].join(', ')}`)

  /** Name pairs without a value: a weekend-only line, or a real gap. */
  const uncovered = [...topology].filter(k => !perStop.has(k))
  if (uncovered.length > 0) {
    const byLine = new Map<string, number>()
    for (const key of uncovered) {
      const line = key.split('@')[0]!
      byLine.set(line, (byLine.get(line) ?? 0) + 1)
    }
    const summary = [...byLine].sort(([a], [b]) => a.localeCompare(b))
      .map(([line, n]) => `${line}:${n}${tj.weekendOnly.has(line) ? ' (weekend-only)' : ''}`)
    console.log(`  No weekday value:     ${uncovered.length} pairs — ${summary.join(', ')}`)
  }
}

if (require.main === module) main()
