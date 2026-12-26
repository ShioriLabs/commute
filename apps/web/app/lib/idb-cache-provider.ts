/** SWR's cache in IndexedDB. Kept apart from React for tests. */
import { createStore, set, keys as getAllKeys, del, get } from 'idb-keyval'

/** Lazy; prerendering has no IndexedDB. */
let lazyStore: ReturnType<typeof createStore> | null = null
/** Bump with API_CACHE in service-worker.js when a response shape breaks. */
export const cacheStore = () => (lazyStore ??= createStore('swr-db-v2', 'cache-store'))

const RETIRED_DATABASES = ['swr-db']

/** Not awaited; an old tab can block it. */
function dropRetiredDatabases() {
  try {
    for (const name of RETIRED_DATABASES) indexedDB.deleteDatabase(name)
  } catch {
    // Storage is blocked.
  }
}

export const idbCacheProvider = () => {
  const map = new Map()
  // The last data stored per key. Store only changed data; SWR sets a key several times per fetch.
  const persistedData = new Map<string, unknown>()

  return {
    get(key: string) {
      return map.get(key)
    },
    set(key: string, value: unknown) {
      map.set(key, value)
      const data = (value as { data?: unknown } | null | undefined)?.data
      if (data === undefined || persistedData.get(key) === data) return
      persistedData.set(key, data)
      set(key, value, cacheStore())
    },
    delete(key: string) {
      map.delete(key)
      persistedData.delete(key)
      del(key, cacheStore())
    },
    keys() {
      return map.keys()
    },
    async hydrate() {
      dropRetiredDatabases()
      // Never let this reject, or the boot watchdog reloads. IndexedDB can be blocked.
      let keys: IDBValidKey[] = []
      try {
        keys = await getAllKeys(cacheStore())
      } catch {
        return
      }
      for (const key of keys) {
        // Never overwrite fresher data. Check again after the await.
        if (map.has(key)) continue
        let value: unknown
        try {
          value = await get(key, cacheStore())
        } catch {
          // Skip a bad entry.
          continue
        }
        if (value !== undefined && !map.has(key)) {
          map.set(key, value)
        }
      }
    }
  }
}
