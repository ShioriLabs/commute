import * as fs from 'node:fs'
import { TOPOLOGY, type LineTopology, type Stop } from '../data/topology'
import { TJ_TOPOLOGY_OVERRIDES } from '../data/topology.tj.overrides'
import { TRACK_SHAPES } from '../data/trackShapes.generated'
import { haversineMeters } from '../../utils/geo'
import { decodePolyline } from '../../utils/polyline'
import { chainHops, stopLists, type Hop } from '../../utils/edgeChain'

/**
 * Emit edge rows. Take distance from published chainage, then traced track, then haversine.
 * Poster-override corridors use GTFS shape lengths instead, so run `generate:track-shapes` first.
 * Apply with `wrangler d1 execute commute --local --file=src/db/scripts/edges.sql`.
 */
const OUTPUT_SQL_PATH = `${__dirname}/edges.sql`
const GEOMETRY_DIR = `${__dirname}/../data/geometry`
const STATIONS_URL = 'https://api.commute.shiorilabs.id/stations'

interface Coord { lat: number, lng: number }

async function loadCoords(): Promise<Map<string, Coord>> {
  const res = await fetch(STATIONS_URL)
  if (!res.ok) throw new Error(`stations fetch failed: ${res.status}`)
  const json = await res.json() as { data: { id: string, latitude: number | null, longitude: number | null }[] }
  const map = new Map<string, Coord>()
  for (const s of json.data) {
    if (s.latitude != null && s.longitude != null) map.set(s.id, { lat: s.latitude, lng: s.longitude })
  }
  return map
}

/** Traced track length by unordered station pair. */
function loadTrackLengths(): Map<string, number> {
  const lengths = new Map<string, number>()
  for (const file of fs.readdirSync(GEOMETRY_DIR).filter(f => f.endsWith('.geojson'))) {
    const json = JSON.parse(fs.readFileSync(`${GEOMETRY_DIR}/${file}`, 'utf-8')) as {
      features: { properties: { from: string, to: string, lengthM: number } }[]
    }
    for (const { properties: p } of json.features) lengths.set(pairKey(p.from, p.to), p.lengthM)
  }
  return lengths
}

/** Road length of every TransJakarta shape, by directed `from>to`. */
function loadShapeLengths(): Map<string, number> {
  const lengths = new Map<string, number>()
  for (const [key, encoded] of Object.entries(TRACK_SHAPES.shapes)) {
    if (!key.startsWith('TJ-')) continue
    const coords = decodePolyline(encoded)
    let m = 0
    for (let i = 1; i < coords.length; i++) {
      m += haversineMeters(coords[i - 1]![1], coords[i - 1]![0], coords[i]![1], coords[i]![0])
    }
    lengths.set(key, Math.round(m))
  }
  return lengths
}

const pairKey = (a: string, b: string): string => [a, b].sort().join('|')
const trackLengths = loadTrackLengths()
const shapeLengths = loadShapeLengths()
/** Lines whose cumM is haversine, not chainage. */
const haversineCumLines = new Set(TJ_TOPOLOGY_OVERRIDES.map(l => l.lineCode))

const out: string[] = []
const missingCoords = new Set<string>()
const srcCounts: Record<string, number> = {}
/** 0m pairs between different stations. Zero means unmeasured, and the planner would chain them for free. */
const zeroLength = new Set<string>()

function distance(line: LineTopology, a: Stop, b: Stop, coords: Map<string, Coord>): { m: number, src: string } {
  if (haversineCumLines.has(line.lineCode)) {
    const shaped = shapeLengths.get(`${line.operator}-${a.station}>${line.operator}-${b.station}`)
    if (shaped != null) return { m: shaped, src: 'shape' }
  } else if (a.cumM != null && b.cumM != null) {
    return { m: Math.abs(a.cumM - b.cumM), src: 'track' }
  }
  const traced = trackLengths.get(pairKey(`${line.operator}-${a.station}`, `${line.operator}-${b.station}`))
  if (traced != null) return { m: traced, src: 'geometry' }
  const ca = coords.get(`${line.operator}-${a.station}`)
  const cb = coords.get(`${line.operator}-${b.station}`)
  if (ca && cb) return { m: Math.round(haversineMeters(ca.lat, ca.lng, cb.lat, cb.lng)), src: 'haversine' }
  // For haltes the live list has no position for.
  if (a.cumM != null && b.cumM != null) return { m: Math.abs(a.cumM - b.cumM), src: 'haversine-cum' }
  return { m: 0, src: 'unknown' }
}

/** One row per hop, or two when it runs both ways. Price a bridged hop over the track it covers. */
function emit(line: LineTopology, hop: Hop, coords: Map<string, Coord>): void {
  const { from: a, to: b, via } = hop
  const covered = [a, ...via, b]
  // Never emit edges to unbuilt stops.
  if (covered.some(s => s.unbuilt)) return
  const aId = `${line.operator}-${a.station}`
  const bId = `${line.operator}-${b.station}`
  if (!coords.has(aId)) missingCoords.add(aId)
  if (!coords.has(bId)) missingCoords.add(bId)
  // Price each way separately; a TJ shape is directed.
  const rows = hop.bothWays ? [[aId, bId, covered], [bId, aId, [...covered].reverse()]] as const : [[aId, bId, covered]] as const
  for (const [from, to, stops] of rows) {
    const m = coveredLength(line, stops, coords)
    out.push(
      `INSERT OR REPLACE INTO edges (id, lineCode, fromStationId, toStationId, distance, createdAt, updatedAt)`
      + ` VALUES ('${line.lineCode}:${from}->${to}', '${line.lineCode}', '${from}', '${to}', ${m}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`
    )
  }
}

function coveredLength(line: LineTopology, stops: readonly Stop[], coords: Map<string, Coord>): number {
  let m = 0
  for (let i = 1; i < stops.length; i++) {
    const segment = distance(line, stops[i - 1]!, stops[i]!, coords)
    srcCounts[segment.src] = (srcCounts[segment.src] ?? 0) + 1
    if (segment.m === 0) {
      zeroLength.add(`${line.lineCode}: ${line.operator}-${stops[i - 1]!.station} <-> ${line.operator}-${stops[i]!.station} (${segment.src})`)
    }
    m += segment.m
  }
  return m
}

function emitChain(line: LineTopology, stops: Stop[], coords: Map<string, Coord>, directed = false): void {
  for (const hop of chainHops(stops)) emit(line, directed ? { ...hop, bothWays: false } : hop, coords)
}

async function main(): Promise<void> {
  const coords = await loadCoords()
  for (const line of TOPOLOGY) {
    if (line.pathReverse) {
      /** Emit each direction from its own stop order. Don't mix with Stop.serves. */
      const flagged = [...line.path, ...line.pathReverse].find(s => s.serves)
      if (flagged) throw new Error(`${line.lineCode}: ${flagged.station} sets \`serves\` on a line with pathReverse`)
      emitChain(line, line.path, coords, true)
      emitChain(line, line.pathReverse, coords, true)
      continue
    }

    for (const stops of stopLists(line)) emitChain(line, stops, coords)
  }

  // Refuse before writing, so no bad edges.sql is left behind.
  if (zeroLength.size > 0) {
    throw new Error(
      `${zeroLength.size} adjacency(ies) priced at 0m between distinct stations:\n`
      + [...zeroLength].map(s => `  ${s}`).join('\n')
      + '\n\nA 0m edge is free on every routing axis. Give these stops coordinates'
      + ' (stations_lat_lng.csv, then `pnpm generate:stationcoords`) or cumM, or'
      + ' mark them `unbuilt` until the track opens.'
    )
  }

  fs.writeFileSync(OUTPUT_SQL_PATH, out.join('\n') + '\n')
  const srcSummary = Object.entries(srcCounts).map(([k, v]) => `${v} ${k}`).join(', ')
  console.log(`Wrote ${out.length} edge rows (${srcSummary} directed segments) to "${OUTPUT_SQL_PATH}".`)
  if (missingCoords.size > 0) {
    console.warn(`No coordinates for ${missingCoords.size} station(s): ${[...missingCoords].join(', ')}`)
  }
}

main().catch((err) => {
  console.error('An error occurred during edge generation:', err)
  process.exit(1)
})
