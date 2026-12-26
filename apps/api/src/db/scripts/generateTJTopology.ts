import * as fs from 'node:fs'
import { TJ_STOP_FOLD } from './tjStopFold'

// Generate TJ_TOPOLOGY for the BRT corridors from GTFS. Run `pnpm --filter api
// generate:tj-topology`, then generate:edges.

const FEED_DIR = `${__dirname}/file_gtfs`
const OUT_PATH = `${__dirname}/../data/topology.tj.ts`

const OPERATOR = 'TJ'

/** Corridors on the official BRT poster. L7 is missing from the feed; 10D is retired. */
const BRT_CODES = [
  '1', '2', '2A', '3', '3F', '3H', '4', '4D', '5', '5C', '6', '6A', '6B', '6V',
  '7', '7F', '8', '9', '9A', '9C', '9N', '10', '10H', '11', '12', '13',
  '13B', '13E', 'L13E', '14'
]

/** minimal CSV parser (matches generateTJSQL.ts) */
function parseCSV(text: string): Record<string, string>[] {
  const rows: string[][] = []
  let field = ''
  let record: string[] = []
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else field += ch
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      record.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      record.push(field)
      field = ''
      if (record.length > 1 || record[0] !== '') rows.push(record)
      record = []
    } else field += ch
  }
  if (field !== '' || record.length > 0) {
    record.push(field)
    rows.push(record)
  }
  const header = rows.shift()
  if (!header) return []
  return rows.map((r) => {
    const obj: Record<string, string> = {}
    header.forEach((h, i) => {
      obj[h] = r[i] ?? ''
    })
    return obj
  })
}

const load = (file: string): Record<string, string>[] =>
  parseCSV(fs.readFileSync(`${FEED_DIR}/${file}`, 'utf-8'))

/** load BRT routes in BRT_CODES */
const routes = load('routes.txt')
const trips = load('trips.txt')
const stops = load('stops.txt')

const codeSet = new Set(BRT_CODES)
const scopeRoutes = routes.filter(r => r.route_desc === 'BRT' && codeSet.has(r.route_short_name!))
const routeShortById = new Map(scopeRoutes.map(r => [r.route_id, r.route_short_name]))
const scopeRouteIds = new Set(scopeRoutes.map(r => r.route_id))
const scopeTrips = trips.filter(t => scopeRouteIds.has(t.route_id))
const tripRoute = new Map(scopeTrips.map(t => [t.trip_id, t.route_id]))
const scopeTripIds = new Set(scopeTrips.map(t => t.trip_id))

const stopById = new Map(stops.map(s => [s.stop_id, s]))
const collapse = (id: string): string => {
  const s = stopById.get(id)
  const parent = (s && s.parent_station) ? s.parent_station : id
  return TJ_STOP_FOLD[parent] ?? parent
}

/** per-trip collapsed halte sequences */
interface Row { seq: number, stop: string, dist: number | null }
const patterns = new Map<string, Row[]>()
{
  const stopTimes = load('stop_times.txt')
  for (const row of stopTimes) {
    if (!scopeTripIds.has(row.trip_id)) continue
    const stop = collapse(row.stop_id!)
    if (!stop.startsWith('H')) continue // BRT haltes only
    const list = patterns.get(row.trip_id!) ?? []
    list.push({
      seq: Number(row.stop_sequence),
      stop,
      dist: row.shape_dist_traveled === '' ? null : Number(row.shape_dist_traveled)
    })
    patterns.set(row.trip_id!, list)
  }
  for (const list of patterns.values()) list.sort((a, b) => a.seq - b.seq)
}

/** Split every trip into runs without repeats; short-turns mean no single trip covers a corridor. */
const halvesByCode = new Map<string, Row[][]>()
for (const [tripId, list] of patterns) {
  const routeId = tripRoute.get(tripId)
  if (!routeId) continue
  const code = routeShortById.get(routeId)!
  const bucket = halvesByCode.get(code) ?? []
  for (const half of splitHalves(list)) if (half.length > 1) bucket.push(half)
  halvesByCode.set(code, bucket)
}

/** Cut a round trip into one-way runs; a repeat marks the turnaround. */
function splitHalves(list: Row[]): Row[][] {
  const out: Row[][] = []
  let seen = new Set<string>()
  let cur: Row[] = []
  for (const r of list) {
    if (seen.has(r.stop)) {
      out.push(cur)
      cur = []
      seen = new Set<string>()
    }
    seen.add(r.stop)
    cur.push(r)
  }
  if (cur.length) out.push(cur)
  return out
}

/** Count adjacent stop pairs shared in the same order. High means the same direction. */
function adjacencyOverlap(half: Row[], ref: Row[]): number {
  const refPairs = new Set<string>()
  for (let i = 1; i < ref.length; i++) refPairs.add(`${ref[i - 1]!.stop}>${ref[i]!.stop}`)
  let n = 0
  for (let i = 1; i < half.length; i++) if (refPairs.has(`${half[i - 1]!.stop}>${half[i]!.stop}`)) n++
  return n
}

/** The longest half running opposite to `ref`, or empty. */
function longestOpposite(halves: Row[][], ref: Row[]): Row[] {
  let best: Row[] = []
  for (const h of halves) {
    const forward = adjacencyOverlap(h, ref)
    const reverse = adjacencyOverlap([...h].reverse(), ref)
    if (reverse > forward && h.length > best.length) best = h
  }
  return best
}

/** Whether the reverse direction serves other stops than the mirror of `path`. */
function isAsymmetric(path: Row[], reverse: Row[]): boolean {
  if (reverse.length === 0) return false
  const mirror = path.map(r => r.stop).reverse()
  const back = reverse.map(r => r.stop)
  if (mirror.length !== back.length) return true
  return mirror.some((stop, i) => stop !== back[i])
}

/** Render stops as literals, with cumM starting at 0. */
function renderStops(rows: Row[]): string {
  const base = rows[0]?.dist ?? 0
  return rows.map((r) => {
    const cum = r.dist != null ? Math.round(Math.abs(r.dist - base)) : null
    const cumField = cum != null ? `, cumM: ${cum}` : ''
    return `      { station: '${r.stop}', pos: ''${cumField} }`
  }).join(',\n')
}

/** Corridors the shapes can't reconstruct, emitted as written. Keep the note current. */
interface OverrideStop { station: string, cumM: number }
interface Override { note: string, path: OverrideStop[], pathReverse?: OverrideStop[] }
const HAND_OVERRIDES: Record<string, Override> = {
  // Day trains end at Puri Beta 1, night ones pass Puri Beta 2, which is westbound-only. The west
  // loop's cumM is haversine.
  '13': {
    note: 'day/night west-loop; Puri Beta 2 westbound-only; both termini kept',
    path: [
      { station: 'H00031P', cumM: 0 }, { station: 'H00189P', cumM: 3013 }, { station: 'H00001P', cumM: 5585 },
      { station: 'H00091P', cumM: 6402 }, { station: 'H00234P', cumM: 7124 }, { station: 'H00040P', cumM: 7682 },
      { station: 'H00214P', cumM: 8325 }, { station: 'H00101P', cumM: 9096 }, { station: 'H00257P', cumM: 9990 },
      { station: 'H00130P', cumM: 10667 }, { station: 'H00041P', cumM: 11631 }, { station: 'H00249P', cumM: 12673 },
      { station: 'H00192P', cumM: 13608 }, { station: 'H00246P', cumM: 15451 }
    ],
    pathReverse: [
      { station: 'H00246P', cumM: 0 }, { station: 'H00192P', cumM: 1676 }, { station: 'H00249P', cumM: 2619 },
      { station: 'H00041P', cumM: 3664 }, { station: 'H00130P', cumM: 4619 }, { station: 'H00257P', cumM: 5292 },
      { station: 'H00101P', cumM: 6192 }, { station: 'H00214P', cumM: 6965 }, { station: 'H00040P', cumM: 7607 },
      { station: 'H00234P', cumM: 8158 }, { station: 'H00091P', cumM: 8865 }, { station: 'H00001P', cumM: 9692 },
      { station: 'H00190P', cumM: 12578 }, { station: 'H00031P', cumM: 14372 }, { station: 'H00189P', cumM: 17385 }
    ]
  },
  // Ends at Pancoran Arah Timur; returns via Pancoran Arah Barat and Tegal Mampang.
  '13B': {
    note: 'terminus Pancoran Arah Timur; return via Pancoran Arah Barat + Tegal Mampang',
    path: [
      { station: 'H00190P', cumM: 0 }, { station: 'H00189P', cumM: 433 }, { station: 'H00001P', cumM: 3007 },
      { station: 'H00091P', cumM: 3825 }, { station: 'H00234P', cumM: 4547 }, { station: 'H00040P', cumM: 5107 },
      { station: 'H00214P', cumM: 5753 }, { station: 'H00101P', cumM: 6528 }, { station: 'H00257P', cumM: 7433 },
      { station: 'H00130P', cumM: 8101 }, { station: 'H00041P', cumM: 9062 }, { station: 'H00249P', cumM: 10109 },
      { station: 'H00192P', cumM: 11047 }, { station: 'H00198S', cumM: 13513 }
    ],
    pathReverse: [
      { station: 'H00198S', cumM: 0 }, { station: 'H00203S', cumM: 1288 }, { station: 'H00246P', cumM: 2029 },
      { station: 'H00192P', cumM: 3718 }, { station: 'H00249P', cumM: 4659 }, { station: 'H00041P', cumM: 5704 },
      { station: 'H00130P', cumM: 6664 }, { station: 'H00257P', cumM: 7337 }, { station: 'H00101P', cumM: 8243 },
      { station: 'H00214P', cumM: 9016 }, { station: 'H00040P', cumM: 9655 }, { station: 'H00234P', cumM: 10183 },
      { station: 'H00091P', cumM: 10891 }, { station: 'H00001P', cumM: 11680 }, { station: 'H00190P', cumM: 14566 }
    ]
  }
}

/** Render override stops as literals. */
function renderOverrideStops(stops: OverrideStop[]): string {
  return stops.map(s => `      { station: '${s.station}', pos: '', cumM: ${s.cumM} }`).join(',\n')
}

/** emit topology.tj.ts */
const entries: string[] = []
const summary: { code: string, stops: number, asymmetric: boolean, override?: boolean }[] = []
const missing: string[] = []

for (const code of BRT_CODES) {
  const override = HAND_OVERRIDES[code]
  if (override) {
    // Emit the hand-written shape as is.
    let body = `    // HAND-OVERRIDE: ${override.note}\n    path: [\n${renderOverrideStops(override.path)}\n    ]`
    if (override.pathReverse) body += `,\n    pathReverse: [\n${renderOverrideStops(override.pathReverse)}\n    ]`
    entries.push(`  {\n    operator: '${OPERATOR}',\n    lineCode: '${code.replace(/'/g, '\\\'')}',\n${body}\n  }`)
    summary.push({ code, stops: override.path.length, asymmetric: !!override.pathReverse, override: true })
    continue
  }

  const halves = halvesByCode.get(code)
  if (!halves || halves.length === 0) {
    missing.push(code)
    continue
  }
  /** Take the longest half, then the longest one opposite to it. */
  const path = halves.reduce((a, b) => (b.length > a.length ? b : a), halves[0]!)
  const reverse = longestOpposite(halves, path)
  const asymmetric = isAsymmetric(path, reverse)

  let body = `    path: [\n${renderStops(path)}\n    ]`
  if (asymmetric) {
    // Keep the reverse as is, so edges are emitted per direction.
    body += `,\n    pathReverse: [\n${renderStops(reverse)}\n    ]`
  }
  entries.push(
    `  {\n    operator: '${OPERATOR}',\n    lineCode: '${code.replace(/'/g, '\\\'')}',\n${body}\n  }`
  )
  summary.push({ code, stops: path.length, asymmetric })
}

const fileTS
  = `import type { LineTopology } from './topology'\n\n`
    + `/**\n`
    + ` * BRT corridors from the GTFS feed. GENERATED, re-run \`pnpm --filter api generate:tj-topology\`. Fix\n`
    + ` * HAND-OVERRIDE corridors in generateTJTopology.ts, not here.\n`
    + ` */\n`
    + `export const TJ_TOPOLOGY: LineTopology[] = [\n`
    + entries.join(',\n') + '\n]\n'

fs.writeFileSync(OUT_PATH, fileTS)

// summary
console.log('TransJakarta BRT topology — generated topology.tj.ts:')
console.log(`  lines emitted: ${summary.length}`)
for (const s of summary) console.log(`    ${s.code.padEnd(5)} ${s.stops} stops${s.asymmetric ? '  (asymmetric — pathReverse emitted)' : ''}${s.override ? '  [HAND-OVERRIDE]' : ''}`)
const asymCodes = summary.filter(s => s.asymmetric).map(s => s.code)
console.log(`  asymmetric corridors (pathReverse): ${asymCodes.length ? asymCodes.join(', ') : 'none'}`)
const overrideCodes = summary.filter(s => s.override).map(s => s.code)
console.log(`  hand-overrides: ${overrideCodes.length ? overrideCodes.join(', ') : 'none'}`)
if (missing.length) console.log(`  MISSING from feed (not emitted): ${missing.join(', ')}`)
