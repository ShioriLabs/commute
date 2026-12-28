import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'saved-stations'

/**
 * Saved stations (plain ids) and pairs (objects) in one ordered list. Never rename the key; old
 * lists are still valid.
 */
export interface SavedRoute {
  type: 'ROUTE'
  from: string
  to: string
}

export type SavedEntry = string | SavedRoute

export function isSavedRoute(entry: SavedEntry): entry is SavedRoute {
  return typeof entry !== 'string'
}

/** A station's id, or a pair's ends. */
export function entryKey(entry: SavedEntry): string {
  return isSavedRoute(entry) ? `ROUTE:${entry.from}>${entry.to}` : entry
}

function isEntry(value: unknown): value is SavedEntry {
  if (typeof value === 'string') return true
  if (typeof value !== 'object' || value === null) return false
  const route = value as Partial<SavedRoute>
  return route.type === 'ROUTE' && typeof route.from === 'string' && typeof route.to === 'string'
}

/** Empty when unreadable. Unknown entries are dropped. */
export function readSavedEntries(): SavedEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter(isEntry) : []
  } catch {
    return []
  }
}

/** Fired after every write. */
export const SAVED_ENTRIES_EVENT = 'saved-entries-change'

export function writeSavedEntries(entries: readonly SavedEntry[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SAVED_ENTRIES_EVENT))
}

/** The last read, so readers get the same list until it changes. */
let cached: { raw: string | null, entries: SavedEntry[] } = { raw: null, entries: [] }

function readCachedEntries(): SavedEntry[] {
  let raw: string | null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    return cached.entries
  }
  if (raw !== cached.raw) cached = { raw, entries: readSavedEntries() }
  return cached.entries
}

function subscribe(listener: () => void) {
  window.addEventListener(SAVED_ENTRIES_EVENT, listener)
  // Other tabs.
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(SAVED_ENTRIES_EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}

/** The whole list, live. */
export function useSavedEntries(): SavedEntry[] {
  return useSyncExternalStore(subscribe, readCachedEntries, readCachedEntries)
}

/** Only the stations. */
export function readSavedStations(): string[] {
  return readSavedEntries().filter((entry): entry is string => !isSavedRoute(entry))
}

/** Returns the stations. Edits the whole list, or saved pairs are lost. */
export function toggleSavedStation(id: string): string[] {
  const saved = readSavedEntries()
  const next = saved.includes(id) ? saved.filter(entry => entry !== id) : [...saved, id]
  writeSavedEntries(next)
  return next.filter((entry): entry is string => !isSavedRoute(entry))
}

export function isRouteSaved(from: string, to: string): boolean {
  const key = entryKey({ type: 'ROUTE', from, to })
  return readSavedEntries().some(entry => entryKey(entry) === key)
}

/** Whether it is saved now. */
export function toggleSavedRoute(from: string, to: string): boolean {
  const route: SavedRoute = { type: 'ROUTE', from, to }
  const key = entryKey(route)
  const saved = readSavedEntries()
  const wasSaved = saved.some(entry => entryKey(entry) === key)
  writeSavedEntries(wasSaved ? saved.filter(entry => entryKey(entry) !== key) : [...saved, route])
  return !wasSaved
}

/** A copy with one entry moved. Unchanged when out of range. */
export function moveEntry<T>(list: readonly T[], from: number, to: number): T[] {
  if (from < 0 || from >= list.length || to < 0 || to >= list.length || from === to) return [...list]
  const next = [...list]
  const [entry] = next.splice(from, 1)
  next.splice(to, 0, entry as T)
  return next
}
