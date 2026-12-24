import { beforeEach, describe, expect, it } from 'vitest'
import {
  API_ORIGIN,
  createHarness,
  createRequest,
  html,
  json,
  navigationRequest,
  ORIGIN,
  script,
  type FetchDispatch,
  type Harness
} from './service-worker-harness'

// The worker's own timers are injected fakes, so this only flushes microtasks —
// it lets an in-flight handler reach its next await before a test fires the
// fake clock or asserts on a background write.
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  // An unobserved rejection here would fail the run before the worker's own
  // catch has had a chance to handle it.
  promise.catch(() => {})
  return { promise, resolve, reject }
}

// Every intercepted request must come back as a real Response. respondWith(undefined)
// is a hard network error, and the old handler produced one whenever both cache
// and network failed.
async function expectResponse(dispatch: FetchDispatch): Promise<Response> {
  expect(dispatch.respondWithCalled).toBe(true)
  const response = await dispatch.response
  expect(typeof response?.status).toBe('number')
  return response as Response
}

function stampedApiResponse(body: unknown, ageMs: number): Response {
  return new Response(JSON.stringify(body), {
    headers: {
      'content-type': 'application/json',
      'x-sw-cached-at': String(Date.now() - ageMs)
    }
  })
}

let harness: Harness

beforeEach(() => {
  harness = createHarness()
})

describe('navigations', () => {
  // The reported bug, pinned. A cached index.html points at /assets/<oldhash>
  // files that stop existing the moment a new deploy lands, so preferring it
  // over the network is what strands hydration on the splash.
  it('never prefers a stale cached shell over the network', async () => {
    await harness.seed('commute-shell-v1', '/', html('<html>OLD SHELL</html>'))
    harness.route('/', () => html('<html>FRESH SHELL</html>'))

    const dispatch = harness.dispatchFetch(navigationRequest('/'))
    const response = await expectResponse(dispatch)

    expect(await response.text()).toContain('FRESH SHELL')
  })

  it('stores the fresh shell for offline use', async () => {
    harness.route('/', () => html('<html>FRESH SHELL</html>'))

    const dispatch = harness.dispatchFetch(navigationRequest('/'))
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(await harness.cached('commute-shell-v1')).toEqual([`${ORIGIN}/`])
  })

  it('falls back to the cached shell when the network fails', async () => {
    await harness.seed('commute-shell-v1', '/', html('<html>OLD SHELL</html>'))
    harness.route('/', () => {
      throw new TypeError('Failed to fetch')
    })

    const response = await expectResponse(harness.dispatchFetch(navigationRequest('/')))

    expect(await response.text()).toContain('OLD SHELL')
  })

  it('falls back to the cached root shell for an uncached sub-route', async () => {
    await harness.seed('commute-shell-v1', '/', html('<html>ROOT SHELL</html>'))
    harness.route('/settings/about', () => {
      throw new TypeError('Failed to fetch')
    })

    const response = await expectResponse(
      harness.dispatchFetch(navigationRequest('/settings/about'))
    )

    expect(await response.text()).toContain('ROOT SHELL')
  })

  it('returns an offline document rather than undefined when nothing is cached', async () => {
    harness.route('/', () => {
      throw new TypeError('Failed to fetch')
    })

    const response = await expectResponse(harness.dispatchFetch(navigationRequest('/')))

    expect(response.status).toBe(503)
    expect(await response.text()).toContain('offline')
  })

  it('serves the cached shell once the network times out', async () => {
    const network = deferred<Response>()
    await harness.seed('commute-shell-v1', '/', html('<html>OLD SHELL</html>'))
    harness.route('/', () => network.promise)

    const dispatch = harness.dispatchFetch(navigationRequest('/'))
    await flush()
    expect(harness.clock.pending()).toEqual([3000])
    harness.clock.fireAll()

    // The navigation timeout no longer settles the race on its own: a cached
    // shell is only served after the network has also had its grace window,
    // because serving a stale shell is what loops the app after a deploy.
    await flush()
    expect(harness.clock.pending()).toEqual([2000])
    harness.clock.fireAll()

    const response = await expectResponse(dispatch)
    expect(await response.text()).toContain('OLD SHELL')
  })

  // The reload loop, pinned. The timeout fallback cannot tell "the network is
  // slow" from "the network is fine but the tile pre-cache is saturating it",
  // and in the second case the cached shell it serves is guaranteed toxic after
  // a deploy: its chunks are gone, the SW 504s them, React Router reloads, and
  // the next navigation races again. Observed in production as ~65 main-frame
  // navigations in 8s, alternating between the new and the previous build.
  //
  // So a timeout must not resolve the race on its own. Once the network does
  // answer, its shell is authoritative and must win.
  it('prefers the network shell even when the timeout fired first', async () => {
    const network = deferred<Response>()
    await harness.seed('commute-shell-v1', '/', html('<html>OLD SHELL</html>'))
    harness.route('/', () => network.promise)

    const dispatch = harness.dispatchFetch(navigationRequest('/'))
    await flush()
    // The navigation timeout fires and the cached shell is right there...
    expect(harness.clock.pending()).toEqual([3000])
    harness.clock.fireAll()
    await flush()
    // ...but the network answers inside the grace window, so it still wins.
    network.resolve(html('<html>FRESH SHELL</html>'))

    const response = await expectResponse(dispatch)
    expect(await response.text()).toContain('FRESH SHELL')
  })

  it('keeps waiting on the network when the timeout fires with nothing cached', async () => {
    const network = deferred<Response>()
    harness.route('/', () => network.promise)

    const dispatch = harness.dispatchFetch(navigationRequest('/'))
    await flush()
    harness.clock.fireAll()
    await flush()
    network.resolve(html('<html>LATE SHELL</html>'))

    const response = await expectResponse(dispatch)
    expect(await response.text()).toContain('LATE SHELL')
  })

  it('treats a server error as authoritative rather than falling back', async () => {
    await harness.seed('commute-shell-v1', '/', html('<html>OLD SHELL</html>'))
    harness.route('/', () => html('boom', 500))

    const response = await expectResponse(harness.dispatchFetch(navigationRequest('/')))

    expect(response.status).toBe(500)
  })
})

describe('hashed build assets', () => {
  // The other half of the reported bug: Cloudflare Pages' SPA fallback answers a
  // missing chunk with 200 text/html, which fails the module MIME check and
  // leaves the shell's bare import() rejecting into nothing.
  it('rejects an HTML response for a script request and never caches it', async () => {
    await harness.seed('commute-shell-v1', '/', html('<html>STALE SHELL</html>'))
    harness.route('/assets/root-OLDHASH.js', () => html('<html>spa fallback</html>'))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/root-OLDHASH.js', { destination: 'script' })
    )
    const response = await expectResponse(dispatch)
    await dispatch.drain()

    expect(response.status).toBe(504)
    expect(await harness.cached('commute-assets-v1')).toEqual([])
    // The stale shell that asked for this chunk is evicted, so the next
    // navigation cannot re-serve it.
    expect(harness.caches.stores.has('commute-shell-v1')).toBe(false)
    expect(harness.clients).toEqual([])
  })

  it('notifies open windows that the shell is stale', async () => {
    const messages: unknown[] = []
    harness.clients.push({ messages, postMessage: (m: unknown) => messages.push(m) } as never)
    harness.route('/assets/root-OLDHASH.js', () => html('<html>spa fallback</html>'))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/root-OLDHASH.js', { destination: 'script' })
    )
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(messages).toEqual([{ type: 'commute:stale-shell' }])
  })

  it('treats an outright 404 the same way', async () => {
    harness.route('/assets/root-OLDHASH.js', () => new Response('', { status: 404 }))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/root-OLDHASH.js', { destination: 'script' })
    )
    const response = await expectResponse(dispatch)
    await dispatch.drain()

    expect(response.status).toBe(504)
    expect(await harness.cached('commute-assets-v1')).toEqual([])
  })

  it('serves a cached chunk without touching the network', async () => {
    await harness.seed('commute-assets-v1', '/assets/root-ABC12345.js', script('cached chunk'))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/root-ABC12345.js', { destination: 'script' })
    )
    const response = await expectResponse(dispatch)

    expect(await response.text()).toBe('cached chunk')
    expect(harness.calls).toHaveLength(0)
  })

  // A cache hit is normally authoritative — a content-hashed URL can't change
  // meaning. But CacheStorage can already hold HTML under a module URL: while a
  // deploy was mid-flight the edge served the SPA fallback with `immutable`, and
  // this worker cached whatever it got. Once that entry exists the cache-first
  // path returns it forever, so fixing the origin (or purging the edge) changes
  // nothing and the app can only be recovered by clearing site data by hand.
  //
  // It also fails silently: the page gets a cached 200, not a 504, so the boot
  // watchdog sees no evidence and falls through to its bare timeout — the
  // "Lama banget ya?" panel rather than an actual recovery.
  it('does not serve poisoned HTML from the asset cache', async () => {
    await harness.seed('commute-assets-v1', '/assets/root-ABC12345.js', html('<html>SPA FALLBACK</html>'))
    harness.route('/assets/root-ABC12345.js', () => script('real chunk'))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/root-ABC12345.js', { destination: 'script' })
    )
    const response = await expectResponse(dispatch)

    expect(await response.text()).toBe('real chunk')
  })

  it('evicts a poisoned asset entry rather than leaving it to be re-served', async () => {
    await harness.seed('commute-assets-v1', '/assets/root-ABC12345.js', html('<html>SPA FALLBACK</html>'))
    harness.route('/assets/root-ABC12345.js', () => script('real chunk'))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/root-ABC12345.js', { destination: 'script' })
    )
    await expectResponse(dispatch)
    await dispatch.drain()

    const store = await harness.caches.open('commute-assets-v1')
    const stored = await store.match(`${ORIGIN}/assets/root-ABC12345.js`)
    expect(await stored?.text()).toBe('real chunk')
  })

  it('fetches a chunk without a cache-buster and caches it', async () => {
    harness.route('/assets/root-ABC12345.js', () => script('fresh chunk'))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/root-ABC12345.js', { destination: 'script' })
    )
    await expectResponse(dispatch)
    await dispatch.drain()

    // The old handler appended ?cache-bust=<now> and fetched with
    // cache: 'no-store', which defeated the `immutable` header in _headers and
    // re-downloaded the whole bundle on every load.
    expect(harness.calls).toHaveLength(1)
    expect(harness.calls[0].url).not.toContain('cache-bust')
    expect(harness.calls[0].init).toBeUndefined()
    expect(await harness.cached('commute-assets-v1'))
      .toEqual([`${ORIGIN}/assets/root-ABC12345.js`])
  })

  it('caches hashed JSON, not just scripts', async () => {
    harness.route('/assets/points-rO0fVCwS.json', () => json({ points: [] }))

    const dispatch = harness.dispatchFetch(createRequest('/assets/points-rO0fVCwS.json'))
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(await harness.cached('commute-assets-v1'))
      .toEqual([`${ORIGIN}/assets/points-rO0fVCwS.json`])
  })

  it('caches the map renderer worker bundle', async () => {
    harness.route('/assets/map-renderer-worker-XY12345Z.js', () => script('worker'))

    const dispatch = harness.dispatchFetch(
      createRequest('/assets/map-renderer-worker-XY12345Z.js', { destination: 'worker' })
    )
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(await harness.cached('commute-assets-v1'))
      .toEqual([`${ORIGIN}/assets/map-renderer-worker-XY12345Z.js`])
  })

  it('returns a clean 504 for a chunk when offline and uncached', async () => {
    harness.route('/assets/root-ABC12345.js', () => {
      throw new TypeError('Failed to fetch')
    })

    const response = await expectResponse(
      harness.dispatchFetch(createRequest('/assets/root-ABC12345.js', { destination: 'script' }))
    )

    expect(response.status).toBe(504)
  })
})

describe('map tiles', () => {
  it('ignores the ?v= build stamp when matching', async () => {
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/tile-0-0@2x.webp', new Response('cached tile'))

    const dispatch = harness.dispatchFetch(
      createRequest(`/maps/fdtj/tile-0-0@2x.webp?v=${harness.names.TILE_BUILD}`, { destination: 'image' })
    )
    const response = await expectResponse(dispatch)

    expect(await response.text()).toBe('cached tile')
    expect(harness.calls).toHaveLength(0)
  })

  it('keeps dark tiles in their own cache, under their own build', async () => {
    harness.route(/\/maps\/fdtj\//, () => new Response('dark tile'))

    const dispatch = harness.dispatchFetch(
      createRequest('/maps/fdtj/dark/tile-1-2@1x.webp?v=0ldbu1ld', { destination: 'image' })
    )
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(harness.calls[0].url).toBe(`${ORIGIN}/maps/fdtj/dark/tile-1-2@1x.webp?v=${harness.names.DARK_TILE_BUILD}`)
    expect(await harness.cached(harness.names.DARK_CACHE)).toHaveLength(1)
    expect(await harness.cached(harness.names.CACHE_NAME)).toEqual([])
  })

  // A page holding a stale manifest.json stamps its requests with an old build.
  // The worker must not forward that stamp: its own TILE_BUILD is the one that
  // named the cache, and an old `?v=` could be answered from the year-long
  // `immutable` HTTP entry the whole scheme exists to route around.
  it('re-stamps a request carrying a stale build on a cache miss', async () => {
    harness.route(/\/maps\/fdtj\//, () => new Response('tile'))

    const dispatch = harness.dispatchFetch(
      createRequest('/maps/fdtj/tile-1-2@1x.webp?v=0ldbu1ld', { destination: 'image' })
    )
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(harness.calls).toEqual([{
      url: `${ORIGIN}/maps/fdtj/tile-1-2@1x.webp?v=${harness.names.TILE_BUILD}`,
      init: { cache: 'reload' }
    }])
  })

  it('routes the tile manifest to the shell cache, not the tile cache', async () => {
    harness.route('/maps/fdtj/manifest.json', () => json({ build: 'abc123' }))

    const dispatch = harness.dispatchFetch(createRequest('/maps/fdtj/manifest.json'))
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(await harness.cached('commute-shell-v1'))
      .toEqual([`${ORIGIN}/maps/fdtj/manifest.json`])
    expect(await harness.cached(harness.names.CACHE_NAME)).toEqual([])
  })
})

describe('api', () => {
  const stationUrl = `${API_ORIGIN}/stations/KCI/BOO`

  it('serves a cached payload that is still within its TTL', async () => {
    await harness.seed('commute-api-v1', stationUrl, stampedApiResponse({ name: 'cached' }, 60_000))
    harness.route(stationUrl, () => json({ name: 'network' }))

    const response = await expectResponse(harness.dispatchFetch(createRequest(stationUrl)))

    expect(await response.json()).toEqual({ name: 'cached' })
  })

  it('revalidates in the background and stamps what it stores', async () => {
    await harness.seed('commute-api-v1', stationUrl, stampedApiResponse({ name: 'cached' }, 60_000))
    harness.route(stationUrl, () => json({ name: 'network' }))

    const dispatch = harness.dispatchFetch(createRequest(stationUrl))
    await expectResponse(dispatch)
    await dispatch.drain()

    const store = await harness.caches.open('commute-api-v1')
    const stored = await store.match(stationUrl)
    expect(await stored?.json()).toEqual({ name: 'network' })
    expect(stored?.headers.get('x-sw-cached-at')).toMatch(/^\d+$/)
  })

  it('goes to the network once the cached payload is past its TTL', async () => {
    const twoHours = 2 * 60 * 60 * 1000
    await harness.seed('commute-api-v1', stationUrl, stampedApiResponse({ name: 'stale' }, twoHours))
    harness.route(stationUrl, () => json({ name: 'network' }))

    const response = await expectResponse(harness.dispatchFetch(createRequest(stationUrl)))

    expect(await response.json()).toEqual({ name: 'network' })
  })

  it('serves an expired payload rather than nothing when the network is gone', async () => {
    const twoHours = 2 * 60 * 60 * 1000
    await harness.seed('commute-api-v1', stationUrl, stampedApiResponse({ name: 'stale' }, twoHours))
    harness.route(stationUrl, () => {
      throw new TypeError('Failed to fetch')
    })

    const response = await expectResponse(harness.dispatchFetch(createRequest(stationUrl)))

    expect(await response.json()).toEqual({ name: 'stale' })
  })

  it('treats an unstamped legacy entry as expired', async () => {
    await harness.seed('commute-api-v1', stationUrl, json({ name: 'legacy' }))
    harness.route(stationUrl, () => json({ name: 'network' }))

    const response = await expectResponse(harness.dispatchFetch(createRequest(stationUrl)))

    expect(await response.json()).toEqual({ name: 'network' })
  })
})

describe('requests the worker must not touch', () => {
  it('ignores non-GET requests', () => {
    const dispatch = harness.dispatchFetch(
      createRequest(`${API_ORIGIN}/stations`, { method: 'POST' })
    )
    expect(dispatch.respondWithCalled).toBe(false)
  })

  it('ignores vite and react-router dev paths', () => {
    expect(harness.dispatchFetch(createRequest('/__vite_ping')).respondWithCalled).toBe(false)
    expect(
      harness.dispatchFetch(createRequest('/@id/__x00__virtual:react-router/server-build'))
        .respondWithCalled
    ).toBe(false)
  })

  it('ignores the opaque Google Fonts stylesheet', () => {
    const dispatch = harness.dispatchFetch(
      createRequest('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans')
    )
    expect(dispatch.respondWithCalled).toBe(false)
  })

  it('ignores unrelated cross-origin requests', () => {
    expect(
      harness.dispatchFetch(createRequest('https://example.com/tracker.js')).respondWithCalled
    ).toBe(false)
  })

  it('ignores same-origin files outside the managed paths', () => {
    expect(harness.dispatchFetch(createRequest('/manifest.json')).respondWithCalled).toBe(false)
  })

  it('caches an in-app illustration on first fetch', async () => {
    harness.route('/img/station.webp', () => new Response('fresh art', { headers: { 'content-type': 'image/webp' } }))

    const dispatch = harness.dispatchFetch(createRequest('/img/station.webp', { destination: 'image' }))
    const response = await expectResponse(dispatch)
    await dispatch.drain()

    expect(await response.text()).toBe('fresh art')
    expect(await harness.cached('commute-assets-v1')).toEqual([`${ORIGIN}/img/station.webp`])
  })

  it('serves a cached illustration immediately and revalidates behind it', async () => {
    await harness.seed('commute-assets-v1', '/img/station.webp', new Response('stale art', { headers: { 'content-type': 'image/webp' } }))
    harness.route('/img/station.webp', () => new Response('fresh art', { headers: { 'content-type': 'image/webp' } }))

    const dispatch = harness.dispatchFetch(createRequest('/img/station.webp', { destination: 'image' }))
    const response = await expectResponse(dispatch)
    await dispatch.drain()

    // Stale copy answers the page; the background refresh replaces it — these
    // URLs aren't content-hashed, so cache-first-forever would pin an edited
    // image indefinitely.
    expect(await response.text()).toBe('stale art')
    expect(harness.calls).toHaveLength(1)
    const store = await harness.caches.open('commute-assets-v1')
    const refreshed = await store.match(`${ORIGIN}/img/station.webp`)
    expect(await refreshed?.text()).toBe('fresh art')
  })

  it('serves a cached illustration when offline', async () => {
    await harness.seed('commute-assets-v1', '/img/station.webp', new Response('cached art', { headers: { 'content-type': 'image/webp' } }))
    harness.route('/img/station.webp', () => {
      throw new TypeError('Failed to fetch')
    })

    const dispatch = harness.dispatchFetch(createRequest('/img/station.webp', { destination: 'image' }))
    const response = await expectResponse(dispatch)
    await dispatch.drain()

    expect(await response.text()).toBe('cached art')
  })

  it('still caches Google Fonts woff2 files', async () => {
    const fontUrl = 'https://fonts.gstatic.com/s/plusjakartasans/v8/abc.woff2'
    harness.route(fontUrl, () => new Response('font', { headers: { 'content-type': 'font/woff2' } }))

    const dispatch = harness.dispatchFetch(createRequest(fontUrl, { destination: 'font' }))
    await expectResponse(dispatch)
    await dispatch.drain()

    expect(await harness.cached('commute-assets-v1')).toEqual([fontUrl])
  })
})

describe('lifecycle', () => {
  // The bug this whole scheme exists to prevent, in one assertion.
  //
  // public/_headers serves the tiles `immutable, max-age=31536000`, so the
  // browser's HTTP disk cache holds them for a year under their *unversioned*
  // URL. DevTools "Clear site data" wipes CacheStorage and unregisters the
  // worker but leaves that disk cache intact — so install ran again, refilled
  // CacheStorage straight out of the year-old disk entries, and cacheFirst's
  // ignoreSearch then served those bytes to every `?v=` request. The tile
  // resurrected itself, and only "Empty cache and hard reload" broke the loop.
  //
  // The responder below stands in for that disk cache: it yields the stale copy
  // to anything that could have been answered from it, and fresh bytes only to
  // a request that defeats it on both axes.
  it('pre-caches past a warm HTTP disk cache holding stale tiles', async () => {
    const servedFromDiskCache = (url: string, init?: RequestInit) =>
      init?.cache !== 'reload' || !url.includes('?v=')
    harness.route(/\/maps\/fdtj\//, (url, init) =>
      new Response(servedFromDiskCache(url, init) ? 'STALE' : 'fresh'))

    await harness.dispatchInstall()

    const tiles = await harness.caches.open(harness.names.CACHE_NAME)
    const cached = await tiles.match('/maps/fdtj/tile-0-0@2x.webp')
    expect(await cached?.text()).toBe('fresh')
  })

  it('pre-caches the tile set on a fresh install', async () => {
    harness.route(/\/maps\/fdtj\//, () => new Response('tile'))

    await harness.dispatchInstall()

    expect(await harness.cached(harness.names.CACHE_NAME)).toHaveLength(193)
    expect(harness.skipWaitingCalls).toBe(1)
  })

  it('pre-caches versioned URLs with reload, but keys them bare', async () => {
    harness.route(/\/maps\/fdtj\//, () => new Response('tile'))

    await harness.dispatchInstall()

    const stamped = `?v=${harness.names.TILE_BUILD}`
    expect(harness.calls.every(call => call.url.endsWith(stamped))).toBe(true)
    expect(harness.calls.every(call => call.init?.cache === 'reload')).toBe(true)
    // Bare keys are what makes the ignoreSearch lookup in cacheFirst and the
    // IMMUTABLE_MAP_ASSETS sweep in activate agree on one entry per asset.
    const keys = await harness.cached(harness.names.CACHE_NAME)
    expect(keys.some(key => key.includes('?'))).toBe(false)
  })

  // Stops anyone "simplifying" precacheTiles into a put-as-you-go loop: a
  // half-filled cache looks complete to the `missing` diff and never heals,
  // because install's catch swallows the error and lets the worker activate.
  it('commits nothing when a single tile fails to fetch', async () => {
    harness.route(/\/maps\/fdtj\//, () => new Response('tile'))
    harness.route('/maps/fdtj/tile-4-2@1x.webp', () => new Response('nope', { status: 404 }))

    await harness.dispatchInstall()

    expect(await harness.cached(harness.names.CACHE_NAME)).toEqual([])
    expect(harness.warnings).toHaveLength(1)
    expect(harness.skipWaitingCalls).toBe(1)
  })

  it('fetches only the gap when the tile set is partly cached', async () => {
    harness.route(/\/maps\/fdtj\//, () => new Response('tile'))
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/preview.webp', new Response('have'))
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/tile-0-0@1x.webp', new Response('have'))
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/tile-7-7@2x.webp', new Response('have'))

    await harness.dispatchInstall()

    expect(harness.calls).toHaveLength(190)
    expect(await harness.cached(harness.names.CACHE_NAME)).toHaveLength(193)
  })

  // The boot watchdog recovers by unregistering the worker, which forces a
  // reinstall. cache.addAll always hits the network, so without this filter that
  // recovery would cost a ~9 MB re-download and be worse than the failure.
  it('re-downloads nothing when the tiles are already cached', async () => {
    harness.route(/\/maps\/fdtj\//, () => new Response('tile'))
    await harness.dispatchInstall()
    const afterFirstInstall = harness.calls.length

    await harness.dispatchInstall()

    expect(harness.calls).toHaveLength(afterFirstInstall)
    expect(await harness.cached(harness.names.CACHE_NAME)).toHaveLength(193)
  })

  it('prunes the tile cache without evicting the tiles', async () => {
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/preview.webp', new Response('preview'))
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/tile-0-0@2x.webp', new Response('tile'))
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/tile-3-3.svg', new Response('svg'))
    // The intruders the old single-cache scheme swept in.
    await harness.seed(harness.names.CACHE_NAME, '/', html('<html>STALE SHELL</html>'))
    await harness.seed(harness.names.CACHE_NAME, '/assets/root-OLDHASH.js', script('old chunk'))
    await harness.seed(harness.names.CACHE_NAME, '/maps/fdtj/manifest.json', json({ build: 'old' }))

    await harness.dispatchActivate()

    expect(await harness.cached(harness.names.CACHE_NAME)).toEqual([
      `${ORIGIN}/maps/fdtj/preview.webp`,
      `${ORIGIN}/maps/fdtj/tile-0-0@2x.webp`,
      `${ORIGIN}/maps/fdtj/tile-3-3.svg`
    ])
    expect(harness.claimCalls).toBe(1)
  })

  it('deletes caches it does not manage but keeps the ones it does', async () => {
    // A previous generation of the tile cache: same scheme, superseded build.
    // This is how a re-tile's predecessor gets collected now that CACHE_NAME
    // carries the build hash — no hand-written migration, just the sweep.
    const previousGeneration = 'pwa-cache-v5-deadbeef'
    await harness.seed(previousGeneration, '/maps/fdtj/preview.webp', new Response('old gen'))
    await harness.seed('commute-shell-v1', '/', html('<html>shell</html>'))
    await harness.seed('commute-assets-v1', '/assets/root-ABC12345.js', script('chunk'))

    await harness.dispatchActivate()

    expect(harness.caches.stores.has(previousGeneration)).toBe(false)
    expect(await harness.cached('commute-shell-v1')).toHaveLength(1)
    expect(await harness.cached('commute-assets-v1')).toHaveLength(1)
  })

  it('trims the asset cache back to its cap, oldest first', async () => {
    for (let i = 0; i < 180; i++) {
      await harness.seed('commute-assets-v1', `/assets/chunk-${i}.js`, script(`chunk ${i}`))
    }

    await harness.dispatchActivate()

    const remaining = await harness.cached('commute-assets-v1')
    expect(remaining).toHaveLength(160)
    expect(remaining[0]).toBe(`${ORIGIN}/assets/chunk-20.js`)
    expect(remaining.at(-1)).toBe(`${ORIGIN}/assets/chunk-179.js`)
  })
})
