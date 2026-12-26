import { useEffect, useRef } from 'react'

/** What Escape can close, the last opened on top. */
const layers: { current: () => void }[] = []

function onKeyDown(event: KeyboardEvent) {
  // Held down, it must not close everything.
  if (event.key !== 'Escape' || event.repeat || event.isComposing || event.defaultPrevented) return
  // Headless UI closes its own dialogs, and may hear the key after this.
  if (document.querySelector('[role="dialog"][data-headlessui-state~="open"]')) return
  layers.at(-1)?.current()
}

/**
 * Closes on Escape while `active`. One press closes one thing, the last opened. Never add a keydown
 * listener for Escape; text fields handle it themselves and stop it there.
 */
export function useEscape(active: boolean, close: () => void) {
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })
  useEffect(() => {
    if (!active) return
    if (layers.length === 0) window.addEventListener('keydown', onKeyDown)
    layers.push(closeRef)
    return () => {
      layers.splice(layers.indexOf(closeRef), 1)
      if (layers.length === 0) window.removeEventListener('keydown', onKeyDown)
    }
  }, [active])
}
