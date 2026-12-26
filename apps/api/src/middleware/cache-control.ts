import { createMiddleware } from 'hono/factory'
import { parseDay } from '../utils/service-days'

// Cache-Control and ETag for the public API. Workers Cache reads `s-maxage`, keyed on path and
// query; Origin is ignored.

/** Seconds, by how often the data can change. */
export const MAX_AGE = {
  // Compiled into the worker.
  STATIC: 86_400,
  // Changes when an importer runs.
  TOPOLOGY: 3_600,
  // Shorter, since a stale board hurts more than a stale name.
  TIMETABLE: 1_800,
  // Short, since fares change at the peak boundary.
  FARE: 600
} as const

/** FNV-1a over the body, hex. */
function etagFor(body: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < body.length; i++) {
    hash ^= body.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `W/"${hash.toString(16)}"`
}

/** Detect local dev by URL, never by a var: wrangler.toml vars ship to production. */
function isLocalDev(url: string): boolean {
  let hostname: string
  try {
    hostname = new URL(url).hostname
  } catch {
    return false
  }
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
}

/** Edge lifetime of an answer about an implied "today", in seconds. */
const IMPLICIT_DAY_S_MAXAGE = 300

interface CacheOptions {
  /** False when the answer depends on the moment asked. Never cached at the edge. */
  shared?: boolean
  /** The body follows `?day=`, so never cache it past midnight. */
  dayScoped?: boolean
}

/** Default to `no-store`; Workers Cache keeps responses without a header. */
export function noStoreByDefault() {
  return createMiddleware(async (c, next) => {
    await next()
    if (!c.res.headers.has('Cache-Control')) c.res.headers.set('Cache-Control', 'no-store')
  })
}

/** Set `Cache-Control` and an `ETag`, and answer matches with a 304. Skips errors and localhost. */
export function cacheControl(maxAge: number, { shared = true, dayScoped = false }: CacheOptions = {}) {
  return createMiddleware(async (c, next) => {
    await next()

    if (c.res.status !== 200) return
    // A more specific registration already decided; it finishes first.
    if (c.res.headers.has('Cache-Control')) return

    if (isLocalDev(c.req.url)) {
      c.res.headers.set('Cache-Control', 'no-store')
      return
    }

    const sMaxAge = dayScoped && parseDay(c.req.query('day')) === null
      ? Math.min(maxAge, IMPLICIT_DAY_S_MAXAGE)
      : maxAge
    c.res.headers.set('Cache-Control', shared
      ? `public, max-age=${maxAge}, s-maxage=${sMaxAge}`
      : `private, max-age=${maxAge}`)

    // Safe to read: every body is already in memory.
    const body = await c.res.clone().text()
    const etag = etagFor(body)
    c.res.headers.set('ETag', etag)

    // Send the validators, so the client can extend its copy.
    if (c.req.header('If-None-Match') === etag) {
      c.res = new Response(null, {
        status: 304,
        headers: {
          'Cache-Control': c.res.headers.get('Cache-Control')!,
          'ETag': etag
        }
      })
    }
  })
}
