import { useSyncExternalStore } from 'react'

// M opens and closes the map. A single letter can be hit by speech input, so WCAG 2.1.4 needs a way to turn it off.

const STORAGE_KEY = 'commute:map-shortcut'

/** The pick, when storage is blocked. */
let picked: boolean | null = null
const listeners = new Set<() => void>()

function isOn(): boolean {
  if (picked !== null) return picked
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

export function setMapShortcut(on: boolean) {
  picked = on
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off')
    picked = null
  } catch { /* kept in `picked` */ }
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}

export function useMapShortcut(): boolean {
  return useSyncExternalStore(subscribe, isOn, () => true)
}
