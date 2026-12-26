import * as fs from 'node:fs'
import * as path from 'node:path'
import { DAY_MASK_ALL } from 'db/schemas/schedules'
import { chunkArray } from 'utils/chunk'
import { fromFeedStationCode } from '../formatters'
import { APT_CGK_LINE, BOGOR_LINE, CIKARANG_LINE, RANGKASBITUNG_LINE, TANGERANG_LINE, TANJUNG_PRIOK_LINE } from '../lines'

// One-off: turn the December 2026 GAPEKA into SQL. Run `python3 extract_gapeka.py <gapeka.pdf>
// gapeka.json 660 1513`, then `pnpm --filter api generate:gapeka-timetable gapeka.json`. `Ls` means
// the train passes; `Berh` means it stops at an unprinted time, which gets interpolated.

const OUTPUT_SQL_PATH = path.resolve(__dirname, '../../../db/scripts/kci_gapeka_timetable.sql')

/** [row number, station code, Datang, Berangkat] */
export type GapekaRow = [number, string, string, string]

export interface GapekaTrip {
  ka: string
  label: string
  from: string
  to: string
  rows: GapekaRow[]
}

export interface GapekaFile {
  source?: string
  trips: GapekaTrip[]
}

const LINE_BY_LABEL: Record<string, string> = {
  'Commuter Line Bogor': BOGOR_LINE.lineCode,
  'Commuter Line Cikarang': CIKARANG_LINE.lineCode,
  'Commuter Line Rangkasbitung': RANGKASBITUNG_LINE.lineCode,
  'Commuter Line Tangerang': TANGERANG_LINE.lineCode,
  'Commuter Line Tanjungpriuk': TANJUNG_PRIOK_LINE.lineCode,
  // The airport train, Bogor runs included.
  'Commuter Line BST': APT_CGK_LINE.lineCode,
  // Lines we don't model; the kci.id feed stores NUL too.
  'Commuter Line Merak': 'NUL',
  'Commuter Line Walahar': 'NUL',
  'Commuter Line Jatiluhur': 'NUL'
}

/** Display name of every terminus. */
const TERMINUS_NAMES: Record<string, string> = {
  JAKK: 'Jakarta Kota',
  BOO: 'Bogor',
  DP: 'Depok',
  BJD: 'Bojonggede',
  NMO: 'Nambo',
  MRI: 'Manggarai',
  DU: 'Duri',
  BST: 'Bandara Soekarno-Hatta',
  THB: 'Tanah Abang',
  RK: 'Rangkasbitung',
  PRP: 'Parung Panjang',
  SRP: 'Serpong',
  TGS: 'Tigaraksa',
  MJ: 'Maja',
  TNG: 'Tangerang',
  AK: 'Angke',
  KPB: 'Kampung Bandan',
  CKR: 'Cikarang',
  BKS: 'Bekasi',
  TB: 'Tambun',
  TPK: 'Tanjung Priok',
  MER: 'Merak',
  PWK: 'Purwakarta',
  CKP: 'Cikampek',
  JNG: 'Jatinegara',
  KRI: 'Kranji',
  CC: 'Cicayur'
}

const TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/
const isTime = (cell: string): boolean => TIME.test(cell)

function toSeconds(cell: string): number {
  const match = TIME.exec(cell)!
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0)
}

export function formatTime(seconds: number): string {
  const wrapped = ((Math.round(seconds / 60) * 60) % 86400 + 86400) % 86400
  const hours = Math.floor(wrapped / 3600)
  const minutes = Math.floor((wrapped % 3600) / 60)
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`
}

export interface TripStop {
  station: string
  /** Seconds since the service day's midnight, past 86400 after it. */
  arrival: number
  departure: number
}

/** Every stop of a trip, with unprinted times interpolated by row. */
export function stopsOf(trip: GapekaTrip): TripStop[] {
  const { rows } = trip
  /** Interpolate from arrivals behind and departures ahead. */
  const printed = rows.map(([, , arrival, departure]) => ({
    arrival: isTime(arrival) ? toSeconds(arrival) : null,
    departure: isTime(departure) ? toSeconds(departure) : null
  }))

  // A time that goes backwards is the next day.
  let offset = 0
  let last = -1
  for (const cell of printed) {
    for (const key of ['arrival', 'departure'] as const) {
      const value = cell[key]
      if (value === null) continue
      if (value + offset < last) offset += 86400
      cell[key] = value + offset
      last = value + offset
    }
  }

  const known = (index: number): number | null => printed[index]!.departure ?? printed[index]!.arrival
  const stops: TripStop[] = []

  rows.forEach(([, station, arrivalCell, departureCell], index) => {
    const isEnd = index === 0 || index === rows.length - 1
    if (!isEnd && !isTime(arrivalCell) && arrivalCell !== 'Berh') return

    const { arrival, departure } = printed[index]!
    let at = arrival ?? departure
    if (at === null) {
      let before = index - 1
      while (before >= 0 && known(before) === null) before--
      let after = index + 1
      while (after < rows.length && known(after) === null) after++
      if (before < 0 || after >= rows.length) throw new Error(`KA ${trip.ka}: no printed time to place ${station}`)
      const t0 = printed[before]!.departure ?? printed[before]!.arrival!
      const t1 = printed[after]!.arrival ?? printed[after]!.departure!
      at = t0 + (t1 - t0) * (index - before) / (after - before)
    }
    void departureCell
    stops.push({ station, arrival: arrival ?? at, departure: departure ?? at })
  })
  return stops
}

/** One run of the timetable, possibly two chained trips. */
interface Run {
  tripNumber: string
  lineCode: string
  stops: TripStop[]
  terminus: string
}

/** BNI City has no printed time. Pin it to the booking app's offsets instead of interpolating. */
const SUDB_AFTER_MRI_SECONDS = 7 * 60
const SUDB_AFTER_DU_SECONDS = 9 * 60

export function pinBniCity(stops: TripStop[]): TripStop[] {
  const at = stops.findIndex(stop => stop.station === 'SUDB')
  if (at < 0) return stops
  const anchor = (station: string, offset: number): TripStop[] | null => {
    const from = stops.findIndex(stop => stop.station === station)
    if (from < 0 || from > at) return null
    const time = stops[from]!.departure + offset
    return stops.map((stop, index) => (index === at ? { ...stop, arrival: time, departure: time } : stop))
  }
  return anchor('MRI', SUDB_AFTER_MRI_SECONDS) ?? anchor('DU', SUDB_AFTER_DU_SECONDS) ?? stops
}

const digits = (ka: string): string => ka.replace(/\D/g, '')

/**
 * Join airport legs split at Duri (809 + 810 = 809A810A) when they meet within this gap. A lone leg
 * is its number + 'A'.
 */
const MAX_JOIN_GAP_SECONDS = 10 * 60

function airportRuns(trips: GapekaTrip[]): Run[] {
  const byNumber = new Map(trips.map(trip => [Number(digits(trip.ka)), trip]))
  const used = new Set<GapekaTrip>()
  const runs: Run[] = []

  for (const trip of [...trips].sort((a, b) => Number(digits(a.ka)) - Number(digits(b.ka)))) {
    if (used.has(trip)) continue
    used.add(trip)
    const stops = pinBniCity(stopsOf(trip))
    const next = byNumber.get(Number(digits(trip.ka)) + 1)
    let tripNumber = `${digits(trip.ka)}A`
    let terminus = trip.to

    if (next && !used.has(next) && next.from === trip.to) {
      const nextStops = pinBniCity(stopsOf(next))
      const arrives = stops[stops.length - 1]!.arrival
      // The next leg's clock restarts, so compare on one day.
      const departs = nextStops[0]!.departure
      const gap = ((departs - arrives) % 86400 + 86400) % 86400
      if (gap <= MAX_JOIN_GAP_SECONDS) {
        used.add(next)
        // Shift the second leg onto the first's clock.
        const shift = Math.round((arrives + gap - departs) / 86400) * 86400
        tripNumber = `${digits(trip.ka)}A${digits(next.ka)}A`
        terminus = next.to
        // The junction is one stop: arrive on one leg, leave on the other.
        const junction = stops.pop()!
        stops.push({ station: junction.station, arrival: junction.arrival, departure: nextStops[0]!.departure + shift })
        stops.push(...nextStops.slice(1).map(stop => ({ ...stop, arrival: stop.arrival + shift, departure: stop.departure + shift })))
      }
    }
    runs.push({ tripNumber, lineCode: APT_CGK_LINE.lineCode, stops, terminus })
  }
  return runs
}

export interface BoardRow {
  id: string
  stationId: string
  tripNumber: string
  estimatedDeparture: string
  estimatedArrival: string
  boundFor: string
  lineCode: string
}

export interface Conversion {
  /** Rows by our station code. */
  boards: Map<string, BoardRow[]>
  /** Trips left out, with the reason. */
  skipped: Map<string, number>
}

export function convertGapeka(file: GapekaFile): Conversion {
  const boards = new Map<string, BoardRow[]>()
  const skipped = new Map<string, number>()

  const runs: Run[] = []
  const airport: GapekaTrip[] = []
  for (const trip of file.trips) {
    const lineCode = LINE_BY_LABEL[trip.label]
    if (!lineCode) {
      skipped.set(trip.label, (skipped.get(trip.label) ?? 0) + 1)
      continue
    }
    if (lineCode === APT_CGK_LINE.lineCode) airport.push(trip)
    else runs.push({ tripNumber: trip.ka, lineCode, stops: stopsOf(trip), terminus: trip.to })
  }
  runs.push(...airportRuns(airport))

  for (const run of runs) {
    const boundFor = TERMINUS_NAMES[run.terminus]
    if (!boundFor) throw new Error(`No display name for terminus ${run.terminus} (trip ${run.tripNumber}), add it to TERMINUS_NAMES`)
    const arrival = formatTime(run.stops[run.stops.length - 1]!.arrival)

    // The terminus is nowhere to board.
    for (const stop of run.stops.slice(0, -1)) {
      const station = fromFeedStationCode(stop.station)
      const stationId = `KCI-${station}`
      const rows = boards.get(station) ?? []
      // One row per id, last wins; a loop train stops twice.
      const id = `${stationId}-${run.tripNumber}`
      const row: BoardRow = {
        id, stationId, tripNumber: run.tripNumber, estimatedDeparture: formatTime(stop.departure),
        estimatedArrival: arrival, boundFor, lineCode: run.lineCode
      }
      const existing = rows.findIndex(r => r.id === id)
      if (existing >= 0) rows[existing] = row
      else rows.push(row)
      boards.set(station, rows)
    }
  }

  for (const rows of boards.values()) rows.sort((a, b) => a.estimatedDeparture.localeCompare(b.estimatedDeparture) || a.id.localeCompare(b.id))
  return { boards, skipped }
}

const INSERT_CHUNK_ROWS = 100
const esc = (value: string): string => value.replace(/'/g, '\'\'')
const lit = (value: string): string => `'${esc(value)}'`

export function buildSQL(boards: Map<string, BoardRow[]>, source: string): string {
  const blocks = [...boards].sort(([a], [b]) => a.localeCompare(b)).map(([station, rows]) => {
    const stationId = `KCI-${station}`
    const values = rows.map(row =>
      `  (${lit(row.id)}, ${lit(row.stationId)}, ${lit(row.tripNumber)}, ${lit(row.estimatedDeparture)},`
      + ` ${lit(row.estimatedArrival)}, ${lit(row.boundFor)}, ${lit(row.lineCode)}, ${DAY_MASK_ALL}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`)
    return `-- ${stationId}: ${rows.length} departures\n`
      // Replace line A's rows too, unlike the dump's SQL.
      + `DELETE FROM schedules WHERE stationId = ${lit(stationId)} AND dayMask = ${DAY_MASK_ALL};\n`
      + chunkArray(values, INSERT_CHUNK_ROWS).map(chunk =>
        'INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask, createdAt, updatedAt)\n'
        + 'SELECT * FROM (VALUES\n' + chunk.join(',\n') + '\n'
        + `) WHERE EXISTS (SELECT 1 FROM stations WHERE id = ${lit(stationId)});\n`).join('')
      + `UPDATE stations SET timetableSynced = 1 WHERE id = ${lit(stationId)};\n`
  })

  const header
    = '-- KCI timetable for GAPEKA 2026 (KP DJKA 116/2026, effective 2026-12-01) — GENERATED, do not edit by hand.\n'
      + `-- Source: ${source}. Regenerate with:\n`
      + '--   pnpm --filter api generate:gapeka-timetable <gapeka.json>\n'
      + '--\n'
      + '-- Replaces every board it lists, line A included. Apply, then bump API_VERSION:\n'
      + '--   wrangler d1 execute commute --local  --file=src/db/scripts/kci_gapeka_timetable.sql\n'
      + '--   wrangler d1 execute commute --remote --file=src/db/scripts/kci_gapeka_timetable.sql\n\n'
  return header + blocks.join('\n')
}

function main(): void {
  const input = process.argv[2]
  if (!input) {
    console.error('Usage: generate:gapeka-timetable <gapeka.json>')
    process.exit(1)
  }
  const file = JSON.parse(fs.readFileSync(input, 'utf-8')) as GapekaFile
  const { boards, skipped } = convertGapeka(file)
  fs.writeFileSync(OUTPUT_SQL_PATH, buildSQL(boards, file.source ? path.basename(file.source) : input))
  const rowCount = [...boards.values()].reduce((sum, rows) => sum + rows.length, 0)
  console.log(`${boards.size} stations, ${rowCount} departures -> ${path.relative(process.cwd(), OUTPUT_SQL_PATH)}`)
  for (const [label, count] of skipped) console.log(`Skipped ${count} x "${label}" (not a Jabodetabek line we store)`)
}

if (require.main === module) main()
