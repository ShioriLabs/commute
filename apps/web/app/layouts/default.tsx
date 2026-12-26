import { useRef } from 'react'
import { Outlet } from 'react-router'
import { SWRConfig } from 'swr'
import { MapMorphProvider } from '~/components/map-morph'
import { idbCacheProvider } from '~/lib/idb-cache-provider'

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
      </MapMorphProvider>
    </SWRConfig>
  )
}
