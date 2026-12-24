import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, type Location } from 'react-router'

/*
 * Desktop home's right pane, the Instagram way: tapping a rail card opens the
 * page in the pane over the feed with its real URL, and loading that URL
 * directly still gives the dedicated page.
 *
 * The pages are home's child routes (routes.ts); the router owns history. An
 * entry opened from home carries PaneState, which is what tells routes/home.tsx
 * to render the feed with the page in its pane rather than the page alone, so
 * back from a station opened in Temukan lands on Temukan in the pane again.
 */

interface PaneState {
  pane: true
  // Pane pages deep: 1 for a page opened from the rail or picked in the panel.
  paneDepth: number
  // Swapped in for a sibling at the same depth (a panel row), not pushed.
  paneSibling?: boolean
}

export function paneStateOf(location: Location): PaneState | null {
  const state = location.state as Partial<PaneState> | null
  return state?.pane === true && typeof state.paneDepth === 'number' ? state as PaneState : null
}

const LOADERS: Record<string, () => Promise<unknown>> = {
  '/search': () => import('~/routes/search'),
  '/settings/saved-stations': () => import('~/routes/settings/saved-stations'),
  '/settings/appearance': () => import('~/routes/settings/appearance'),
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

/**
 * Fetches every pane page's chunk ahead of a click (first opens otherwise wait
 * on the network, or on Vite compiling it in dev). Idempotent.
 */
export function prefetchPanePages(): void {
  for (const [path, load] of Object.entries(LOADERS)) {
    if (prefetched.has(path)) continue
    prefetched.add(path)
    void load().catch(() => prefetched.delete(path))
  }
}

/** Whether the pane can show `path` in place. */
export function paneHandles(path: string): boolean {
  return path in LOADERS
}

// The panel list's order (settings-list.tsx), so a sibling picked lower down
// enters from below and one higher up from above, as if the list scrolled.
const LIST_ORDER = [
  '/settings/saved-stations',
  '/settings/appearance',
  '/settings/manage-data',
  '/settings/installation',
  '/settings/support',
  '/settings/android-prereg',
  '/settings/about',
  '/settings/legal'
]

// Its row in the list, for pages under a row too (Kebijakan Privasi is Legal's).
function listIndex(path: string | null): number {
  if (!path) return -1
  return LIST_ORDER.findIndex(row => path === row || path.startsWith(`${row}/`))
}

// `swap`: a crossfade, for a sibling outside the panel's list order.
export type PaneDirection = 'forward' | 'back' | 'swap'

interface Pane {
  path: string | null
  // Which way the last move went, so the page slides in from that side.
  direction: PaneDirection
  // Pane pages deep: 1 for a page picked from the panel, more once pushed.
  depth: number
  open: (path: string) => void
  // Swaps the current page for a sibling without adding history.
  select: (path: string) => void
  // History back: the previous pane page, or the feed from the first one.
  back: () => void
  // Straight back to the feed, however deep.
  close: () => void
}

const PaneContext = createContext<Pane | null>(null)
const OutletContext = createContext<ReactNode>(null)

/** The pane, when inside desktop home; null on every other surface. */
export function usePane(): Pane | null {
  return useContext(PaneContext)
}

export function DesktopPaneProvider({ outlet, children }: { outlet: ReactNode, children: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const state = paneStateOf(location)
  const depth = state?.paneDepth ?? 0

  // Close shows the feed at once; the rewind's pop lands a few frames later.
  const [closing, setClosing] = useState(false)
  if (closing && !state) setClosing(false)
  const path = state && !closing ? location.pathname : null

  // Direction per history entry, worked out once from the entry before it.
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

  // The feed again, where it was left. Held until it sticks: the masonry
  // re-lays out once it is shown again. Any input hands scroll back.
  const feedScroll = useRef<number | null>(null)
  const wasOpen = useRef(path !== null)
  useEffect(() => {
    const open = path !== null
    if (open === wasOpen.current) return
    wasOpen.current = open
    const target = feedScroll.current
    feedScroll.current = null
    // Unrecorded (the pane was reached by history): ScrollRestoration has it.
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

  // A panel row picked from under a top-level page, waiting for the rewind.
  const pendingSelect = useRef<string | null>(null)
  const select = useCallback((next: string) => {
    if (pathRef.current === null) {
      open(next)
      return
    }
    if (pathRef.current === next) return
    // A row is a top-level page: from under one (Legal → Kebijakan Privasi),
    // rewind to the pane's first entry and swap it there, so it has no back
    // chevron and back leaves Settings.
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

  // Esc leaves the pane, like closing a sheet.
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

/*
 * Which axis pane pages travel on. 'up' matches the panel's vertical swap
 * (deeper rises from below, back drops from above); 'side' slides from the
 * right going deeper and from the left going back. Siblings always crossfade.
 */
export const PANE_SLIDE: 'up' | 'side' = 'up'

const ENTER_CLASS: Record<'up' | 'side', Record<PaneDirection, string>> = {
  up: { forward: 'pane-enter-up', back: 'pane-enter-down', swap: 'pane-enter-feed' },
  side: { forward: 'pane-enter-forward', back: 'pane-enter-back', swap: 'pane-enter-feed' }
}

export function DesktopPaneView() {
  const pane = usePane()
  const outlet = useContext(OutletContext)
  if (!pane?.path) return null
  // Keyed by path, so each move remounts the wrapper and replays its entrance.
  return (
    <div key={pane.path} className={ENTER_CLASS[PANE_SLIDE][pane.direction]}>
      {outlet}
    </div>
  )
}
