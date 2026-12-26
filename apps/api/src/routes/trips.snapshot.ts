import { readFileSync } from 'node:fs'
import type { EdgeInput, TransferInput } from '@commute/tsundere'
import { routerFromInputs } from 'routes/fares'
import type { PlaceIndex } from 'utils/places'

/** The committed copy of prod's graph, for tests without D1. */
interface NetworkSnapshot {
  generatedAt: string
  edges: EdgeInput[]
  transfers: TransferInput[]
  /** Groups of stations that are one place. See utils/places.ts. */
  places: string[][]
}

export const snapshot = JSON.parse(
  readFileSync(`${__dirname}/../db/data/network.snapshot.json`, 'utf-8')
) as NetworkSnapshot

export const router = routerFromInputs(snapshot)

export const places: PlaceIndex = new Map(
  snapshot.places.flatMap((group) => {
    const members = new Set(group)
    return group.map(id => [id, members] as const)
  })
)
