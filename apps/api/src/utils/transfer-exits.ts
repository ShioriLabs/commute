import { StationExitRepository, ownedExit, type ExitRef, type PinnedTransfer } from 'db/repositories/station-exits'

export interface TransferExits {
  fromExit?: ExitRef
  toExit?: ExitRef
}

/** The exits of a walk between two stations, where pinned. */
export type TransferExitResolver = (fromStationId: string, toStationId: string) => TransferExits

const NONE: TransferExits = {}

/** Names no doors, for when pins fail to load. */
export const NO_EXITS: TransferExitResolver = () => NONE

/** Use this direction's row, else the reverse row swapped. Never mix doors from both. */
export function transferExitResolver(rows: readonly PinnedTransfer[]): TransferExitResolver {
  const pinned = new Map<string, TransferExits>()
  for (const row of rows) {
    if (!row.toStationId) continue
    const fromExit = row.fromExit && ownedExit(row.fromExit.id, row.fromStationId) ? row.fromExit : undefined
    const toExit = row.toExit && ownedExit(row.toExit.id, row.toStationId) ? row.toExit : undefined
    if (!fromExit && !toExit) continue
    pinned.set(`${row.fromStationId}>${row.toStationId}`, { ...(fromExit && { fromExit }), ...(toExit && { toExit }) })
  }

  return (fromStationId, toStationId) => {
    const exact = pinned.get(`${fromStationId}>${toStationId}`)
    if (exact) return exact
    const reverse = pinned.get(`${toStationId}>${fromStationId}`)
    if (!reverse) return NONE
    return { ...(reverse.toExit && { fromExit: reverse.toExit }), ...(reverse.fromExit && { toExit: reverse.fromExit }) }
  }
}

/** Cached per isolate. When pins change, seed remote D1 before deploying the API_VERSION bump. */
let cached: Promise<TransferExitResolver> | null = null
export function getTransferExitResolver(d1: D1Database): Promise<TransferExitResolver> {
  cached ??= new StationExitRepository(d1).getPinnedTransfers()
    .then(transferExitResolver)
    .catch((error: unknown) => {
      cached = null // let the next request retry
      throw error
    })
  return cached
}
