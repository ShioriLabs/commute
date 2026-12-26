/* eslint-disable */
// Based on https://github.com/pwa-builder/PWABuilder/blob/main/docs/sw.js

// Caches the map, the shell, the build's assets and API data, so the app works offline.

/** Written by scripts/build-map-tiles.ts, never by hand. Must match public/maps/fdtj/manifest.json. */
const TILE_BUILD = 'e2191607'
/**
 * Raise `v5` by hand when what is stored changes; TILE_BUILD moves by itself. Either costs every
 * user 8.6 MiB.
 */
const CACHE_NAME = `pwa-cache-v5-${TILE_BUILD}`
const TILE_PATH_PREFIX = '/maps/fdtj/'
const TILE_MANIFEST_PATH = `${TILE_PATH_PREFIX}manifest.json`

/** Fetch every tile through this. Use the worker's own build, since the page's can be stale. */
const versionedTileUrl = (pathname) => `${pathname}?v=${TILE_BUILD}`

/**
 * Apart from the tiles, so they can be cleared cheaply. Keep the limits; browsers evict everything
 * at once.
 */
const SHELL_CACHE = 'commute-shell-v1'
const ASSET_CACHE = 'commute-assets-v1'
/** Bump with the store in app/lib/idb-cache-provider.ts. */
const API_CACHE = 'commute-api-v2'
const MAX_SHELL_ENTRIES = 20
const MAX_ASSET_ENTRIES = 160
const MAX_API_ENTRIES = 120

/**
 * Keep in sync with build-map-tiles.ts. Never add points.json (hashed; the copy under /maps/fdtj/ is
 * for the Android app) or manifest.json (must be revalidated).
 */
const MAP_ROWS = 8
const MAP_COLS = 8
/** 0.5 is the half-size tier, `@0.5x.webp`. */
const RASTER_TIERS = [0.5, 1, 2]
/** What the map draws. */
const buildRasterAssetList = () => {
  const urls = [`${TILE_PATH_PREFIX}preview.webp`]
  for (let r = 0; r < MAP_ROWS; r++) {
    for (let c = 0; c < MAP_COLS; c++) {
      for (const t of RASTER_TIERS) {
        urls.push(`${TILE_PATH_PREFIX}tile-${r}-${c}@${t}x.webp`)
      }
    }
  }
  return urls
}

/** Only for when a raster fails, so cached on demand. */
const buildSvgAssetList = () => {
  const urls = []
  for (let r = 0; r < MAP_ROWS; r++) {
    for (let c = 0; c < MAP_COLS; c++) {
      urls.push(`${TILE_PATH_PREFIX}tile-${r}-${c}.svg`)
    }
  }
  return urls
}

/** Fetched on install, all or nothing. */
const MAP_PRECACHE_URLS = buildRasterAssetList()

/** Safe to serve from cache forever. An allowlist, so new files are revalidated. */
const IMMUTABLE_MAP_ASSETS = new Set([...MAP_PRECACHE_URLS, ...buildSvgAssetList()])

// --- test split marker --- Declarations only above this line;
// app/lib/service-worker-assets.test.ts runs them alone.

/** The worker can't read VITE_API_BASE_URL. If this is wrong, requests just go to the network. */
const API_HOSTNAME = `api.${self.location.hostname}`

/** Short; the instant paint comes from SWR's IndexedDB, not from here. */
const API_TTL_MS = 60 * 60 * 1000
const CACHED_AT_HEADER = 'x-sw-cached-at'

/** Prefer a fresh shell, but don't wait forever. */
const NAVIGATION_TIMEOUT_MS = 3000
/** Wait this much longer before using a cached shell, which may be stale. */
const NAVIGATION_GRACE_MS = 2000
const MANIFEST_TIMEOUT_MS = 2000

/** Tells app/lib/boot-watchdog.ts to recover now. */
const STALE_SHELL_MESSAGE = 'commute:stale-shell'

/** Trim once per this many writes; listing the keys is slow. */
const TRIM_INTERVAL = 16
let putsSinceTrim = 0

const isDevPath = pathname =>
  pathname.includes('__vite') || pathname.startsWith('/@id/__x00__virtual:react-router')

const HTML_CONTENT_TYPE = /^\s*text\/html/i
const NON_HTML_DESTINATIONS = new Set(['script', 'style', 'worker', 'sharedworker', 'manifest'])
const NON_HTML_EXTENSION = /\.(?:js|mjs|css|json|map|webp|svg|png|woff2?)$/i

const expectsNonHtml = (request, url) =>
  NON_HTML_DESTINATIONS.has(request.destination) || NON_HTML_EXTENSION.test(url.pathname)

/** HTML answered for a missing asset. Never cache or return it, or the app can't start. */
const isSpaFallbackPoison = (request, url, response) =>
  expectsNonHtml(request, url)
  && HTML_CONTENT_TYPE.test(response.headers.get('content-type') || '')

/** From the origin, and what was asked for. Check before every put. */
const isCacheable = (request, url, response) =>
  response.ok && !isSpaFallbackPoison(request, url, response)

/** Cache and sometimes trim. A failed write must never break the response. */
const cachePut = async (cacheName, request, response, maxEntries) => {
  try {
    const cache = await caches.open(cacheName)
    await cache.put(request, response)
    putsSinceTrim++
    if (putsSinceTrim >= TRIM_INTERVAL) {
      putsSinceTrim = 0
      await trimCache(cacheName, maxEntries)
    }
  } catch (err) {
    console.warn('[sw] cache write failed:', err)
  }
}

/** The page asked for a chunk that is gone. Drop the cached shell and tell the page. */
const notifyStaleShell = async () => {
  try {
    await caches.delete(SHELL_CACHE)
    const windows = await self.clients.matchAll({ type: 'window' })
    for (const client of windows) client.postMessage({ type: STALE_SHELL_MESSAGE })
  } catch (err) {
    console.warn('[sw] stale-shell notification failed:', err)
  }
}

/**
 * Fetch and store tiles, all or nothing. Never use addAll; it reads stale tiles from the HTTP
 * cache. Keep both `?v=` and `cache: 'reload'`.
 */
const precacheTiles = async (cache, urls) => {
  const fetched = await Promise.all(urls.map(async (url) => {
    const response = await fetch(versionedTileUrl(url), { cache: 'reload' })
    if (!response.ok) throw new TypeError(`pre-cache failed for ${url} (${response.status})`)
    return [url, response]
  }))
  // Under the bare path, one at a time.
  for (const [url, response] of fetched) await cache.put(url, response)
}

// Pre-cache the map's tiles.
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    try {
      // Only what is missing, so a reinstall is cheap.
      const cached = await cache.keys()
      const present = new Set(cached.map(req => new URL(req.url).pathname))
      const missing = MAP_PRECACHE_URLS.filter(url => !present.has(url))
      if (missing.length > 0) await precacheTiles(cache, missing)
    } catch (err) {
      // Never block the install; tiles are also cached on use.
      console.warn('[sw] map pre-cache failed (continuing):', err)
    }
    await self.skipWaiting()
  })())
})

/** Oldest first. A rewritten entry counts as new. */
const trimCache = async (cacheName, maxEntries) => {
  const cache = await caches.open(cacheName)
  const keys = await cache.keys()
  if (keys.length <= maxEntries) return
  const excess = keys.slice(0, keys.length - maxEntries)
  await Promise.all(excess.map(request => cache.delete(request)))
}

// Clear old caches and take over.
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Drop caches this version doesn't know.
    const managed = [CACHE_NAME, SHELL_CACHE, ASSET_CACHE, API_CACHE]
    const keys = await caches.keys()
    await Promise.all(keys.filter(k => !managed.includes(k)).map(k => caches.delete(k)))

    await trimCache(SHELL_CACHE, MAX_SHELL_ENTRIES)
    await trimCache(ASSET_CACHE, MAX_ASSET_ENTRIES)
    await trimCache(API_CACHE, MAX_API_ENTRIES)

    await self.clients.claim()
  })())
})

/** For tiles, which never change within CACHE_NAME. */
const cacheFirst = async (request) => {
  const cache = await caches.open(CACHE_NAME)
  // `ignoreSearch`, since entries are stored without `?v=`.
  const cached = await cache.match(request, { ignoreSearch: true })
  if (cached) return cached
  try {
    // Always the worker's own version, and past the HTTP cache, or a stale tile comes back.
    const response = await fetch(versionedTileUrl(new URL(request.url).pathname), { cache: 'reload' })
    // Under the bare path, one entry per asset.
    if (response.ok) {
      cache.put(new URL(request.url).pathname, response.clone()).catch(() => {})
    }
    return response
  } catch (err) {
    // Fail now, so the renderer's error path runs.
    return new Response('', { status: 504, statusText: 'tile unavailable offline' })
  }
}

/** For /assets/*, whose names are hashed. */
const assetCacheFirst = async (event, cacheName, maxEntries) => {
  const request = event.request
  const url = new URL(request.url)
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)
  // A cached entry can be HTML from a deploy in progress. Drop it and fetch again.
  if (cached && isSpaFallbackPoison(request, url, cached)) {
    await cache.delete(request)
  } else if (cached) {
    return cached
  }

  try {
    const response = await fetch(request)

    // The page is from an older deploy.
    if (response.status === 404 || isSpaFallbackPoison(request, url, response)) {
      event.waitUntil(notifyStaleShell())
      // Never return the HTML. A 504 tells the watchdog.
      return new Response('', { status: 504, statusText: 'stale asset' })
    }

    if (isCacheable(request, url, response)) {
      event.waitUntil(cachePut(cacheName, request, response.clone(), maxEntries))
    }
    return response
  } catch (err) {
    return new Response('', { status: 504, statusText: 'asset unavailable offline' })
  }
}

/** For /img/*, whose names aren't hashed: serve the copy, refresh behind it. */
const imageStaleWhileRevalidate = async (event, cacheName, maxEntries) => {
  const request = event.request
  const url = new URL(request.url)
  const cache = await caches.open(cacheName)
  const cached = await cache.match(request)

  const refresh = fetch(request).then((response) => {
    if (isCacheable(request, url, response)) {
      event.waitUntil(cachePut(cacheName, request, response.clone(), maxEntries))
    }
    return response
  })

  if (cached) {
    event.waitUntil(refresh.catch(() => {}))
    return cached
  }
  try {
    return await refresh
  } catch (err) {
    return new Response('', { status: 504, statusText: 'image unavailable offline' })
  }
}

/** Race the network against a timer, then the cache. Never resolve to undefined. */
const raceNetworkAgainstCache = async (request, network, cacheName, timeoutMs, fallbackUrl) => {
  const cache = await caches.open(cacheName)

  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(undefined), timeoutMs)
  })

  try {
    /** Any answer from the network wins, errors too. */
    const winner = await Promise.race([network.then(response => response), timeout])
    if (winner) return winner

    // A cached shell may point to missing chunks and loop. Give the network a second chance first.
    const cached = await cache.match(request)
    if (cached) {
      const graced = await Promise.race([
        network.then(response => response, () => null),
        new Promise(resolve => setTimeout(() => resolve(null), NAVIGATION_GRACE_MS))
      ])
      return graced || cached
    }
    // Nothing cached, so keep waiting.
    return await network
  } catch (err) {
    const cached = await cache.match(request)
    if (cached) return cached
    if (fallbackUrl) {
      const shell = await cache.match(fallbackUrl)
      if (shell) return shell
    }
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title>'
      + '<p>Kamu sedang offline dan halaman ini belum tersimpan.</p>',
      { status: 503, headers: { 'content-type': 'text/html; charset=utf-8' } }
    )
  } finally {
    clearTimeout(timer)
  }
}

/** Network first. Never make this async; waitUntil must be called at once. */
const networkFirst = (event, cacheName, maxEntries, timeoutMs, fallbackUrl) => {
  const request = event.request
  const url = new URL(request.url)
  // Never pass an init here; it breaks navigations.
  const network = fetch(request)

  event.waitUntil(network
    .then(async (response) => {
      if (isCacheable(request, url, response)) {
        await cachePut(cacheName, request, response.clone(), maxEntries)
      }
    })
    .catch(() => { /* offline, so the cache answers */ }))

  return raceNetworkAgainstCache(request, network, cacheName, timeoutMs, fallbackUrl)
}

/**
 * For API data: the copy within API_TTL_MS, refreshed behind it, then the network. A stale copy
 * beats an error.
 */
const stampCachedAt = async (response) => {
  const headers = new Headers(response.headers)
  headers.set(CACHED_AT_HEADER, String(Date.now()))
  // Buffered; these are small.
  const body = await response.clone().arrayBuffer()
  return new Response(body, { status: response.status, statusText: response.statusText, headers })
}

const isWithinTtl = response =>
  Date.now() - Number(response.headers.get(CACHED_AT_HEADER) || 0) <= API_TTL_MS

const apiStaleWhileRevalidate = (event) => {
  const request = event.request
  const url = new URL(request.url)
  const network = fetch(request)

  event.waitUntil(network
    .then(async (response) => {
      if (!isCacheable(request, url, response)) return
      await cachePut(API_CACHE, request, await stampCachedAt(response), MAX_API_ENTRIES)
    })
    .catch(() => { /* offline, so the stale copy answers */ }))

  return (async () => {
    const cache = await caches.open(API_CACHE)
    const cached = await cache.match(request)
    if (cached && isWithinTtl(cached)) return cached
    try {
      return await network
    } catch (err) {
      // Old data beats none.
      if (cached) return cached
      return new Response('', { status: 504, statusText: 'api unavailable offline' })
    }
  })()
}

// Most specific first. Anything else goes to the network untouched.
self.addEventListener('fetch', (event) => {
  const request = event.request

  // Never touch anything but GET.
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // A production worker can still control localhost.
  if (isDevPath(url.pathname)) return

  // Pages: network first, since a cached shell points to old assets.
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(event, SHELL_CACHE, MAX_SHELL_ENTRIES, NAVIGATION_TIMEOUT_MS, '/'))
    return
  }

  const sameOrigin = url.hostname === self.location.hostname

  // Tiles, before any rule that sees `?v=`.
  if (sameOrigin && IMMUTABLE_MAP_ASSETS.has(url.pathname)) {
    event.respondWith(cacheFirst(event.request))
    return
  }

  // Everything Vite hashes.
  if (sameOrigin && url.pathname.startsWith('/assets/')) {
    event.respondWith(assetCacheFirst(event, ASSET_CACHE, MAX_ASSET_ENTRIES))
    return
  }

  // Network first, but cached for offline.
  if (sameOrigin && url.pathname === TILE_MANIFEST_PATH) {
    event.respondWith(networkFirst(event, SHELL_CACHE, MAX_SHELL_ENTRIES, MANIFEST_TIMEOUT_MS))
    return
  }

  if (url.hostname === API_HOSTNAME) {
    event.respondWith(apiStaleWhileRevalidate(event))
    return
  }

  // Illustrations, refreshed behind the copy.
  if (sameOrigin && url.pathname.startsWith('/img/')) {
    event.respondWith(imageStaleWhileRevalidate(event, ASSET_CACHE, MAX_ASSET_ENTRIES))
    return
  }

  // The rest is untouched.
})
