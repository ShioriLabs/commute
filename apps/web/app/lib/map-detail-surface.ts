/** Station, hub, line and fare share one surface, so only one may be open. Pure, for tests. */

export interface StationSelection {
  operator: string
  code: string
}

export interface FareSelection {
  snap: 'peek' | 'full'
  /** New on every opening, so the fare sheet remounts. */
  id: number
}

export interface DetailSurfaceState {
  station: StationSelection | null
  hubSlug: string | null
  /** The hub member to open on. Null for the first. Only with hubSlug. */
  hubMemberId: string | null
  lineKey: string | null
  fare: FareSelection | null
}

export const NO_DETAIL_SURFACE: DetailSurfaceState = {
  station: null,
  hubSlug: null,
  hubMemberId: null,
  lineKey: null,
  fare: null
}

/** One per surface, so a new one breaks the build until handled. */
export type OpenSurface =
  | { kind: 'station', station: StationSelection }
  | { kind: 'hub', hubSlug: string, memberId?: string }
  | { kind: 'line', lineKey: string }
  | { kind: 'fare', snap: 'peek' | 'full' }

/** Open one and close the rest. Start from {@link NO_DETAIL_SURFACE}, never spread `state`. */
export function openSurface(state: DetailSurfaceState, open: OpenSurface): DetailSurfaceState {
  switch (open.kind) {
    case 'station':
      return { ...NO_DETAIL_SURFACE, station: open.station }
    case 'hub':
      return { ...NO_DETAIL_SURFACE, hubSlug: open.hubSlug, hubMemberId: open.memberId ?? null }
    case 'line':
      return { ...NO_DETAIL_SURFACE, lineKey: open.lineKey }
    case 'fare':
      return {
        ...NO_DETAIL_SURFACE,
        fare: { snap: open.snap, id: (state.fare?.id ?? 0) + 1 }
      }
  }
}

/** Whether anything is open. Hides the desktop title pill. */
export function isSurfaceOpen(state: DetailSurfaceState): boolean {
  return !!(state.station || state.hubSlug || state.lineKey || state.fare)
}
