import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import { windowFromDepartures, type ServiceWindow } from '@commute/tsundere'
import { TOPOLOGY } from '../data/topology'
import { DAY_NAMES, dayBits, type DayName } from './generateHeadways'

// Generate when each line runs: TJ from GTFS `frequencies.txt`, rail from the largest gap in
// `schedules`. Run `pnpm --filter api generate:service-hours`.

const FEED_DIR = `${__dirname}/file_gtfs`
const OUT_PATH = `${__dirname}/../data/service-hours.ts`

/** Keep in step with generateHeadways.ts. */
const SCOPE_DESC = new Set(['BRT', 'Angkutan Umum Integrasi'])
const STALE_SERVICES = new Set(['HJ', 'X'])

const DAY_S = 86400

/** minimal CSV parser (matches generateHeadways.ts) */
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

/** GTFS times can pass 24:00:00, so reduce them mod a day. */
const toSeconds = (hhmmss: string): number => {
  const [h, m, s] = hhmmss.split(':').map(Number)
  return (((h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0)) % DAY_S + DAY_S) % DAY_S
}

/** Lines the router can use. */
const routableLines = () => new Set(TOPOLOGY.map(t => t.lineCode))

/** TJ span per (line, day): earliest start to latest end of any variant. */
function tjWindows(): Map<string, Partial<Record<DayName, ServiceWindow>>> {
  const trips = new Map(load('trips.txt').map(t => [t.trip_id!, t]))
  const scopedRoutes = new Set(
    load('routes.txt').filter(r => SCOPE_DESC.has(r.route_desc!)).map(r => r.route_id!)
  )
  const calendar = new Map(load('calendar.txt').map(c => [c.service_id!, c]))

  const spans = new Map<string, { start: number, end: number }>()
  for (const row of load('frequencies.txt')) {
    const trip = trips.get(row.trip_id!)
    if (!trip || !scopedRoutes.has(trip.route_id!) || STALE_SERVICES.has(trip.service_id!)) continue
    if (!row.start_time || !row.end_time) continue

    const start = toSeconds(row.start_time)
    const end = toSeconds(row.end_time)
    for (const day of dayBits(calendar.get(trip.service_id!))) {
      const key = `${day}:${trip.route_id!}`
      const seen = spans.get(key)
      spans.set(key, {
        start: seen ? Math.min(seen.start, start) : start,
        end: seen ? Math.max(seen.end, end) : end
      })
    }
  }

  const byLine = new Map<string, Partial<Record<DayName, ServiceWindow>>>()
  for (const [key, span] of spans) {
    const [day, line] = [key.slice(0, key.indexOf(':')) as DayName, key.slice(key.indexOf(':') + 1)]
    const entry = byLine.get(line) ?? {}
    entry[day] = [span.start, span.end]
    byLine.set(line, entry)
  }
  return byLine
}

/** Rail span, from weekday boards only and emitted for every day. */
function railWindows(): Map<string, Partial<Record<DayName, ServiceWindow>>> {
  const sql = `SELECT lineCode, estimatedDeparture FROM schedules
               WHERE lineCode IS NOT NULL AND lineCode != 'NUL'
                 AND (dayMask & 4) != 0`
  const raw = execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'commute', '--local', '--command', sql, '--json'],
    { cwd: `${__dirname}/../../..`, encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 }
  )
  const rows = JSON.parse(raw.slice(raw.indexOf('[')))[0].results as {
    lineCode: string
    estimatedDeparture: string
  }[]

  const byLine = new Map<string, number[]>()
  for (const row of rows) {
    const [h, m, s] = row.estimatedDeparture.split(':').map(Number)
    const seconds = (h ?? 0) * 3600 + (m ?? 0) * 60 + (s ?? 0)
    byLine.set(row.lineCode, [...(byLine.get(row.lineCode) ?? []), seconds])
  }

  const windows = new Map<string, Partial<Record<DayName, ServiceWindow>>>()
  for (const [line, departures] of byLine) {
    const window = windowFromDepartures(departures)
    // No overnight break found, so leave the line always open.
    if (!window) continue
    windows.set(line, Object.fromEntries(DAY_NAMES.map(day => [day, window])))
  }
  return windows
}

const routable = routableLines()
const tj = tjWindows()
const rail = railWindows()

/** Keep routable lines only. */
const merged = new Map([...tj, ...rail].filter(([line]) => routable.has(line)))

const format = ([startS, endS]: ServiceWindow) => `[${startS}, ${endS}]`
const hhmm = (x: number) =>
  `${String(Math.floor(x / 3600) % 24).padStart(2, '0')}:${String(Math.floor(x / 60) % 60).padStart(2, '0')}`

/** Collapse to ALL when every day agrees. */
const entries = [...merged].sort(([a], [b]) => a.localeCompare(b)).map(([line, byDay]) => {
  const present = DAY_NAMES.filter(day => byDay[day] !== undefined)
  const allSame = present.length === DAY_NAMES.length
    && present.every(day => format(byDay[day]!) === format(byDay[present[0]!]!))
  const window = byDay[present[0]!]!

  // Put the comment above the entry; trailing it would swallow the comma.
  if (allSame) {
    return `  // ${hhmm(window[0])}-${hhmm(window[1])}\n  '${line}': { ALL: ${format(window)} }`
  }
  const parts = present.map(day => `${day}: ${format(byDay[day]!)}`)
  const readable = present.map(day => `${day} ${hhmm(byDay[day]![0])}-${hhmm(byDay[day]![1])}`)
  return `  // ${readable.join(', ')}\n  '${line}': { ${parts.join(', ')} }`
})

const fileTS = '/**\n'
  + ' * When each line runs, as `[startS, endS]` since local midnight. GENERATED, re-run `pnpm --filter\n'
  + ' * api generate:service-hours`. Windows can cross midnight, so compare with `inWindow`. A missing\n'
  + ' * line is always in service.\n'
  + ' */\n\n'
  + 'import type { ServiceWindow } from \'@commute/tsundere\'\n\n'
  + '/** Day buckets, plus ALL for every day. */\n'
  + 'export type ServiceDay = \'WD\' | \'SAT\' | \'SUN\' | \'ALL\'\n\n'
  + 'export const SERVICE_HOURS: Record<string, Partial<Record<ServiceDay, ServiceWindow>>> = {\n'
  + entries.join(',\n')
  + '\n}\n'

fs.writeFileSync(OUT_PATH, fileTS)

const tjRoutable = [...tj.keys()].filter(l => routable.has(l))
const railRoutable = [...rail.keys()].filter(l => routable.has(l))
const allDay = [...merged].filter(([, d]) => {
  const w = d.WD
  return w && w[0] === 0 && w[1] >= DAY_S - 1
})
console.log(`Wrote ${entries.length} service windows to ${OUT_PATH}`)
console.log(`  TJ   — ${tjRoutable.length} routable lines (of ${tj.size} in feed)`)
console.log(`  Rail — ${railRoutable.length} lines`)
console.log(`  Round-the-clock (AMARI): ${allDay.length} — ${allDay.map(([l]) => l).join(', ')}`)
const missing = [...routable].filter(l => !merged.has(l)).sort()
if (missing.length > 0) console.log(`  No window (treated as always open): ${missing.join(', ')}`)
