import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, type Location } from 'react-router'
import { OPEN_PLACE_EVENT, type Place, type RoutePair } from '~/lib/open-place'

// Desktop home's right pane. Pages open over the feed with their real URL. PaneState marks an entry
// opened from home, so routes/home.tsx keeps the feed.

export interface PaneState {
  pane: true
  /** Pages deep; 1 is the first. */
  paneDepth: number
  /** Swapped in, not pushed. */
  paneSibling?: boolean
  /** Temukan only: the route to open on. */
  route?: RoutePair
}

export function paneStateOf(location: Location): PaneState | null {
  const state = location.state as Partial<PaneState> | null
  return state?.pane === true && typeof state.paneDepth === 'number' ? state as PaneState : null
}

const LOADERS: Record<string, () => Promise<unknown>> = {
  '/search': () => import('~/routes/search'),
  '/settings/saved-stations': () => import('~/routes/settings/saved-stations'),
  '/settings/appearance': () => import('~/routes/settings/appearance'),
  '/settings/shortcuts': () => import('~/routes/settings/shortcuts'),
  '/settings/manage-data': () => import('~/routes/settings/manage-data'),
  '/settings/installation': () => import('~/routes/settings/installation'),
  '/settings/android-prereg': () => import('~/routes/settings/android-prereg'),
  '/settings/support': () => import('~/routes/settings/support'),
  '/settings/about': () => import('~/routes/settings/about'),
  '/settings/legal': () => import('~/routes/settings/legal'),
  '/settings/legal/privacy-policy': () => import('~/routes/settings/legal/privacy-policy'),
  '/settings/legal/terms-conditions': () => import('~/routes/settings/legal/terms-conditions'),
  '/settings/legal/data-attributions': () => import('~/routes/settings/legal/data-attributions'),
  '/settings/legal/oss-attributions': () => import('~/routes/settings/legal/oss-attributions'),
  '/settings/legal/creative-assets-attributions': () => import('~/routes/settings/legal/creative-assets-attributions')
}

const prefetched = new Set<string>()

/** Load every pane page ahead of a click. */
export function prefetchPanePages(): void {
  for (const [path, load] of Object.entries(LOADERS)) {
    if (prefetched.has(path)) continue
    prefetched.add(path)
    void load().catch(() => prefetched.delete(path))
  }
}

/** Whether the pane can show `path`. */
export function paneHandles(path: string): boolean {
  return path in LOADERS
}

/** The panel's order, so siblings enter from the right side. Keep in step with settings-list.tsx. */
const LIST_ORDER = [
  '/settings/saved-stations',
  '/settings/appearance',
  '/settings/shortcuts',
  '/settings/manage-data',
  '/settings/installation',
  '/settings/support',
  '/settings/android-prereg',
  '/settings/about',
  '/settings/legal'
]

/** Its row in the list, or its parent's. */
function listIndex(path: string | null): number {
  if (!path) return -1
  return LIST_ORDER.findIndex(row => path === row || path.startsWith(`${row}/`))
}

/** `swap`: crossfade, for a sibling outside the list. */
export type PaneDirection = 'forward' | 'back' | 'swap'

interface Pane {
  path: string | null
  /** Which way the last move went. */
  direction: PaneDirection
  /** Pages deep; 1 is the first. */
  depth: number
  open: (path: string) => void
  /** Swap for a sibling without adding history. */
  select: (path: string) => void
  /** Back a page, or to the feed. */
  back: () => void
  /** Straight back to the feed. */
  close: () => void
}

const PaneContext = createContext<Pane | null>(null)
const OutletContext = createContext<ReactNode>(null)

/** The pane, or null outside desktop home. */
export function usePane(): Pane | null {
  return useContext(PaneContext)
}

export function DesktopPaneProvider({ outlet, children }: { outlet: ReactNode, children: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const state = paneStateOf(location)
  const depth = state?.paneDepth ?? 0

  // Show the feed at once; history catches up later.
  const [closing, setClosing] = useState(false)
  if (closing && !state) setClosing(false)
  const path = state && !closing ? location.pathname : null

  // Worked out once per history entry.
  const move = useRef({ key: location.key, path, depth, direction: 'forward' as PaneDirection })
  if (move.current.key !== location.key) {
    const prev = move.current
    let direction: PaneDirection
    if (state?.paneSibling && depth === prev.depth) {
      const from = listIndex(prev.path)
      const to = listIndex(path)
      direction = from < 0 || to < 0 ? 'swap' : to > from ? 'forward' : 'back'
    } else {
      direction = depth >= prev.depth ? 'forward' : 'back'
    }
    move.current = { key: location.key, path, depth, direction }
  }
  const direction = move.current.direction

  const depthRef = useRef(depth)
  depthRef.current = depth
  const pathRef = useRef(path)
  pathRef.current = path

  // Restore the feed's scroll. Hold until it sticks, since the masonry lays out again.
  const feedScroll = useRef<number | null>(null)
  const wasOpen = useRef(path !== null)
  useEffect(() => {
    const open = path !== null
    if (open === wasOpen.current) return
    wasOpen.current = open
    const target = feedScroll.current
    feedScroll.current = null
    // Reached by history, so ScrollRestoration has it.
    if (open || target === null) return
    const until = performance.now() + 1000
    let settled = 0
    let cancelled = false
    const cancel = () => {
      cancelled = true
    }
    window.addEventListener('wheel', cancel, { once: true, passive: true })
    window.addEventListener('touchstart', cancel, { once: true, passive: true })
    window.addEventListener('keydown', cancel, { once: true })
    const hold = (now: number) => {
      if (cancelled) return
      if (Math.abs(window.scrollY - target) > 1) {
        window.scrollTo(0, target)
        settled = 0
      } else {
        settled++
      }
      if (now < until && settled < 6) requestAnimationFrame(hold)
    }
    requestAnimationFrame(hold)
    return () => {
      cancelled = true
    }
  }, [path])

  const open = useCallback((next: string) => {
    if (pathRef.current === next) return
    if (pathRef.current === null) feedScroll.current = window.scrollY
    void navigate(next, { state: { pane: true, paneDepth: depthRef.current + 1 } satisfies PaneState })
  }, [navigate])

  // A route from the console opens in Temukan.
  useEffect(() => {
    const onPlace = (event: Event) => {
      const place = (event as CustomEvent<Place>).detail
      if (place.kind !== 'route') return
      event.preventDefault()
      const replace = pathRef.current === '/search'
      if (pathRef.current === null) feedScroll.current = window.scrollY
      void navigate('/search', {
        replace,
        preventScrollReset: replace,
        state: { pane: true, paneDepth: depthRef.current + (replace ? 0 : 1), route: place.pair } satisfies PaneState
      })
    }
    window.addEventListener(OPEN_PLACE_EVENT, onPlace)
    return () => window.removeEventListener(OPEN_PLACE_EVENT, onPlace)
  }, [navigate])

  // A row picked from a deeper page, waiting for the rewind.
  const pendingSelect = useRef<string | null>(null)
  const select = useCallback((next: string) => {
    if (pathRef.current === null) {
      open(next)
      return
    }
    if (pathRef.current === next) return
    // Rewind to the first entry, then swap, so back leaves Settings.
    if (depthRef.current > 1) {
      pendingSelect.current = next
      void navigate(-(depthRef.current - 1))
      return
    }
    void navigate(next, { replace: true, state: { pane: true, paneDepth: 1, paneSibling: true } satisfies PaneState })
  }, [navigate, open])
  useEffect(() => {
    const next = pendingSelect.current
    if (next === null || depth !== 1) return
    pendingSelect.current = null
    void navigate(next, { replace: true, state: { pane: true, paneDepth: 1, paneSibling: true } satisfies PaneState })
  }, [location.key, depth, navigate])

  const back = useCallback(() => {
    void navigate(-1)
  }, [navigate])

  const close = useCallback(() => {
    const steps = depthRef.current
    if (steps === 0) return
    setClosing(true)
    void navigate(-steps)
  }, [navigate])

  // Esc closes the pane.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pathRef.current !== null && !event.defaultPrevented) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  const value = useMemo(() => ({ path, direction, depth, open, select, back, close }), [path, direction, depth, open, select, back, close])
  return (
    <PaneContext.Provider value={value}>
      <OutletContext value={outlet}>{children}</OutletContext>
    </PaneContext.Provider>
  )
}

/** The axis pages move on. Siblings always crossfade. */
export const PANE_SLIDE: 'up' | 'side' = 'up'

const ENTER_CLASS: Record<'up' | 'side', Record<PaneDirection, string>> = {
  up: { forward: 'pane-enter-up', back: 'pane-enter-down', swap: 'pane-enter-feed' },
  side: { forward: 'pane-enter-forward', back: 'pane-enter-back', swap: 'pane-enter-feed' }
}

export function DesktopPaneView() {
  const pane = usePane()
  const outlet = useContext(OutletContext)
  if (!pane?.path) return null
  // Keyed by path, to replay the entrance.
  return (
    <div key={pane.path} className={ENTER_CLASS[PANE_SLIDE][pane.direction]}>
      {outlet}
    </div>
  )
}
