import { writeFileSync } from 'node:fs'
import { getPlatformProxy } from 'wrangler'
import { EdgeRepository } from 'db/repositories/edges'
import { HubRepository } from 'db/repositories/hubs'
import { StationRepository } from 'db/repositories/stations'
import { buildPlaceIndex, type PlaceIndex } from 'utils/places'
import { directionalGroupKey } from 'utils/searchables'
import { TJ_REROUTE_ARTIFACTS } from 'db/data/topology'

/**
 * Freeze the routing network for the regression suite. Sync local D1 with prod first, then run
 * `pnpm --filter api generate:route-snapshot`. Read every case that changes.
 */
const OUTPUT_PATH = `${__dirname}/../data/network.snapshot.json`

/** Refuse to run when a halte pair has no `directional` hub. */
function assertDirectionalPairsArePlaces(index: PlaceIndex, stations: readonly { id: string, operator: string, officialName: string }[]) {
  const groups = new Map<string, string[]>()
  for (const station of stations) {
    const key = directionalGroupKey(station)
    if (key.startsWith('id:')) continue
    groups.set(key, [...groups.get(key) ?? [], station.id])
  }
  const missing = [...groups.entries()]
    .filter(([, ids]) => ids.length > 1 && !ids.every(id => index.get(ids[0]!)?.has(id)))
    .map(([key]) => key)
  if (missing.length > 0) {
    throw new Error(`Directional halte pairs not in one place (run generate:tj-directional-hubs and apply it): ${missing.join(', ')}`)
  }
}

/** Refuse to run when reroute memberships are back. */
function assertNoRerouteArtifacts(stations: readonly { id: string, operator: string, code: string, lines: readonly string[] }[]) {
  const found = stations
    .filter(station => station.operator === 'TJ')
    .flatMap(station => station.lines
      .map(key => `${key.slice(key.indexOf(':') + 1)}|${station.code}`)
      .filter(pair => TJ_REROUTE_ARTIFACTS.has(pair)))
  if (found.length > 0) {
    throw new Error(`TJ reroute artifacts still in stationLines (run generate:prune-stationlines and apply it): ${found.join(', ')}`)
  }
}

async function main() {
  const { env, dispose } = await getPlatformProxy<{ DB: D1Database }>({ persist: true })
  try {
    const [{ edges, transfers }, hubs, stations] = await Promise.all([
      new EdgeRepository(env.DB).getGraphInputs(),
      new HubRepository(env.DB).getPlaceMemberIds(),
      new StationRepository(env.DB).getAll()
    ])

    /** Keep only the fields the graph reads, sorted, so diffs stay readable. */
    const edgeRows = edges
      .map(e => ({ lineCode: e.lineCode, fromStationId: e.fromStationId, toStationId: e.toStationId, distance: e.distance }))
      .sort((a, b) => `${a.lineCode}|${a.fromStationId}|${a.toStationId}`.localeCompare(`${b.lineCode}|${b.fromStationId}|${b.toStationId}`))
    const transferRows = transfers
      .map(t => ({ fromStationId: t.fromStationId, toStationId: t.toStationId, distance: t.distance, noTap: Number(t.noTap ?? 0) }))
      .sort((a, b) => `${a.fromStationId}|${a.toStationId}`.localeCompare(`${b.fromStationId}|${b.toStationId}`))

    // Store the resolved groups, not the rows behind them.
    const placeIndex = buildPlaceIndex(hubs)
    assertDirectionalPairsArePlaces(placeIndex, stations)
    assertNoRerouteArtifacts(stations)
    const places = [...new Set(placeIndex.values())]
      .map(group => [...group].sort())
      .sort((a, b) => a[0]!.localeCompare(b[0]!))

    const lines = [
      '{',
      `  "generatedAt": ${JSON.stringify(new Date().toISOString())},`,
      '  "edges": [',
      edgeRows.map(r => `    ${JSON.stringify(r)}`).join(',\n'),
      '  ],',
      '  "transfers": [',
      transferRows.map(r => `    ${JSON.stringify(r)}`).join(',\n'),
      '  ],',
      '  "places": [',
      places.map(r => `    ${JSON.stringify(r)}`).join(',\n'),
      '  ]',
      '}'
    ]
    writeFileSync(OUTPUT_PATH, `${lines.join('\n')}\n`)
    console.log(`Wrote ${edgeRows.length} edges, ${transferRows.length} transfers, ${places.length} places to ${OUTPUT_PATH}`)
  } finally {
    await dispose()
  }
}

void main()
