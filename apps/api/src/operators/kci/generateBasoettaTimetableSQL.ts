import * as fs from 'node:fs'
import * as path from 'node:path'
import { DAY_MASK_ALL } from 'db/schemas/schedules'

// Generate the Soekarno-Hatta line's timetable from KCI's booking app. Offline only; never put it
// in /sync. Run `pnpm --filter api generate:basoetta-timetable [--date=2026-09-05]`.

const ENDPOINT = 'https://airport-train.kci.id/train-schedule'
const OUTPUT_SQL_PATH = path.resolve(__dirname, '../../db/scripts/kci_basoetta_timetable.sql')

/**
 * Changes on every KCI redeploy; a stale one returns no trips. Copy it from DevTools > Network >
 * train-schedule > Request Headers > next-action.
 */
const NEXT_ACTION = '60d731219d2a2fa7de70494d4a721b4eff2eaf3457'

/** Must match the booking app exactly, or it silently returns no trips. Not stations.formattedName. */
const QUERY_NAMES: Record<string, string> = {
  MRI: 'manggarai',
  SUDB: 'bni city',
  DU: 'duri',
  RW: 'rawa buaya',
  BPR: 'batuceper',
  BST: 'bandara soekarno hatta'
}

/** The terminus's display name. */
const BOUND_FOR: Record<string, string> = {
  BST: 'Bandara Soekarno-Hatta',
  MRI: 'Manggarai'
}

/** Responses have no intermediate stops, so query each origin. */
const NORTHBOUND_ORIGINS = ['MRI', 'SUDB', 'DU', 'RW', 'BPR'] // -> BST
const SOUTHBOUND_ORIGINS = ['BST', 'BPR', 'RW', 'DU', 'SUDB'] // -> MRI

/** Be polite: this is a live booking backend. */
const REQUEST_DELAY_MS = 400

export interface Trip {
  noka: string
  departure: string
  arrival: string
  fare: number | null
}

export interface ScheduleRow {
  station: string
  terminus: string
  trip: Trip
}

/** Two elements; the second is the form's empty time filter. */
export function buildRequestBody(origin: string, destination: string, tripdate: string): string {
  const originName = QUERY_NAMES[origin]
  const destinationName = QUERY_NAMES[destination]
  if (!originName || !destinationName) {
    throw new Error(`No query name for ${!originName ? origin : destination} — see QUERY_NAMES`)
  }

  return JSON.stringify([
    {
      staorigincode: origin,
      stadestinationcode: destination,
      tripdate,
      passengercount: 1,
      staoriginname: `${originName}, jabodetabek`,
      staoriginstation: originName,
      stadestinationname: `${destinationName}, jabodetabek`,
      stadestinationstation: destinationName,
      staregioncode: 'JABO'
    },
    { arrival: [], depart: [] }
  ])
}

/**
 * Pull trip objects out of an RSC stream: find each `"noka":"` and match its braces. Skip slices
 * that don't parse; the tail is often cut.
 */
export function parseFlightStream(text: string): Trip[] {
  const byNoka = new Map<string, Trip>()

  for (const match of text.matchAll(/"noka":"/g)) {
    const start = text.lastIndexOf('{', match.index)
    if (start === -1) continue

    let depth = 0
    let end = -1
    for (let i = start; i < text.length; i++) {
      const char = text[i]
      if (char === '{') depth++
      else if (char === '}') {
        depth--
        if (depth === 0) {
          end = i
          break
        }
      }
    }
    if (end === -1) continue

    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>
    } catch {
      continue
    }

    const noka = parsed.noka
    const departure = parsed.departure
    const arrival = parsed.arrival
    if (typeof noka !== 'string' || typeof departure !== 'string' || typeof arrival !== 'string') continue
    if (byNoka.has(noka)) continue

    const fareLists = parsed.fareLists
    const firstFare = Array.isArray(fareLists) ? fareLists[0] as Record<string, unknown> | undefined : undefined
    const totamount = firstFare?.totamount

    byNoka.set(noka, {
      noka,
      departure,
      arrival,
      fare: typeof totamount === 'number' ? totamount : null
    })
  }

  return [...byNoka.values()]
}

/** 'HHMM' to 'HH:MM:SS'. Always zero-pad: timetables sort as text. */
export function normalizeTime(raw: string): string | null {
  const match = raw.trim().match(/^([01]\d|2[0-3])([0-5]\d)$/)
  if (!match?.[1] || !match[2]) return null
  return `${match[1]}:${match[2]}:00`
}

const esc = (value: string): string => value.replace(/'/g, '\'\'')

/** One file for the line. Delete by station and line, since KCI sync owns the other rows. */
export function buildTimetableSQL(rows: ScheduleRow[], tripdate: string): string {
  const byStation = new Map<string, ScheduleRow[]>()
  for (const row of rows) {
    const existing = byStation.get(row.station) ?? []
    existing.push(row)
    byStation.set(row.station, existing)
  }

  const blocks: string[] = []
  for (const [station, stationRows] of byStation) {
    const stationId = `KCI-${station}`
    const values = stationRows
      .slice()
      .sort((a, b) => a.trip.departure.localeCompare(b.trip.departure))
      .map((row) => {
        const departure = normalizeTime(row.trip.departure)
        const arrival = normalizeTime(row.trip.arrival)
        const boundFor = BOUND_FOR[row.terminus]!
        return `  ('${esc(`${stationId}-${row.trip.noka}`)}', '${esc(stationId)}', '${esc(row.trip.noka)}',`
          + ` '${departure}', '${arrival}', '${esc(boundFor)}', 'A', ${DAY_MASK_ALL}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
      })

    blocks.push(
      `-- ${stationId}: ${stationRows.length} departures\n`
      // Same board every day; write the mask explicitly.
      + `DELETE FROM schedules WHERE stationId = '${esc(stationId)}' AND lineCode = 'A';\n`
      + 'INSERT INTO schedules (id, stationId, tripNumber, estimatedDeparture, estimatedArrival, boundFor, lineCode, dayMask, createdAt, updatedAt) VALUES\n'
      + values.join(',\n') + ';\n'
      + `UPDATE stations SET timetableSynced = 1 WHERE id = '${esc(stationId)}';\n`
    )
  }

  const header
    = '-- Soekarno-Hatta line (A) timetable — GENERATED, do not edit by hand.\n'
      + '-- Source: airport-train.kci.id server action (the commuter API no longer\n'
      + '-- carries this service). Regenerate with:\n'
      + '--   pnpm --filter api generate:basoetta-timetable\n'
      + `-- Captured from trip date ${tripdate}; stored as a plain daily board.\n`
      + '--\n'
      + '-- Apply:\n'
      + '--   wrangler d1 execute commute --local  --file=src/db/scripts/kci_basoetta_timetable.sql\n'
      + '--   wrangler d1 execute commute --remote --file=src/db/scripts/kci_basoetta_timetable.sql\n\n'

  return header + blocks.join('\n')
}

export function resolveTripDate(argv: string[], today = new Date()): string | { error: string } {
  const flag = argv.find(arg => arg.startsWith('--date='))
  if (!flag) {
    // Two days out, since same-day seats sell out of the listing.
    const target = new Date(today)
    target.setDate(target.getDate() + 2)
    return target.toISOString().slice(0, 10)
  }

  const value = flag.slice('--date='.length)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { error: `--date must be YYYY-MM-DD, got "${value}"` }
  }
  if (Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())) {
    return { error: `--date "${value}" is not a real date` }
  }
  if (value < today.toISOString().slice(0, 10)) {
    return { error: `--date "${value}" is in the past; the booking app only sells forward` }
  }
  return value
}

async function fetchTrips(origin: string, destination: string, tripdate: string): Promise<Trip[]> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Accept': 'text/x-component',
      'Content-Type': 'text/plain;charset=UTF-8',
      'Origin': 'https://airport-train.kci.id',
      'Referer': ENDPOINT,
      'User-Agent': 'Mozilla/5.0',
      'next-action': NEXT_ACTION
    },
    body: buildRequestBody(origin, destination, tripdate)
  })

  if (!response.ok) throw new Error(`${origin}->${destination}: HTTP ${response.status}`)
  return parseFlightStream(await response.text())
}

const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

async function main(): Promise<void> {
  const tripdate = resolveTripDate(process.argv.slice(2))
  if (typeof tripdate !== 'string') {
    console.error(tripdate.error)
    process.exit(1)
  }

  const queries = [
    ...NORTHBOUND_ORIGINS.map(origin => ({ origin, destination: 'BST' })),
    ...SOUTHBOUND_ORIGINS.map(origin => ({ origin, destination: 'MRI' }))
  ]

  const rows: ScheduleRow[] = []
  const errors: string[] = []
  const fareMatrix: string[] = []
  const countsByDirection = new Map<string, Set<number>>()

  console.log(`Trip date ${tripdate}; ${queries.length} queries.\n`)

  for (const [index, { origin, destination }] of queries.entries()) {
    if (index > 0) await sleep(REQUEST_DELAY_MS)

    let trips: Trip[]
    try {
      trips = await fetchTrips(origin, destination, tripdate)
    } catch (error) {
      errors.push(`${origin}->${destination}: ${(error as Error).message}`)
      continue
    }

    if (trips.length === 0) {
      errors.push(`${origin}->${destination}: no trips returned`)
      continue
    }

    for (const trip of trips) {
      if (!normalizeTime(trip.departure) || !normalizeTime(trip.arrival)) {
        errors.push(`${origin}->${destination} ${trip.noka}: unparseable time (dep "${trip.departure}", arr "${trip.arrival}")`)
      }
    }

    const sorted = trips.slice().sort((a, b) => a.departure.localeCompare(b.departure))
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i]!.departure <= sorted[i - 1]!.departure) {
        console.warn(`  ${origin}->${destination}: ${sorted[i]!.noka} at ${sorted[i]!.departure} does not follow ${sorted[i - 1]!.departure}`)
      }
    }

    const counts = countsByDirection.get(destination) ?? new Set<number>()
    counts.add(trips.length)
    countsByDirection.set(destination, counts)

    const fares = [...new Set(trips.map(trip => trip.fare).filter(fare => fare !== null))]
    fareMatrix.push(`  ${origin}->${destination}  ${String(trips.length).padStart(2)} trips  fare ${fares.join('/') || 'n/a'}`)
    console.log(`  ${origin}->${destination}: ${trips.length} trips`)

    for (const trip of trips) rows.push({ station: origin, terminus: destination, trip })
  }

  for (const [destination, counts] of countsByDirection) {
    if (counts.size > 1) {
      errors.push(`->${destination} queries disagree on trip count (${[...counts].sort((a, b) => a - b).join(' vs ')})`)
    }
  }

  if (errors.length > 0) {
    console.error(`\n${errors.length} error(s):`)
    for (const error of errors) console.error(`  ${error}`)
    console.error(
      '\nNothing written. If every query came back empty, the next-action build hash'
      + '\nis almost certainly stale — re-grab it from DevTools > Network >'
      + '\ntrain-schedule > Request Headers > next-action and update NEXT_ACTION.'
    )
    process.exit(1)
  }

  fs.writeFileSync(OUTPUT_SQL_PATH, buildTimetableSQL(rows, tripdate))

  const stations = new Set(rows.map(row => row.station))
  console.log(`\nWrote ${rows.length} rows across ${stations.size} stations to "${OUTPUT_SQL_PATH}".`)
  console.log('\nFare matrix (logged only — schedules has no fare column):')
  for (const line of fareMatrix) console.log(line)
}

if (require.main === module) {
  main().catch((error) => {
    console.error('An error occurred during timetable generation:', error)
    process.exit(1)
  })
}
