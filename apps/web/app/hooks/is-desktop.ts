import { useEffect, useState } from 'react'

/** Tailwind's `lg`. The detail is a sheet below it, a card from it. */
const QUERY = '(min-width: 1024px)'

function matches(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(QUERY).matches
}

/** In JS, since the two are different components. */
export function useIsDesktop(): boolean {
  const [desktop, setDesktop] = useState(matches)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return

    const query = window.matchMedia(QUERY)
    const handleChange = (event: MediaQueryListEvent) => setDesktop(event.matches)

    // Read again on mount; prerendering can't know the width.
    setDesktop(query.matches)
    query.addEventListener('change', handleChange)
    return () => query.removeEventListener('change', handleChange)
  }, [])

  return desktop
}
