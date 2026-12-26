import { execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { loadGraph } from '@commute/tsundere'
import { HEADWAYS_S, STOP_HEADWAYS_S } from '../data/headways'
import { SERVICE_BREAKS, TOPOLOGY } from '../data/topology'

// Shared by benchRouter and auditRouter, so both measure the same network and sample.

export const DEFAULT_PAIRS = 300
export const DEFAULT_SEED = 42

// graph

/** Read local D1 directly; `wrangler d1 execute` hangs on tables this size. Refresh it from a prod export. */
function localD1Path(): string {
  const dir = `${__dirname}/../../../.wrangler/state/v3/d1/miniflare-D1DatabaseObject`
  /** Skip `metadata.sqlite`, wrangler's own file. */
  const files = readdirSync(dir).filter(f => f.endsWith('.sqlite') && f !== 'metadata.sqlite')
  if (files.length !== 1) throw new Error(`expected exactly one .sqlite in ${dir}, found ${files.length}`)
  return `${dir}/${files[0]}`
}

function query<T>(sql: string): T[] {
  let raw: string
  try {
    raw = execFileSync('sqlite3', ['-readonly', '-json', localD1Path(), sql], { encoding: 'utf-8', maxBuffer: 1 << 28 })
  } catch (error) {
    throw new Error(`sqlite3 failed (is it installed?): ${(error as Error).message}`)
  }
  return raw.trim() ? JSON.parse(raw) as T[] : []
}

/** Keep in step with EdgeRepository.getGraphInputs and routes/fares.ts getRouter. */
export function loadNetwork() {
  const routableLineCodes = [...new Set(TOPOLOGY.map(t => t.lineCode))]
  const codes = routableLineCodes.map(code => `'${code}'`).join(',')
  const edges = query<{ lineCode: string, fromStationId: string, toStationId: string, distance: number }>(
    `SELECT lineCode, fromStationId, toStationId, distance FROM edges WHERE lineCode IN (${codes})`
  )
  const transfers = query<{ fromStationId: string, toStationId: string | null, distance: number, noTap: number }>(
    'SELECT fromStationId, toStationId, distance, noTap FROM transfers WHERE dataType = \'INTERNAL\''
  )
  const router = loadGraph({
    edges,
    transfers,
    serviceBreaks: SERVICE_BREAKS.map(b => ({
      lineCode: b.lineCode,
      viaStationId: `${b.operator}-${b.via}`,
      fromStationId: `${b.operator}-${b.from}`,
      toStationId: `${b.operator}-${b.to}`
    })),
    headwaysS: new Map([...Object.entries(HEADWAYS_S), ...Object.entries(STOP_HEADWAYS_S)])
  })
  return { router, edges, transfers }
}

/** Every stop in the routable graph, in a stable order. */
export const stopsOf = (edges: { fromStationId: string, toStationId: string }[]): string[] =>
  [...new Set(edges.flatMap(e => [e.fromStationId, e.toStationId]))]

/** Use a fixed LCG, so the sample is the same on every run. */
export function samplePairs(stops: string[], count: number, seed: number): [string, string][] {
  let state = seed
  const rnd = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648
  const pairs: [string, string][] = []
  while (pairs.length < count) {
    const from = stops[Math.floor(rnd() * stops.length)]!
    const to = stops[Math.floor(rnd() * stops.length)]!
    if (from !== to) pairs.push([from, to])
  }
  return pairs
}

// reporting

export const percentile = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * p) - 1)] ?? 0

/** Refuse to measure a build older than the source, since the import resolves to dist. */
export function assertBuildIsCurrent(): void {
  const root = `${__dirname}/../../../../../libs/tsundere`
  const newest = (dir: string): number => {
    let latest = 0
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = `${dir}/${entry.name}`
      latest = Math.max(latest, entry.isDirectory() ? newest(path) : statSync(path).mtimeMs)
    }
    return latest
  }
  let dist: number
  try {
    dist = newest(`${root}/dist`)
  } catch {
    throw new Error('libs/tsundere is not built. Run: pnpm --filter @commute/tsundere build')
  }
  if (newest(`${root}/src`) > dist) {
    throw new Error(
      'libs/tsundere/src is newer than dist — this would measure the PREVIOUS build.\n'
      + 'Run: pnpm --filter @commute/tsundere build'
    )
  }
}
