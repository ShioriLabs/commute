import { lazy, Suspense, useEffect, useRef, useState, type ComponentType } from 'react'
import { Outlet } from 'react-router'
import { SWRConfig } from 'swr'
import { MapMorphProvider } from '~/components/map-morph'
import { useIsDesktop } from '~/hooks/is-desktop'
import { useIsEmbed } from '~/hooks/use-is-embed'
import { IS_LITE } from '~/lib/build-mode'
import { idbCacheProvider } from '~/lib/idb-cache-provider'

// Optional, so a failed load renders nothing.
const SearchConsole = lazy<ComponentType>(() => import('~/components/search-console').catch(() => ({ default: () => null })))

/** Ctrl+K. Desktop only, once the page has settled. Not in lite or FDTJ's iframe. */
function DesktopConsole() {
  const isEmbed = useIsEmbed()
  const isDesktop = useIsDesktop() && !IS_LITE && !isEmbed
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!isDesktop) return
    const timer = setTimeout(() => setSettled(true), 1000)
    return () => clearTimeout(timer)
  }, [isDesktop])
  return isDesktop && settled ? <Suspense fallback={null}><SearchConsole /></Suspense> : null
}

export default function DefaultLayout() {
  // Create and hydrate once, or it races the fetches.
  const cacheRef = useRef<ReturnType<typeof idbCacheProvider> | null>(null)
  if (!cacheRef.current) {
    cacheRef.current = idbCacheProvider()
    // Not awaited. Keep the catch, or the boot watchdog reloads. See idb-cache-provider.ts.
    cacheRef.current.hydrate().catch(() => {})
  }
  const cache = cacheRef.current

  return (
    <SWRConfig value={{ provider: () => cache }}>
      {/* Must be in this layout, to survive the navigation from / to /map. */}
      <MapMorphProvider>
        <Outlet />
        <DesktopConsole />
      </MapMorphProvider>
    </SWRConfig>
  )
}
