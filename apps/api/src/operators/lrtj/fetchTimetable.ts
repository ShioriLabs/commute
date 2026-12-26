import * as fs from 'node:fs'
import * as path from 'node:path'
import { expectedHeader, KA_PARITY } from 'operators/lrtj/generateTimetableSQL'

// Fetch the LRT Jakarta timetable into ./timetables/S_<DEST>.csv. The API gives no train numbers,
// so use synthetic ones from 2000, clear of the poster's 1xxx. See ./timetables/README.md.

const ENDPOINT = 'https://www.lrtjakarta.co.id/api/schedules/get'
const OUTPUT_DIR = path.join(__dirname, 'timetables')
const SYNTHETIC_KA_BASE = 2000

/** The API's ids to our codes. */
export const STATION_IDS: Record<string, string> = {
  'O6PpoaxXR8': 'PGD',
  '63zpjAqWLe': 'BVU',
  'Kre96Z9B5D': 'BVS',
  'oJQxvy93rY': 'PUM',
  'KAVp3P97ry': 'EQS',
  'RnAx41q5G1': 'VEL',
  'LPDxKkxBor': 'RWM',
  'lZQpDA9kyK': 'PKA',
  'zXl98Mx2Mk': 'KYM',
  'Jj59kaqwnO': 'MAT',
  'DBN9nAp5nJ': 'MGI'
}
const ID_OF = Object.fromEntries(Object.entries(STATION_IDS).map(([id, code]) => [code, id]))

/** Stations trains don't call at yet, written as `Ls`. */
export const NOT_CALLING = new Set(['KYM', 'MAT'])

interface ApiStop { id: string, start_at: string | null, arrival_at: string | null }
export interface ApiTrip { time_at: string, stop_detail: ApiStop[] }

const unpad = (time: string): string => time.replace(/^0/, '')

/** One CSV row per trip: departures, then the terminus arrival. `-` where it doesn't go. */
export function tripsToCsv(dest: string, trips: ApiTrip[]): string {
  const header = expectedHeader(dest)
  const stations = header.slice(2)
  const lines = [header.join(',')]
  for (const [n, trip] of trips.entries()) {
    const cells = new Map<string, string>()
    for (const stop of trip.stop_detail) {
      const code = STATION_IDS[stop.id]
      if (!code) throw new Error(`unknown station id ${stop.id} in trip ${trip.time_at}`)
      const time = stop.start_at ?? stop.arrival_at
      if (!time) throw new Error(`${code} has no time in trip ${trip.time_at}`)
      cells.set(code, unpad(time))
    }
    const ka = SYNTHETIC_KA_BASE + 2 * n + KA_PARITY[dest]!
    lines.push([ka, n + 1, ...stations.map(s => (NOT_CALLING.has(s) ? 'Ls' : cells.get(s) ?? '-'))].join(','))
  }
  return lines.join('\n') + '\n'
}

async function query(from: string, to: string): Promise<ApiTrip[]> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ src_station_id: ID_OF[from], dst_station_id: ID_OF[to] })
  })
  if (!response.ok) throw new Error(`${from}->${to}: HTTP ${response.status}`)
  const body = await response.json() as { data?: ApiTrip[] }
  if (!body.data?.length) throw new Error(`${from}->${to}: no trips`)
  return body.data
}

async function main(): Promise<void> {
  // The end-to-end query returns every train.
  const workings: [dest: string, from: string, to: string][] = [['MGI', 'PGD', 'MGI'], ['PGD', 'MGI', 'PGD']]
  for (const [dest, from, to] of workings) {
    const trips = await query(from, to)
    fs.writeFileSync(path.join(OUTPUT_DIR, `S_${dest}.csv`), tripsToCsv(dest, trips))
    console.log(`S_${dest}.csv: ${trips.length} trips (${trips[0]!.time_at}-${trips.at(-1)!.time_at})`)
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
