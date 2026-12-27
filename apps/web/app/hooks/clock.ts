import { useSyncExternalStore } from 'react'

// One clock for every relative time. Stops while hidden, and catches up on return.

const TICK_MS = 10000

const listeners = new Set<() => void>()
let now = Date.now()
let interval: ReturnType<typeof setInterval> | null = null

function tick() {
  now = Date.now()
  for (const listener of listeners) listener()
}

function start() {
  if (interval === null && !document.hidden) {
    interval = setInterval(tick, TICK_MS)
  }
}

function stop() {
  if (interval !== null) {
    clearInterval(interval)
    interval = null
  }
}

function handleVisibility() {
  if (document.hidden) {
    stop()
  } else {
    tick()
    if (listeners.size > 0) start()
  }
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    document.addEventListener('visibilitychange', handleVisibility)
    // Refresh, so a late subscriber isn't stale. React reads it again by itself.
    now = Date.now()
    start()
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stop()
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }
}

function getSnapshot() {
  return now
}

/** Something worked out from the time. Renders again only when it changes, so return a primitive. */
export function useClockValue<T extends string | number | boolean | null>(valueAt: (now: number) => T): T {
  return useSyncExternalStore(subscribe, () => valueAt(getSnapshot()))
}

/** Epoch ms, every 10s while visible. */
export function useClock() {
  return useSyncExternalStore(subscribe, getSnapshot)
}
