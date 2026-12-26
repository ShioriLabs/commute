import { useCallback, useEffect, useState } from 'react'

/**
 * The map's debug panel, line isolation and `window.__mapDebug`. Unlocked by a gesture in Tentang,
 * since an installed app has no address bar.
 */
const MAP_GL_DEBUG_KEY = 'map-gl-debug'

function readFlag(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true'
  } catch {
    // Blocked storage counts as off.
    return false
  }
}

function writeFlag(key: string, value: boolean) {
  try {
    localStorage.setItem(key, String(value))
  } catch {
    // See readFlag.
  }
}

/** Always on in dev. */
export function isMapGlDebugEnabled(): boolean {
  return import.meta.env.DEV || readFlag(MAP_GL_DEBUG_KEY)
}

export function useMapGlDebug() {
  const [isEnabled, setIsEnabled] = useState(false)

  // Read after mount; the server has no localStorage.
  useEffect(() => {
    setIsEnabled(readFlag(MAP_GL_DEBUG_KEY))
  }, [])

  const setEnabled = useCallback((next: boolean) => {
    writeFlag(MAP_GL_DEBUG_KEY, next)
    setIsEnabled(next)
  }, [])

  return { isEnabled, setEnabled }
}
