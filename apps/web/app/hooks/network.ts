import { useSyncExternalStore } from 'react'

export type NetworkStatus = 'ONLINE' | 'OFFLINE'

/** One listener for every component. */
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    window.addEventListener('online', notify)
    window.addEventListener('offline', notify)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      window.removeEventListener('online', notify)
      window.removeEventListener('offline', notify)
    }
  }
}

function getSnapshot(): NetworkStatus {
  return navigator.onLine ? 'ONLINE' : 'OFFLINE'
}

export function useNetworkStatus() {
  return useSyncExternalStore(subscribe, getSnapshot)
}
