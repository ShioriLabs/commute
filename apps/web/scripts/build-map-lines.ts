/**
 * Build app/data/map-lines.json: each line's drawn path, for showing it alone. Needs the API and
 * the committed map files. A line's own stations pick its stroke. Run `pnpm build:map-lines`;
 * API_BASE_URL overrides the API.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { traceLine, type TracePoint } from '../app/lib/map-line-trace'
import { prepareCorridors, projectOntoPolyline, type Corridor } from '../app/lib/map-corridors'
import { channelDistance, CORRIDOR_COLOUR_TOLERANCE } from '../app/lib/map-corridor-colour'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(SCRIPT_DIR, '..')
const DATA_DIR = path.join(WEB_ROOT, 'app', 'data')
const OUT_PATH = path.join(DATA_DIR, 'map-lines.json')

const API_BASE_URL = process.env.API_BASE_URL ?? 'http://127.0.0.1:3000'

/**
 * How much of the traced length may be on another colour. The real accuracy check; the pair count
 * can't see a wrong stroke. Now 1.13%, all TJ:4, 4D and 10D.
 */
const MAX_OFF_COLOUR_LENGTH_RATIO = 0.02

/** Half the widest stroke. Further away is blank paper, so skip it. */
const INK_SAMPLE_MAX_DIST_WORLD = 12.5

/** Fail when tracing collapses. Now 41 lines and 97%; rail alone would be 10. */
const MIN_LINES = 32
const MIN_MATCH_RATIO = 0.93
/** Every rider downloads this. */
const MAX_BYTES = 256 * 1024

function log(msg: string): void {
  console.log(`[build-map-lines] ${msg}`)
}

interface ApiLine {
  lineCode: string
  name: string
  colorCode: string
  mode?: string
}

interface ApiOperator {
  code: string
  mode?: string
  lines?: ApiLine[]
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`)
  const body = await response.json() as { data?: T }
  // Works on a wrapped or a plain payload.
  return (body.data ?? body) as T
}

function readData<T>(name: string): T {
  return JSON.parse(readFileSync(path.join(DATA_DIR, name), 'utf8')) as T
}

async function main(): Promise<void> {
  const corridorsManifest = readData<{ version: string, corridors: Corridor[] }>('map-corridors.json')
  const pointsManifest = readData<{ version: string, points: TracePoint[] }>('points.json')

  /** Each corridor has its own colour. */
  const coloured = corridorsManifest.corridors.filter(c => c.c).length
  log(`${corridorsManifest.corridors.length} corridors, ${coloured} carrying an artwork colour`)

  const operators = await getJson<ApiOperator[]>(`${API_BASE_URL}/operators`)
  // Undefined counts as not a bus.
  const wanted: Array<{ key: string, operator: string, code: string, name: string, color: string, mode?: string }> = []
  for (const operator of operators) {
    for (const line of operator.lines ?? []) {
      // Set on the line when it differs from the operator's.
      const mode = line.mode ?? operator.mode
      wanted.push({
        key: `${operator.code}:${line.lineCode}`,
        operator: operator.code,
        code: line.lineCode,
        name: line.name,
        color: line.colorCode,
        mode
      })
    }
  }
  log(`${wanted.length} lines to trace`)

  // Every line's stations first, to tell shared track from a parallel stroke.
  const detailByKey = new Map<string, { segments: Array<{ kind: string, joinsAtCode?: string | null, stations: Array<{ id: string }> }> }>()
  const missing: string[] = []
  for (const line of wanted) {
    /** A line without topology is a 404. Normal for TJ feeders, but count them. */
    const detail = await getJson<{ segments: Array<{ kind: string, joinsAtCode?: string | null, stations: Array<{ id: string }> }> } | null>(
      `${API_BASE_URL}/lines/${line.operator}/${line.code}`
    ).catch(() => null)
    if (!detail?.segments) {
      missing.push(line.key)
      continue
    }
    detailByKey.set(line.key, detail)
  }
  if (missing.length > 0) log(`${missing.length} line(s) have no detail and were skipped (dormant feeders)`)
  // Skip lines without stations, and report how many.
  const dormant: string[] = []
  for (const [key, detail] of [...detailByKey]) {
    if (!detail.segments.some(segment => segment.stations.length > 0)) {
      detailByKey.delete(key)
      dormant.push(key)
    }
  }
  if (dormant.length > 0) log(`${dormant.length} line(s) have no stations and were skipped (dormant feeders)`)

  const servedByKey = new Map<string, Set<string>>()
  for (const [key, detail] of detailByKey) {
    const served = new Set<string>()
    for (const segment of detail.segments) {
      for (const station of segment.stations) served.add(station.id)
    }
    servedByKey.set(key, served)
  }

  const out: unknown[] = []
  let totalMatched = 0
  let totalPairs = 0
  let onColourLength = 0
  let offColourLength = 0
  const preparedCorridors = prepareCorridors(corridorsManifest.corridors)

  for (const line of wanted) {
    const detail = detailByKey.get(line.key)
    if (!detail) continue
    /** Colours of other lines at both stops, whose stroke is this line's too. */
    const sharedTrack = (fromId: string, toId: string): string[] => {
      const shared: string[] = []
      for (const other of wanted) {
        if (other.key === line.key) continue
        const served = servedByKey.get(other.key)
        if (served && served.has(fromId) && served.has(toId)) shared.push(other.color)
      }
      return shared
    }
    // From the mode, never fixed.
    const isBrt = line.mode === 'BUS'
    const traced = traceLine(detail, pointsManifest.points, corridorsManifest.corridors, undefined, line.color, sharedTrack, isBrt)
    totalMatched += traced.matchedPairs
    totalPairs += traced.totalPairs

    // The colour at each edge's middle, against the traced one. Skip blank paper.
    const want = traced.tracedColour ?? line.color
    for (const segment of traced.segments) {
      for (const [ax, ay, bx, by] of segment.edges) {
        const mx = (ax + bx) / 2
        const my = (ay + by) / 2
        let nearest = Infinity
        let ink: string | null = null
        for (const corridor of preparedCorridors) {
          const { dist } = projectOntoPolyline(mx, my, corridor)
          if (dist < nearest) {
            nearest = dist
            ink = corridor.c
          }
        }
        if (!ink || nearest > INK_SAMPLE_MAX_DIST_WORLD) continue
        const length = Math.hypot(bx - ax, by - ay)
        if (channelDistance(ink, want) > CORRIDOR_COLOUR_TOLERANCE) offColourLength += length
        else onColourLength += length
      }
    }

    const segments = traced.segments
      // Stations alone are not enough.
      .filter(segment => segment.edges.length > 0)
      .map(segment => ({ kind: segment.kind, edges: segment.edges, markers: segment.markers }))

    if (segments.length === 0) {
      log(`  ${line.key.padEnd(11)} SKIPPED, nothing traced`)
      continue
    }

    // For the camera.
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const segment of segments) {
      for (const [ax, ay, bx, by] of segment.edges) {
        minX = Math.min(minX, ax, bx)
        maxX = Math.max(maxX, ax, bx)
        minY = Math.min(minY, ay, by)
        maxY = Math.max(maxY, ay, by)
      }
    }

    const pct = traced.totalPairs > 0 ? Math.round(100 * traced.matchedPairs / traced.totalPairs) : 0
    const flag = traced.matchedPairs < traced.totalPairs ? `  (${traced.totalPairs - traced.matchedPairs} pair(s) left faded)` : ''
    // Name the colour when it isn't the brand's.
    // Only when it contradicts the brand.
    const elected = traced.tracedColour
      && channelDistance(traced.tracedColour, line.color) > CORRIDOR_COLOUR_TOLERANCE
      ? `  drawn in ${traced.tracedColour}, not its brand ${line.color}`
      : ''
    log(`  ${line.key.padEnd(11)} ${String(pct).padStart(3)}%  ${segments.length} segment(s)${flag}${elected}`)

    out.push({
      key: line.key,
      operator: line.operator,
      code: line.code,
      name: line.name,
      color: line.color,
      // The traced colour, only when it differs from the brand (TJ:7, 7F, 14). For the audit.
      ...(traced.tracedColour
        && channelDistance(traced.tracedColour, line.color) > CORRIDOR_COLOUR_TOLERANCE
        ? { inkColor: traced.tracedColour }
        : {}),
      // Half the stroke: 25 for rail, 15 for BRT. Wider cuts into neighbours.
      r: isBrt ? 7.5 : 12.5,
      segments,
      bbox: [minX, minY, maxX, maxY],
      matchedPairs: traced.matchedPairs,
      totalPairs: traced.totalPairs
    })
  }

  const ratio = totalPairs > 0 ? totalMatched / totalPairs : 0
  log(`traced ${totalMatched}/${totalPairs} pairs (${Math.round(100 * ratio)}%) across ${out.length} lines`)

  const inkTotal = onColourLength + offColourLength
  const offRatio = inkTotal > 0 ? offColourLength / inkTotal : 0
  log(`ink audit: ${(100 * offRatio).toFixed(2)}% of traced length on off-colour artwork`)

  if (out.length < MIN_LINES) {
    throw new Error(`only ${out.length} lines traced (min ${MIN_LINES}) — the API shape or the mode filter probably changed`)
  }
  if (ratio < MIN_MATCH_RATIO) {
    throw new Error(`only ${Math.round(100 * ratio)}% of pairs traced (min ${Math.round(100 * MIN_MATCH_RATIO)}%) — corridors and points may have been regenerated apart`)
  }
  if (offRatio > MAX_OFF_COLOUR_LENGTH_RATIO) {
    throw new Error(`${(100 * offRatio).toFixed(2)}% of traced length sits on off-colour artwork (max ${100 * MAX_OFF_COLOUR_LENGTH_RATIO}%) — a line is probably riding a neighbour's stroke`)
  }

  const json = JSON.stringify({
    // Both, so a test can catch a mismatch.
    version: corridorsManifest.version,
    pointsVersion: pointsManifest.version,
    lines: out
  })

  if (json.length > MAX_BYTES) {
    throw new Error(`map-lines.json is ${Math.round(json.length / 1024)} KB (max ${MAX_BYTES / 1024} KB)`)
  }

  writeFileSync(OUT_PATH, `${json}\n`)
  log(`wrote ${path.relative(WEB_ROOT, OUT_PATH)} (${Math.round(json.length / 1024)} KB)`)
}

main().catch((error: unknown) => {
  console.error(`[build-map-lines] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
