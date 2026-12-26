import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import type { PaneState } from '~/components/desktop-pane'
import { SHEET_ENTRY } from '~/components/nav-buttons/sheet-entry'
import { requestPlace, type RouteAsk } from '~/lib/open-place'
import { useIsDesktop } from './is-desktop'

/** Open Temukan on a route, or on one end of it: over home, or as its own page on phones. */
export function useOpenRoute(): (ask: RouteAsk) => void {
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  return useCallback((ask) => {
    const { from, to } = ask
    if (from && to && requestPlace({ kind: 'route', pair: { ...ask, from, to } })) return
    const inSheet = !isDesktop && window.location.pathname === '/'
    const state = isDesktop
      ? { pane: true, paneDepth: 1, route: ask } satisfies PaneState
      : { ...(inSheet ? SHEET_ENTRY : {}), route: ask }
    void navigate('/search', { state, preventScrollReset: inSheet })
  }, [navigate, isDesktop])
}
