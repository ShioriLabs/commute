import { useEffect, useState } from 'react'

/**
 * A key for a Headless UI Dialog that slides. Closed while sliding in, it can miss the end and block
 * the page, off screen. The new key unmounts it. `afterMs` must outlast the slide.
 */
export function useDialogKey(open: boolean, afterMs: number): number {
  const [key, setKey] = useState(0)
  useEffect(() => {
    if (open) return
    const timer = setTimeout(() => setKey(count => count + 1), afterMs)
    return () => clearTimeout(timer)
  }, [open, afterMs])
  return key
}
