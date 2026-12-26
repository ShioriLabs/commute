import * as fs from 'node:fs'
import { TOPOLOGY, type LineTopology, type Stop } from '../data/topology'
import { chainHops, stopLists, type Hop } from '../../utils/edgeChain'
import { encodePolyline, simplify, type LngLat } from '../../utils/polyline'
import { haversineMeters } from '../../utils/geo'
import { parseCSV } from './gtfs'

// Bake the shape of every hop, keyed `${fromStationId}>${toStationId}`: rail from data/geometry,
// TransJakarta from GTFS. After generate:track-geometry or a TJ import, run `pnpm --filter api
// generate:track-shapes`, then generate:edges. See docs/track-shapes.md.

const GEOMETRY_DIR = `${__dirname}/../data/geometry`
const FEED_DIR = `${__dirname}/file_gtfs`
const OUTPUT_PATH = `${__dirname}/../data/trackShapes.generated.ts`

/** Match generateTJSQL's scope. */
const TJ_SCOPE_DESC = new Set(['BRT', 'Angkutan Umum Integrasi'])

/** Finer than any GPS fix, coarse enough to drop needless vertices. */
const SIMPLIFY_M = 3

/** Drop a TJ cut ending farther than this from its halte; its shape_dist_traveled is bad. */
const MAX_END_OFFSET_M = 150

/** How far past a match to keep looking for a closer one. */
const LEAVE_STOP_M = 2_000

const ATTRIBUTION = 'Rail: © OpenStreetMap contributors, ODbL-1.0 (https://www.openstreetmap.org/copyright). TransJakarta: TransJakarta GTFS.'

export const shapeKey = (from: string, to: string): string => `${from}>${to}`

/** A traced segment, with coordinates from `from` to `to`. */
export interface Segment { from: string, to: string, coords: LngLat[] }

const pairKey = (a: string, b: string): string => [a, b].sort().join('|')

/** Segments by unordered station pair. */
export function indexSegments(segments: Segment[]): Map<string, Segment> {
  return new Map(segments.map(s => [pairKey(s.from, s.to), s]))
}

function oriented(index: Map<string, Segment>, from: string, to: string): LngLat[] | null {
  const segment = index.get(pairKey(from, to))
  if (!segment) return null
  return segment.from === from ? segment.coords : [...segment.coords].reverse()
}

/** Join the segments a hop covers. Null when any is missing. */
export function stitch(index: Map<string, Segment>, stationIds: string[]): LngLat[] | null {
  const out: LngLat[] = []
  for (let i = 1; i < stationIds.length; i++) {
    const part = oriented(index, stationIds[i - 1]!, stationIds[i]!)
    if (!part) return null
    out.push(...(out.length > 0 ? part.slice(1) : part))
  }
  return out
}

/** Directed hops of a rail line, the same walk generateEdgesSQL makes. */
export function railHops(line: LineTopology): { from: string, to: string, covered: string[] }[] {
  const id = (s: Stop) => `${line.operator}-${s.station}`
  const lists = line.pathReverse ? [line.path, line.pathReverse] : stopLists(line)
  const hops: { from: string, to: string, covered: string[] }[] = []
  for (const stops of lists) {
    for (const hop of chainHops(stops) as Hop[]) {
      const covered = [hop.from, ...hop.via, hop.to]
      if (covered.some(s => s.unbuilt)) continue
      const ids = covered.map(id)
      hops.push({ from: ids[0]!, to: ids[ids.length - 1]!, covered: ids })
      // `pathReverse` already lists the other direction.
      if (hop.bothWays && !line.pathReverse) {
        const back = [...ids].reverse()
        hops.push({ from: back[0]!, to: back[back.length - 1]!, covered: back })
      }
    }
  }
  return hops
}

export function railShapes(lines: LineTopology[], index: Map<string, Segment>): { shapes: Map<string, LngLat[]>, missing: string[] } {
  const shapes = new Map<string, LngLat[]>()
  const missing: string[] = []
  for (const line of lines) {
    for (const hop of railHops(line)) {
      const key = shapeKey(hop.from, hop.to)
      if (shapes.has(key)) continue
      const coords = stitch(index, hop.covered)
      if (coords) shapes.set(key, coords)
      else missing.push(`${line.lineCode} ${key}`)
    }
  }
  return { shapes, missing }
}

/** A GTFS shape point, with metres along the shape. */
export interface ShapePoint { lng: number, lat: number, dist: number }

/** Cut the shape between two distances, interpolating both ends. Null when out of range. */
export function cutShape(shape: ShapePoint[], from: number, to: number): LngLat[] | null {
  if (!(to > from) || shape.length < 2) return null
  if (from < shape[0]!.dist || to > shape[shape.length - 1]!.dist) return null
  const at = (d: number): LngLat => {
    for (let i = 1; i < shape.length; i++) {
      const a = shape[i - 1]!
      const b = shape[i]!
      if (d <= b.dist) {
        const span = b.dist - a.dist
        const t = span > 0 ? (d - a.dist) / span : 0
        return [a.lng + t * (b.lng - a.lng), a.lat + t * (b.lat - a.lat)]
      }
    }
    const last = shape[shape.length - 1]!
    return [last.lng, last.lat]
  }
  const inner = shape.filter(p => p.dist > from && p.dist < to).map(p => [p.lng, p.lat] as LngLat)
  return [at(from), ...inner, at(to)]
}

/** Measure along a shape when the feed gives no distances. */
export function measureShape(points: LngLat[]): ShapePoint[] {
  let dist = 0
  return points.map(([lng, lat], i) => {
    if (i > 0) dist += haversineMeters(points[i - 1]![1], points[i - 1]![0], lat, lng)
    return { lng, lat, dist }
  })
}

/**
 * Place each stop along `shape`, searching forward only, so loops match the right pass. Null when
 * nothing is close.
 */
export function placeStops(shape: ShapePoint[], stops: (LngLat | null)[]): (number | null)[] {
  let from = 0
  let floor = 0
  return stops.map((stop) => {
    if (!stop) return null
    const kx = Math.cos((stop[1] * Math.PI) / 180) * 111_320
    const ky = 110_574
    let best: { offset: number, dist: number, index: number } | null = null
    for (let i = from; i < shape.length - 1; i++) {
      const a = shape[i]!
      const b = shape[i + 1]!
      const bx = (b.lng - a.lng) * kx
      const by = (b.lat - a.lat) * ky
      const px = (stop[0] - a.lng) * kx
      const py = (stop[1] - a.lat) * ky
      const lengthSq = bx * bx + by * by
      const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (px * bx + py * by) / lengthSq))
      const offset = Math.hypot(px - t * bx, py - t * by)
      const dist = a.dist + t * (b.dist - a.dist)
      if (dist >= floor && (!best || offset < best.offset)) best = { offset, dist, index: i }
      if (best && best.offset <= MAX_END_OFFSET_M && offset > best.offset + LEAVE_STOP_M) break
    }
    if (!best || best.offset > MAX_END_OFFSET_M) return null
    from = best.index
    floor = best.dist
    return best.dist
  })
}

function loadFeed(file: string): Record<string, string>[] {
  return parseCSV(fs.readFileSync(`${FEED_DIR}/${file}`, 'utf-8'))
}

/**
 * TransJakarta hops cut from the feed's shapes. Collapse stops as generateTJSQL does; the shortest
 * cut wins.
 */
function tjShapes(): { shapes: Map<string, { coords: LngLat[], length: number }>, rejected: string[] } {
  const routes = loadFeed('routes.txt')
  const scope = new Set(routes.filter(r => TJ_SCOPE_DESC.has(r.route_desc ?? '')).map(r => r.route_id))
  const tripShape = new Map<string, string>()
  for (const t of loadFeed('trips.txt')) {
    if (scope.has(t.route_id ?? '') && t.shape_id) tripShape.set(t.trip_id!, t.shape_id)
  }

  const stopParent = new Map<string, string>()
  const stopAt = new Map<string, LngLat>()
  for (const s of loadFeed('stops.txt')) {
    stopParent.set(s.stop_id!, s.parent_station || s.stop_id!)
    if (s.stop_lat && s.stop_lon) stopAt.set(s.stop_id!, [Number(s.stop_lon), Number(s.stop_lat)])
  }
  const offset = (stop: string, p: LngLat): number => {
    const at = stopAt.get(stop)
    return at ? haversineMeters(at[1], at[0], p[1], p[0]) : 0
  }

  // Use the feed's distances only when the shape and every stop have them.
  const rawShapes = new Map<string, { seq: number, point: LngLat, dist: number | null }[]>()
  for (const p of loadFeed('shapes.txt')) {
    const list = rawShapes.get(p.shape_id!) ?? []
    list.push({ seq: Number(p.shape_pt_sequence), point: [Number(p.shape_pt_lon), Number(p.shape_pt_lat)], dist: p.shape_dist_traveled === '' ? null : Number(p.shape_dist_traveled) })
    rawShapes.set(p.shape_id!, list)
  }
  const shapes = new Map<string, { points: ShapePoint[], fromFeed: boolean }>()
  for (const [id, list] of rawShapes) {
    list.sort((a, b) => a.seq - b.seq)
    const fromFeed = list.every(p => p.dist != null)
    shapes.set(id, {
      points: fromFeed ? list.map(p => ({ lng: p.point[0], lat: p.point[1], dist: p.dist! })) : measureShape(list.map(p => p.point)),
      fromFeed
    })
  }

  const stopTimes = new Map<string, { seq: number, stop: string, at: LngLat | null, dist: number | null }[]>()
  for (const r of loadFeed('stop_times.txt')) {
    if (!tripShape.has(r.trip_id!)) continue
    const list = stopTimes.get(r.trip_id!) ?? []
    const parent = stopParent.get(r.stop_id!) ?? r.stop_id!
    list.push({
      seq: Number(r.stop_sequence),
      stop: parent,
      // Prefer the platform's position, on the bus's side of the road.
      at: stopAt.get(r.stop_id!) ?? stopAt.get(parent) ?? null,
      dist: r.shape_dist_traveled === '' ? null : Number(r.shape_dist_traveled)
    })
    stopTimes.set(r.trip_id!, list)
  }

  const isHalte = (stop: string) => stop.startsWith('H') || stop.startsWith('B')
  const out = new Map<string, { coords: LngLat[], length: number }>()
  const rejected = new Set<string>()
  let placed = 0
  for (const [tripId, list] of stopTimes) {
    const shapeEntry = shapes.get(tripShape.get(tripId)!)
    if (!shapeEntry) continue
    const shape = shapeEntry.points
    list.sort((a, b) => a.seq - b.seq)
    if (!shapeEntry.fromFeed || list.some(r => r.dist == null)) {
      const dists = placeStops(shape, list.map(r => r.at))
      list.forEach((r, i) => {
        r.dist = dists[i]!
      })
      placed++
    }
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]!
      const b = list[i]!
      if (a.stop === b.stop || !isHalte(a.stop) || !isHalte(b.stop)) continue
      if (a.dist == null || b.dist == null) continue
      const coords = cutShape(shape, a.dist, b.dist)
      if (!coords) continue
      const key = shapeKey(`TJ-${a.stop}`, `TJ-${b.stop}`)
      if (offset(a.stop, coords[0]!) > MAX_END_OFFSET_M || offset(b.stop, coords[coords.length - 1]!) > MAX_END_OFFSET_M) {
        rejected.add(key)
        continue
      }
      const length = b.dist - a.dist
      const existing = out.get(key)
      if (!existing || length < existing.length) out.set(key, { coords, length })
    }
  }
  if (placed > 0) console.log(`Placed haltes on the shape for ${placed} of ${stopTimes.size} TJ trips (no shape_dist_traveled in the feed).`)
  // Report only pairs no trip could cut.
  return { shapes: out, rejected: [...rejected].filter(k => !out.has(k)) }
}

function loadSegments(): Segment[] {
  const segments: Segment[] = []
  for (const file of fs.readdirSync(GEOMETRY_DIR).filter(f => f.endsWith('.geojson'))) {
    const json = JSON.parse(fs.readFileSync(`${GEOMETRY_DIR}/${file}`, 'utf-8')) as {
      features: { properties: { from: string, to: string }, geometry: { coordinates: LngLat[] } }[]
    }
    for (const f of json.features) segments.push({ from: f.properties.from, to: f.properties.to, coords: f.geometry.coordinates })
  }
  return segments
}

/** FNV-1a, hex. Changes only when the shapes do. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** Encoded polylines can contain backslashes. */
const quote = (s: string): string => `'${s.replace(/\\/g, '\\\\')}'`

function main(): void {
  const rail = railShapes(TOPOLOGY.filter(l => l.operator !== 'TJ'), indexSegments(loadSegments()))
  const hasFeed = fs.existsSync(`${FEED_DIR}/shapes.txt`)
  const { shapes: tj, rejected } = hasFeed ? tjShapes() : { shapes: new Map<string, { coords: LngLat[], length: number }>(), rejected: [] }

  const encoded = new Map<string, string>()
  for (const [key, coords] of rail.shapes) encoded.set(key, encodePolyline(simplify(coords, SIMPLIFY_M)))
  for (const [key, { coords }] of tj) encoded.set(key, encodePolyline(simplify(coords, SIMPLIFY_M)))
  const entries = [...encoded.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const version = fnv1a(entries.map(([k, v]) => `${k}=${v}`).join('\n'))

  const body = entries.map(([k, v]) => `    ${quote(k)}: ${quote(v)}`).join(',\n')
  fs.writeFileSync(OUTPUT_PATH, `import type { TrackShapes } from '@commute/schemas'

/** GENERATED, re-run \`pnpm --filter api generate:track-shapes\`. See docs/track-shapes.md. */
export const TRACK_SHAPES: TrackShapes = {
  version: ${quote(version)},
  attribution: ${quote(ATTRIBUTION)},
  shapes: {
${body}
  }
}
`)

  // Coverage of routable hops, per operator family.
  const covered = { rail: [0, 0], tj: [0, 0] }
  for (const line of TOPOLOGY) {
    const bucket = line.operator === 'TJ' ? covered.tj : covered.rail
    for (const hop of railHops(line)) {
      bucket[1]!++
      if (encoded.has(shapeKey(hop.from, hop.to))) bucket[0]!++
    }
  }
  const pct = ([hit, all]: number[]) => `${hit}/${all} (${all ? ((100 * hit!) / all!).toFixed(1) : '0'}%)`
  console.log(`Wrote ${entries.length} shapes (${rail.shapes.size} rail, ${tj.size} TJ), ${(fs.statSync(OUTPUT_PATH).size / 1024).toFixed(0)} KB, version ${version}`)
  console.log(`Topology hops with a shape: rail ${pct(covered.rail)}, TJ ${pct(covered.tj)}`)
  if (!hasFeed) console.warn(`No TJ feed at ${FEED_DIR}; TJ hops were left without shapes.`)
  if (rejected.length > 0) console.warn(`${rejected.length} TJ pair(s) dropped, an end more than ${MAX_END_OFFSET_M} m from its halte: ${rejected.join(', ')}`)
  if (rail.missing.length > 0) {
    console.warn(`${rail.missing.length} rail hop(s) with a segment missing from data/geometry:`)
    for (const m of rail.missing) console.warn(`  ${m}`)
  }
}

if (require.main === module) main()
