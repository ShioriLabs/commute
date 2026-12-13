import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react'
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

const PAGES: Record<string, LazyExoticComponent<ComponentType>> = {
  '/settings/saved-stations': lazy(() => import('~/routes/settings/saved-stations')),
  '/settings/manage-data': lazy(() => import('~/routes/settings/manage-data')),
  '/settings/installation': lazy(() => import('~/routes/settings/installation')),
  '/settings/android-closed-test': lazy(() => import('~/routes/settings/android-closed-test')),
  '/settings/support': lazy(() => import('~/routes/settings/support')),
  '/settings/about': lazy(() => import('~/routes/settings/about')),
  '/settings/legal': lazy(() => import('~/routes/settings/legal')),
  '/settings/legal/privacy-policy': lazy(() => import('~/routes/settings/legal/privacy-policy')),
  '/settings/legal/terms-conditions': lazy(() => import('~/routes/settings/legal/terms-conditions')),
  '/settings/legal/data-attributions': lazy(() => import('~/routes/settings/legal/data-attributions')),
  '/settings/legal/oss-attributions': lazy(() => import('~/routes/settings/legal/oss-attributions')),
  '/settings/legal/creative-assets-attributions': lazy(() => import('~/routes/settings/legal/creative-assets-attributions'))
}

const SETTINGS = '/settings'

/** Whether the pane can show `path` in place. */
export function paneHandles(path: string): boolean {
  return path === SETTINGS || path in PAGES
}

interface Pane {
  path: string | null
  open: (path: string) => void
  // History back: the previous pane page, or the feed from the first one.
  back: () => void
}

const PaneContext = createContext<Pane | null>(null)

/** The pane, when inside desktop home; null on every other surface. */
export function usePane(): Pane | null {
  return useContext(PaneContext)
}

export function DesktopPaneProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null)
  const pathRef = useRef<string | null>(null)
  const feedScroll = useRef(0)

  const show = useCallback((next: string | null) => {
    pathRef.current = next
    setPath(next)
  }, [])

  const open = useCallback((next: string) => {
    if (pathRef.current === next) return
    if (pathRef.current === null) feedScroll.current = window.scrollY
    window.history.pushState({ desktopPane: next }, '', next)
    show(next)
    window.scrollTo(0, 0)
  }, [show])

  const back = useCallback(() => window.history.back(), [])

  useEffect(() => {
    // Pops onto a pane page arrive here via the guard, ahead of the router.
    setPaneHistoryHandler((next) => {
      show(next)
      window.scrollTo(0, 0)
    })
    const onPop = (event: PopStateEvent) => {
      if (typeof event.state?.desktopPane === 'string') return
      if (pathRef.current === null) return
      show(null)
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

  const value = useMemo(() => ({ path, open, back }), [path, open, back])
  return <PaneContext.Provider value={value}>{children}</PaneContext.Provider>
}

export function DesktopPaneView() {
  const pane = usePane()
  if (!pane?.path) return null
  const Page = PAGES[pane.path]
  return (
    <Suspense fallback={null}>
      {Page ? <Page key={pane.path} /> : <SettingsSheet onClose={pane.back} />}
    </Suspense>
  )
}
