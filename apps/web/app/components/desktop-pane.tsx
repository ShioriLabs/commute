import { createContext, lazy, startTransition, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
import SettingsSheet from '~/components/settings-sheet'
import { setPaneHistoryHandler } from '~/lib/pane-history-guard'

/*
 * Desktop home's right pane, the Instagram way: tapping a rail card opens the
 * page in the pane over the feed with its real URL, and loading that URL
 * directly still gives the dedicated page.
 *
 * Each pane page is its own history entry (pushState, like the rail's sheets),
 * so back steps through them. React Router must never see those popstates: it
 * would navigate to the real route and leave home. lib/pane-history-guard.ts
 * takes them first; only the pop back to the feed's own entry reaches the
 * router, which stays on home.
 * Pages in the pane must not write the URL through the router either (see the
 * SheetButton faked-URL gotcha).
 */

type PageModule = Promise<{ default: ComponentType }>

const LOADERS: Record<string, () => PageModule> = {
  '/settings/saved-stations': () => import('~/routes/settings/saved-stations'),
  '/settings/manage-data': () => import('~/routes/settings/manage-data'),
  '/settings/installation': () => import('~/routes/settings/installation'),
  '/settings/android-closed-test': () => import('~/routes/settings/android-closed-test'),
  '/settings/support': () => import('~/routes/settings/support'),
  '/settings/about': () => import('~/routes/settings/about'),
  '/settings/legal': () => import('~/routes/settings/legal'),
  '/settings/legal/privacy-policy': () => import('~/routes/settings/legal/privacy-policy'),
  '/settings/legal/terms-conditions': () => import('~/routes/settings/legal/terms-conditions'),
  '/settings/legal/data-attributions': () => import('~/routes/settings/legal/data-attributions'),
  '/settings/legal/oss-attributions': () => import('~/routes/settings/legal/oss-attributions'),
  '/settings/legal/creative-assets-attributions': () => import('~/routes/settings/legal/creative-assets-attributions')
}

const PAGES: Record<string, LazyExoticComponent<ComponentType>> = Object.fromEntries(
  Object.entries(LOADERS).map(([path, load]) => [path, lazy(load)])
)

// Pages whose chunk has already arrived, rendered directly: a lazy() only
// learns it is ready by suspending once, and React then holds the transition
// for its ~300ms Suspense reveal throttle even though the code is in memory.
const LOADED: Record<string, ComponentType> = {}

/**
 * Fetches every pane page's chunk ahead of a click (first opens otherwise wait
 * on the network, or on Vite compiling it in dev). Idempotent: the browser and
 * the bundler cache each import.
 */
export function prefetchPanePages(): void {
  for (const [path, load] of Object.entries(LOADERS)) {
    if (LOADED[path]) continue
    void load().then((module) => {
      LOADED[path] = module.default
    }).catch(() => {})
  }
}

const SETTINGS = '/settings'

/** Whether the pane can show `path` in place. */
export function paneHandles(path: string): boolean {
  return path === SETTINGS || path in PAGES
}

// `swap`: a sibling picked from the panel's list, crossfaded in place.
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

/** The pane, when inside desktop home; null on every other surface. */
export function usePane(): Pane | null {
  return useContext(PaneContext)
}

export function DesktopPaneProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null)
  const [direction, setDirection] = useState<PaneDirection>('forward')
  const [depth, setDepth] = useState(0)
  const pathRef = useRef<string | null>(null)
  // Pane pages deep in this visit (1 = the first); kept on each entry's state.
  const depthRef = useRef(0)
  const feedScroll = useRef(0)

  const show = useCallback((next: string | null, depth: number, swap = false) => {
    const nextDirection: PaneDirection = swap ? 'swap' : depth >= depthRef.current ? 'forward' : 'back'
    depthRef.current = depth
    setDepth(depth)
    pathRef.current = next
    // A transition, so a page still loading keeps the current one on screen
    // instead of blanking the pane (the Suspense boundary sits outside the key).
    startTransition(() => {
      setDirection(nextDirection)
      setPath(next)
    })
  }, [])

  const open = useCallback((next: string) => {
    if (pathRef.current === next) return
    if (pathRef.current === null) feedScroll.current = window.scrollY
    const depth = depthRef.current + 1
    window.history.pushState({ desktopPane: next, desktopPaneDepth: depth }, '', next)
    show(next, depth)
    window.scrollTo(0, 0)
  }, [show])

  const select = useCallback((next: string) => {
    if (pathRef.current === null) {
      open(next)
      return
    }
    if (pathRef.current === next) return
    window.history.replaceState({ desktopPane: next, desktopPaneDepth: depthRef.current }, '', next)
    show(next, depthRef.current, true)
    window.scrollTo(0, 0)
  }, [open, show])

  const back = useCallback(() => window.history.back(), [])

  const close = useCallback(() => {
    if (depthRef.current > 0) window.history.go(-depthRef.current)
  }, [])

  // Esc leaves the pane, like closing a sheet.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && pathRef.current !== null && !event.defaultPrevented) close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  useEffect(() => {
    // Pops onto a pane page arrive here via the guard, ahead of the router.
    setPaneHistoryHandler((next, depth) => {
      show(next, depth)
      window.scrollTo(0, 0)
    })
    const onPop = (event: PopStateEvent) => {
      if (typeof event.state?.desktopPane === 'string') return
      if (pathRef.current === null) return
      show(null, 0)
      // Back on the feed: where it was left. Held until it sticks: the masonry
      // re-lays out after it is shown, and React Router's ScrollRestoration
      // scrolls this never-left entry to the top. Any input hands scroll back.
      const target = feedScroll.current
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
    }
    window.addEventListener('popstate', onPop)
    return () => {
      setPaneHistoryHandler(null)
      window.removeEventListener('popstate', onPop)
    }
  }, [show])

  const value = useMemo(() => ({ path, direction, depth, open, select, back, close }), [path, direction, depth, open, select, back, close])
  return <PaneContext.Provider value={value}>{children}</PaneContext.Provider>
}

const ENTER_CLASS: Record<PaneDirection, string> = {
  forward: 'pane-enter-forward',
  back: 'pane-enter-back',
  swap: 'pane-enter-feed'
}

export function DesktopPaneView() {
  const pane = usePane()
  if (!pane?.path) return null
  const Page = LOADED[pane.path] ?? PAGES[pane.path]
  // Keyed by path, so each move remounts the wrapper and replays its entrance.
  return (
    <Suspense fallback={null}>
      <div key={pane.path} className={ENTER_CLASS[pane.direction]}>
        {Page ? <Page /> : <SettingsSheet onClose={pane.back} />}
      </div>
    </Suspense>
  )
}
