import * as fs from 'node:fs'
import * as path from 'node:path'
import { OPERATORS } from '@commute/constants'
import { TOPOLOGY } from 'db/data/topology'
import { DAY_MASK, DAY_MASK_ALL, DAY_MASK_WEEKEND, type NewSchedule } from 'db/schemas/schedules'
import { chunkArray } from 'utils/chunk'
import { collectStationIds } from 'utils/topology'
import { fromFeedStationCode } from './formatters'
import { toTimetableRows } from './sync'

/*
 * Turn a browser dump of kci.id into SQL; the site blocks non-browser clients.
 *
 * Open kci.id/perjalanan-krl/jadwal-kereta and run this in the DevTools console:
 *
 *   const xhr = { headers: { 'X-Requested-With': 'XMLHttpRequest' } }
 *   const st = await (await fetch('/api/krl/stations', xhr)).json()
 *   const ids = [...new Set([...st.data.filter(s => s.fg_enable !== 0).map(s => s.sta_id), 'GRG'])]
 *   const out = {}
 *   for (const id of ids) {
 *     const r = await fetch(`/api/krl/schedules?stationid=${id}&timefrom=00%3A00&timeto=23%3A59`, xhr)
 *     out[id] = r.ok ? await r.json() : { status: r.status, data: [] }
 *     console.log(id, r.status, out[id].data?.length)
 *     await new Promise(res => setTimeout(res, 1500))
 *   }
 *   const a = document.createElement('a')
 *   a.href = URL.createObjectURL(new Blob([JSON.stringify({ fetchedAt: new Date().toISOString(), stations: st, schedules: out })], { type: 'application/json' }))
 *   a.download = `kci-dump-${new Date().toISOString().slice(0, 10)}.json`
 *   a.click()
 *
 * Then run `pnpm --filter api generate:kci-timetable <path/to/kci-dump-YYYY-MM-DD.json>`.
 */

const OUTPUT_SQL_PATH = path.resolve(__dirname, '../../db/scripts/kci_timetable.sql')

/** What the console snippet saves. */
export interface KCIDump {
  fetchedAt: string
  /** Carries each station's region. */
  stations?: { data?: { sta_id: string, group_wil: number }[] }
  schedules: Record<string, unknown>
}

/** `group_wil` of Jabodetabek. Leave out other regions. */
const JABODETABEK_GROUP = 0

/** Line A, which generateBasoettaTimetableSQL owns, and trains without riders. */
const SKIPPED_TRAINS = /\b(BASOETTA|BST|DINAS)\b/i

/** Trains KCI added for weekdays in December 2026. The feed has no day types. */
const WEEKDAY_ONLY_TRAINS = new Set(['1047A', '1461A', '1462A', '1046A', '6058A', '5200A'])

/** Feeders that run on to Cikarang on weekdays under a new number, and end at Manggarai at weekends. */
const WEEKEND_FEEDERS = [
  { tripNumber: '5758', weekdayTrip: '6058A', arrival: '18:04:00' },
  { tripNumber: '5760', weekdayTrip: '5200A', arrival: '18:23:00' }
]

/** Minutes from Tanjung Priok to JIS. The feed drops JIS from every other train; the Gapeka stops them all. */
const TPK_TO_JIS_MIN = 5

export interface DumpBoard {
  stationCode: string
  rows: NewSchedule[]
}

export interface DumpConversion {
  boards: DumpBoard[]
  /** Feed codes whose request failed. Keep their board. */
  failed: string[]
  /** Feed codes without departures. Keep their board. */
  empty: string[]
  /** Feed codes outside Jabodetabek. */
  outsideRegion: string[]
  /** Trips moved to the line they really run on. */
  relabelled: { tripNumber: string, from: string, to: string }[]
}

/** Relabel a trip when its stops fit exactly one other line; the feed names lines after the trainset. */
function relabelOffLineTrips(boards: DumpBoard[]): DumpConversion['relabelled'] {
  const stationsOf = new Map(TOPOLOGY
    .filter(topology => topology.operator === OPERATORS.KCI.code)
    .map(topology => [topology.lineCode, new Set(collectStationIds(topology))]))

  const rowsByTrip = new Map<string, NewSchedule[]>()
  for (const row of boards.flatMap(board => board.rows)) {
    if (!row.tripNumber) continue
    const rows = rowsByTrip.get(row.tripNumber) ?? []
    rows.push(row)
    rowsByTrip.set(row.tripNumber, rows)
  }

  const relabelled: DumpConversion['relabelled'] = []
  for (const [tripNumber, rows] of rowsByTrip) {
    const lineCode = rows[0]!.lineCode
    const labelled = lineCode ? stationsOf.get(lineCode) : undefined
    // Don't guess at NUL or mixed labels.
    if (!labelled || rows.some(row => row.lineCode !== lineCode)) continue
    if (rows.every(row => labelled.has(row.stationId))) continue

    const fits = [...stationsOf].filter(([, stations]) => rows.every(row => stations.has(row.stationId)))
    if (fits.length !== 1) continue

    const to = fits[0]![0]
    for (const row of rows) row.lineCode = to
    relabelled.push({ tripNumber, from: lineCode!, to })
  }
  return relabelled
}

function withoutSkipped(body: unknown): unknown {
  const data = (body as { data?: { ka_name?: string }[] } | null)?.data
  if (!Array.isArray(data)) return body
  return { ...(body as object), data: data.filter(train => !SKIPPED_TRAINS.test(train.ka_name ?? '')) }
}

function boardOf(boards: DumpBoard[], stationCode: string): DumpBoard | undefined {
  return boards.find(board => board.stationCode === stationCode)
}

function addMinutes(time: string, minutes: number): string {
  const [h, m, s] = time.split(':')
  const total = (Number(h) * 60 + Number(m) + minutes) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}:${s}`
}

function restoreJisStops(boards: DumpBoard[]): void {
  const jis = boardOf(boards, 'JIS')
  if (!jis) return
  const present = new Set(jis.rows.map(row => row.tripNumber))
  for (const row of boardOf(boards, 'TPK')?.rows ?? []) {
    if (present.has(row.tripNumber)) continue
    jis.rows.push({
      ...row,
      id: `KCI-JIS-${row.tripNumber}`,
      stationId: 'KCI-JIS',
      estimatedDeparture: addMinutes(String(row.estimatedDeparture), TPK_TO_JIS_MIN)
    })
  }
}

function applyDayMasks(boards: DumpBoard[]): void {
  for (const board of boards) {
    for (const row of board.rows) row.dayMask = WEEKDAY_ONLY_TRAINS.has(row.tripNumber ?? '') ? DAY_MASK.WD : DAY_MASK_ALL
  }
  for (const { tripNumber, weekdayTrip, arrival } of WEEKEND_FEEDERS) {
    const end = boardOf(boards, 'MRI')?.rows.find(row => row.tripNumber === weekdayTrip)
    if (!end) continue
    for (const board of boards) {
      const row = board.rows.find(r => r.tripNumber === weekdayTrip)
      if (!row || row.estimatedDeparture >= end.estimatedDeparture) continue
      board.rows.push({
        ...row,
        id: `KCI-${board.stationCode}-${tripNumber}`,
        tripNumber,
        boundFor: 'Manggarai',
        estimatedArrival: arrival,
        dayMask: DAY_MASK_WEEKEND
      })
    }
  }
}

/** Every board, keyed by our codes. Never let a failed or empty response wipe a board. */
export function convertDump(dump: KCIDump): DumpConversion {
  const result: DumpConversion = { boards: [], failed: [], empty: [], outsideRegion: [], relabelled: [] }

  /** Region by station. Check our code and the feed's, since the list can lag a rename. */
  const groupOf = new Map((dump.stations?.data ?? []).map(station => [station.sta_id, station.group_wil]))

  for (const [feedCode, body] of Object.entries(dump.schedules)) {
    const stationCode = fromFeedStationCode(feedCode)
    const group = groupOf.get(feedCode) ?? groupOf.get(stationCode)
    if (groupOf.size > 0 && group !== JABODETABEK_GROUP) {
      result.outsideRegion.push(feedCode)
      continue
    }
    const rows = toTimetableRows(stationCode, withoutSkipped(body))
    if (!rows) result.failed.push(feedCode)
    else if (rows.length === 0) result.empty.push(feedCode)
    else {
      /** One row per id, last wins, like insertTimetable. */
      const deduped = [...new Map(rows.map(row => [row.id, row])).values()]
      result.boards.push({ stationCode, rows: deduped })
    }
  }

  result.relabelled = relabelOffLineTrips(result.boards)
  restoreJisStops(result.boards)
  applyDayMasks(result.boards)
  return result
}

const INSERT_CHUNK_ROWS = 100

const esc = (value: string): string => value.replace(/'/g, '\'\'')
const literal = (value: unknown): string => (value === null || value === undefined ? 'NULL' : `'${esc(String(value))}'`)

export function buildTimetableSQL(boards: DumpBoard[], fetchedAt: string): string {
  const blocks = boards.map(({ stationCode, rows }) => {
    const stationId = `KCI-${stationCode}`
    const values = rows.map(row =>
      `  (${literal(row.id)}, ${literal(row.stationId)}, ${literal(row.tripNumber)}, ${literal(row.estimatedDeparture)},`
      + ` ${literal(row.estimatedArrival)}, ${literal(row.boundFor)}, ${literal(row.lineCode)}, ${row.dayMask ?? DAY_MASK_ALL}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)

    return `-- ${stationId}: ${rows.length} departures\n`
      // Clear every day type. Spare line A; generateBasoettaTimetableSQL owns those rows.
      + `DELETE FROM schedules WHERE stationId = '${esc(stationId)}' AND lineCode <> 'A';\n`
      // Skip stations we don't carry, and chunk under D1's size limit.
      + chunkArray(values, INSERT_CHUNK_ROWS).map(chunk =>
        'INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask, createdAt, updatedAt)\n'
        + 'SELECT * FROM (VALUES\n'
        + chunk.join(',\n') + '\n'
        + `) WHERE EXISTS (SELECT 1 FROM stations WHERE id = '${esc(stationId)}');\n`).join('')
      + `UPDATE stations SET timetableSynced = 1 WHERE id = '${esc(stationId)}';\n`
  })

  const header
    = '-- KCI timetable — GENERATED from a browser dump of kci.id, do not edit by hand.\n'
      + `-- Dump fetched ${fetchedAt}. Regenerate with:\n`
      + '--   pnpm --filter api generate:kci-timetable <dump.json>\n'
      + '--\n'
      + '-- Apply, then bump API_VERSION so cached boards and routes pick it up:\n'
      + '--   wrangler d1 execute commute --local  --file=src/db/scripts/kci_timetable.sql\n'
      + '--   wrangler d1 execute commute --remote --file=src/db/scripts/kci_timetable.sql\n\n'

  return header + blocks.join('\n')
}

function main(): void {
  const dumpPath = process.argv[2]
  if (!dumpPath) {
    console.error('Usage: generate:kci-timetable <path/to/kci-dump.json>')
    process.exit(1)
  }

  const dump = JSON.parse(fs.readFileSync(dumpPath, 'utf-8')) as KCIDump
  const { boards, failed, empty, outsideRegion, relabelled } = convertDump(dump)

  // Nothing converted means a broken dump.
  if (boards.length === 0) {
    console.error(`No usable boards in ${dumpPath} (${failed.length} failed, ${empty.length} empty)`)
    process.exit(1)
  }

  fs.writeFileSync(OUTPUT_SQL_PATH, buildTimetableSQL(boards, dump.fetchedAt))

  const rowCount = boards.reduce((sum, board) => sum + board.rows.length, 0)
  console.log(`${boards.length} stations, ${rowCount} departures -> ${path.relative(process.cwd(), OUTPUT_SQL_PATH)}`)
  if (failed.length > 0) console.warn(`Failed, boards left as they are: ${failed.join(', ')}`)
  if (outsideRegion.length > 0) console.log(`Outside Jabodetabek, skipped: ${outsideRegion.join(', ')}`)
  if (empty.length > 0) console.warn(`Empty, boards left as they are: ${empty.join(', ')}`)
  for (const { tripNumber, from, to } of relabelled) console.log(`Relabelled ${tripNumber} ${from} -> ${to}: its stops are all on ${to}, not ${from}`)
  const unknownLines = boards.flatMap(board => board.rows).filter(row => row.lineCode === 'NUL').length
  if (unknownLines > 0) console.warn(`${unknownLines} departures on an unrecognised line name (stored as NUL)`)
}

if (require.main === module) main()
