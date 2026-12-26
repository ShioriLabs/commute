import * as fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import { haversineMeters } from '../../utils/geo'

// Turn EXTERNAL rail-to-TransJakarta transfers into INTERNAL ones, matching by name, then by
// distance. Run `pnpm --filter api generate:tj-transfers`, then apply the SQL.

const OUTPUT_SQL_PATH = `${__dirname}/tj_internalize_transfers.sql`
const DB_NAME = 'commute'
const TJ_OPERATOR_NAME = 'TransJakarta'
/** Farther than this isn't the same complex. */
const MAX_MATCH_M = 400

const LOCAL = !process.argv.includes('--remote')

/** Hand-measured walks in metres. These win over stored and computed distances. */
const MEASURED_DISTANCE_M: Record<string, number> = {
  'T-KCI-SUD-XTJ1': 310, // Sudirman -> Dukuh Atas
  'T-KCI-SUD-XTJ2': 310, // Sudirman -> Galunggung
  'T-KCI-SUD-XTJ3': 70, // Sudirman -> Transport Hub Dukuh Atas
  'T-LRTJBDB-CWG-XTJ1': 170, // Cawang (LRT) -> Cawang (TJ)
  'T-LRTJBDB-KUA-XTJ1': 80, // Kuningan (LRT) -> Kuningan (TJ)
  'T-LRTJBDB-RAS-XTJ1': 80, // Rasuna Said (LRT) -> Rasuna Said (TJ)
  'T-MRTJ-BLM-XTJ1': 240 // Blok M (MRT) -> Blok M (TJ)
}

/**
 * Walks for transfers that are already internal, by station pair, in metres. A stored 0 means
 * unmeasured, which the planner treats as free. Measured 2026-08-03 unless noted.
 */
const INTERCHANGE_WALK_M: [string, string, number, string][] = [
  // Senen. A shortcut through Senen Jaya mall is unconfirmed.
  ['KCI-PSE', 'TJ-H00212P', 550, 'Pasar Senen -> Senen TOYOTA Rangga'],
  ['KCI-PSE', 'TJ-H00213P', 650, 'Pasar Senen -> Jaga Jakarta (550 + 60 + 40)'],
  ['TJ-H00212P', 'TJ-H00213P', 60, 'Toyota Rangga -> Jaga Jakarta (no tap)'],
  // Senen, the rest: haversine x1.3
  ['KCI-PSE', 'TJ-H00005P', 630, 'Pasar Senen -> Senen Raya (estimated)'],
  ['TJ-H00005P', 'TJ-H00213P', 385, 'Senen Raya -> Jaga Jakarta (estimated)'],
  ['TJ-H00005P', 'TJ-H00212P', 430, 'Senen Raya -> Toyota Rangga (estimated)'],
  // Jatinegara
  ['KCI-JNG', 'TJ-H00225P', 110, 'Jatinegara -> Stasiun Jatinegara'],
  ['TJ-H00225P', 'TJ-H00148P', 300, 'Stasiun Jatinegara -> Bali Mester'],
  ['KCI-JNG', 'TJ-H00148P', 460, 'Jatinegara -> Bali Mester (110 + 300 + 50)'],
  // Kebayoran
  ['KCI-KBY', 'TJ-H00257P', 490, 'Kebayoran -> Velbak'],
  ['KCI-KBY', 'TJ-H00149P', 250, 'Kebayoran -> Kebayoran (TJ)'],
  ['TJ-H00149P', 'TJ-H00257P', 320, 'Kebayoran (TJ) -> Velbak'],
  // ASEAN / CSW. Short on the map, but four storeys of climb.
  ['MRTJ-SSM', 'TJ-H00041P', 200, 'Stasiun ASEAN -> CSW 1'],
  ['MRTJ-SSM', 'TJ-H00265P', 130, 'Stasiun ASEAN -> ASEAN'],
  ['MRTJ-SSM', 'TJ-H00266P', 150, 'Stasiun ASEAN -> Kejaksaan Agung'],
  ['TJ-H00266P', 'TJ-H00265P', 110, 'Kejaksaan Agung -> ASEAN'],
  ['TJ-H00266P', 'TJ-H00041P', 200, 'Kejaksaan Agung -> CSW 1'],
  ['TJ-H00265P', 'TJ-H00041P', 200, 'ASEAN -> CSW 1'],
  // Singles
  ['LRTJBDB-KAM', 'TJ-H00096P', 310, 'Kampung Rambutan; Maps 310m, FDTJ totem 200m'],
  ['MRTJ-BHI', 'TJ-H00022P', 180, 'Bundaran HI'],
  ['LRTJBDB-TMI', 'TJ-H00060P', 330, 'TMII -> Makasar, per FDTJ totem'],
  ['KCI-JUA', 'TJ-H00092P', 150, 'Juanda']
]

interface Row { [k: string]: string | number | null }

function d1(sql: string): Row[] {
  const args = ['wrangler', 'd1', 'execute', DB_NAME, LOCAL ? '--local' : '--remote', '--json', '--command', sql]
  const out = execFileSync('npx', args, { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })
  // Skip wrangler's preamble before the JSON.
  const json = JSON.parse(out.slice(out.indexOf('[')))
  return json[0]?.results ?? []
}

interface Coord { lat: number, lng: number }
const esc = (s: string): string => s.replace(/'/g, '\'\'')

/** load TJ stations */
const tjStations = d1(`SELECT id, name, latitude, longitude FROM stations WHERE operator = 'TJ';`)
const tjByName = new Map<string, string[]>()
const tjCoord = new Map<string, Coord>()
for (const s of tjStations) {
  const id = String(s.id)
  const name = String(s.name)
  if (!tjByName.has(name)) tjByName.set(name, [])
  tjByName.get(name)!.push(id)
  if (s.latitude != null && s.longitude != null) {
    tjCoord.set(id, { lat: Number(s.latitude), lng: Number(s.longitude) })
  }
}

/** load rail coordinates, for matching by distance */
const railStations = d1(`SELECT id, latitude, longitude FROM stations WHERE operator <> 'TJ';`)
const railCoord = new Map<string, Coord>()
for (const s of railStations) {
  if (s.latitude != null && s.longitude != null) {
    railCoord.set(String(s.id), { lat: Number(s.latitude), lng: Number(s.longitude) })
  }
}

/** Include rows converted earlier (`XTJ` ids), so re-running updates them. */
const externals = d1(
  `SELECT id, fromStationId, toStationId, toStationData, dataType FROM transfers`
  + ` WHERE (dataType = 'EXTERNAL' AND toStationData LIKE '%${TJ_OPERATOR_NAME}%')`
  + ` OR (dataType = 'INTERNAL' AND id LIKE '%XTJ%');`
)

function nearestTJ(origin: Coord): { id: string, m: number } | null {
  let best: { id: string, m: number } | null = null
  for (const [id, c] of tjCoord) {
    const m = haversineMeters(origin.lat, origin.lng, c.lat, c.lng)
    if (!best || m < best.m) best = { id, m: Math.round(m) }
  }
  return best
}

const statements: string[] = []
const resolvedLog: string[] = []
const skippedLog: string[] = []

const tjNameById = new Map(tjStations.map(s => [String(s.id), String(s.name)]))

for (const row of externals) {
  const transferId = String(row.id)
  const fromId = String(row.fromStationId)

  // The TJ name to match: from the EXTERNAL JSON, or the current target.
  let matchName: string
  if (row.dataType === 'EXTERNAL') {
    const data = JSON.parse(String(row.toStationData)) as { name: string, operatorName: string }
    if (data.operatorName !== TJ_OPERATOR_NAME) continue // e.g. KCIC
    matchName = data.name
  } else {
    matchName = tjNameById.get(String(row.toStationId)) ?? ''
  }

  // 1) exact, unambiguous name
  const exact = tjByName.get(matchName)
  let targetId: string | null = null
  let how = ''
  let dist: number | null = null

  if (exact && exact.length === 1) {
    targetId = exact[0]!
    // Use the measured walk, or leave the stored distance alone.
    const measured = MEASURED_DISTANCE_M[transferId]
    dist = measured ?? null
    how = measured != null ? `name (measured ${measured}m)` : 'name (kept stored dist)'
  } else {
    // 2) nearest to the rail origin
    const origin = railCoord.get(fromId)
    if (origin) {
      const near = nearestTJ(origin)
      if (near && near.m <= MAX_MATCH_M) {
        targetId = near.id
        how = `proximity(${near.m}m)`
        dist = near.m
      }
    }
  }

  if (!targetId) {
    skippedLog.push(`  ${transferId}  ${fromId} -> "${matchName}" (no match within ${MAX_MATCH_M}m)`)
    continue
  }

  const distSql = dist == null ? 'distance' : String(dist)
  statements.push(
    `UPDATE transfers SET dataType = 'INTERNAL', toStationId = '${esc(targetId)}', toStationData = NULL, distance = ${distSql}, updatedAt = CURRENT_TIMESTAMP WHERE id = '${esc(transferId)}';`
  )
  const tjName = String(tjStations.find(s => String(s.id) === targetId)?.name ?? '')
  resolvedLog.push(`  ${transferId}  ${fromId} -> ${targetId} (${tjName}) via ${how}`)
}

/** Update both directions, only where the row exists. A missing row means the topology changed. */
let walkUpdates = 0
for (const [a, b, metres, note] of INTERCHANGE_WALK_M) {
  for (const [from, to] of [[a, b], [b, a]]) {
    statements.push(
      `UPDATE transfers SET distance = ${metres}, updatedAt = CURRENT_TIMESTAMP `
      + `WHERE dataType = 'INTERNAL' AND fromStationId = '${esc(from!)}' AND toStationId = '${esc(to!)}';`
    )
    walkUpdates++
  }
  void note
}

fs.writeFileSync(OUTPUT_SQL_PATH, statements.join('\n') + (statements.length ? '\n' : ''))

console.log(`Resolved ${resolvedLog.length} EXTERNAL -> INTERNAL transfer(s):`)
for (const l of resolvedLog) console.log(l)
if (skippedLog.length) {
  console.log(`\nLeft EXTERNAL (${skippedLog.length}) — review:`)
  for (const l of skippedLog) console.log(l)
}
console.log(`\nInterchange walks: ${walkUpdates} UPDATE(s) from ${INTERCHANGE_WALK_M.length} measured pairs.`)
console.log(`\nWrote ${statements.length} UPDATE(s) to "${OUTPUT_SQL_PATH}".`)
