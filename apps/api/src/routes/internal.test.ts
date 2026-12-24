import { describe, expect, it } from 'vitest'

import app from 'app'
import type { Bindings } from 'app'
import { fareCacheKey } from 'routes/fares'
import { tripCacheKey } from 'routes/internal'

/*
 * `/_internal` is not public, but it is as reachable as everything else, and
 * `/_internal/trips` runs findRoutes — more work than the findRoute behind
 * `/fares`. What is tested here is the part that is easy to lose: that the
 * namespace is actually wired to the limiter and the cache headers, and that a
 * trip answer can never be served from a fare's cache entry.
 *
 * The limiter's own behaviour (fail-open, exemptions, per-class keys) is
 * covered in middleware/middleware.test.ts and is not repeated.
 */

const peak = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T08:00:00+07:00') } as const
const offpeak = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T12:00:00+07:00') } as const
const jaklingko = { paymentMethod: 'JAKLINGKO', departureAt: new Date('2026-07-20T08:00:00+07:00') } as const

describe('tripCacheKey', () => {
  it('encodes payment method, service day and departure slot', () => {
    // 2026-07-20 is a Monday, so the service day is WD; 08:00 floors to 0800.
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3')).toBe('trips:KCI-BKS:MRTJ-LBB:STORED_VALUE:WD:0800:v3')
  })

  it('produces distinct keys per payment method and per departure slot', () => {
    const base = tripCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3')
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', jaklingko, 'v3')).not.toBe(base) // method differs
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', offpeak, 'v3')).not.toBe(base) // slot differs
  })

  /*
   * The two endpoints answer the same question with different shapes — one
   * journey against several. Sharing a key would serve a `TripResult` to a
   * caller parsing a `FareResult`, and both stay warm for the same pair at the
   * same time — the app reads /trips while the OG card and shared links still
   * read /fares.
   */
  it('never collides with a fare key for the same arguments', () => {
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3'))
      .not.toBe(fareCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3'))
  })
})

/** Minimal stand-in for the Cloudflare binding, as in middleware.test.ts. */
const limiter = (success: boolean) => ({ limit: async () => ({ success }) })

/*
 * A deployed host, not localhost: cacheControl disables itself on localhost so a
 * developer's browser cannot serve a stale answer over a change they just made,
 * and these tests are about the production headers.
 */
const ORIGIN = 'https://api.commute.shiorilabs.id'

const request = (path: string, env: Partial<Bindings>, init?: RequestInit) =>
  app.fetch(new Request(`${ORIGIN}${path}`, init), env as Bindings)

describe('/_internal/trips', () => {
  /*
   * Reaches the handler's own guard before any binding is touched, so it holds
   * with an empty env. Also the cheapest proof the route is still mounted.
   */
  it('rejects an identical origin and destination', async () => {
    const res = await request('/_internal/trips/KCI-BKS/KCI-BKS', {})
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: { code: 'SAME_STATION' } })
  })

  /*
   * The wiring these tests exist for. Without the `app.use('/_internal/*')`
   * line these two pass a 404 and a null header instead, which is exactly the
   * state the beta switch must not ship into.
   */
  it('is behind the fare limiter', async () => {
    const res = await request('/_internal/trips/KCI-BKS/MRTJ-LBB', { RATE_LIMIT_FARE: limiter(false) })
    expect(res.status).toBe(429)
  })

  it('exempts our own front ends, the embed included', async () => {
    const res = await request('/_internal/trips/KCI-BKS/KCI-BKS', { RATE_LIMIT_FARE: limiter(false) }, {
      headers: { Origin: 'https://transportforjakarta.or.id' }
    })
    // Past the limiter, so the handler's own 404 is what comes back.
    expect(res.status).toBe(404)
  })
})

describe('/_internal/otw', () => {
  it('rejects an identical origin and destination', async () => {
    const res = await request('/_internal/otw/KCI-BKS/KCI-BKS', {})
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: { code: 'SAME_STATION' } })
  })

  it('is behind the fare limiter', async () => {
    const res = await request('/_internal/otw/KCI-BKS/MRTJ-LBB', { RATE_LIMIT_FARE: limiter(false) })
    expect(res.status).toBe(429)
  })
})

/*
 * `/searchables` is shared at the edge while the rest of `/_internal` is private.
 * The full policy per route is in middleware/cache-policy.test.ts.
 */
describe('/_internal cache headers', () => {
  it('carries the fare TTL and an ETag on a 200', async () => {
    const env = { KV: { get: async () => ({ stations: [] }) }, API_VERSION: 'v1' }
    const res = await request('/_internal/searchables', env as unknown as Partial<Bindings>)
    expect(res.status).toBe(200)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=600, s-maxage=600')
    expect(res.headers.get('ETag')).toMatch(/^W\/"[0-9a-f]+"$/)
  })

  it('answers a matching If-None-Match with a 304', async () => {
    const env = { KV: { get: async () => ({ stations: [] }) }, API_VERSION: 'v1' }
    const first = await request('/_internal/searchables', env as unknown as Partial<Bindings>)
    const etag = first.headers.get('ETag')!
    const second = await request('/_internal/searchables', env as unknown as Partial<Bindings>, {
      headers: { 'If-None-Match': etag }
    })
    expect(second.status).toBe(304)
  })
})

describe('/_internal/track-shapes', () => {
  // cacheControl is off on localhost, so name the deployed host (see middleware.test.ts).
  const url = 'https://api.commute.shiorilabs.id/_internal/track-shapes'
  const env = {} as Bindings

  it('serves the prebaked shapes', async () => {
    const res = await app.request(url, {}, env)
    expect(res.status).toBe(200)
    const body = await res.json() as { data: { version: string, shapes: Record<string, string> } }
    expect(body.data.version).toMatch(/^[0-9a-f]{8}$/)
    expect(body.data.shapes['KCI-BPR>KCI-BST']).toBeTypeOf('string')
  })

  /*
   * It sits under `/_internal/*`, whose FARE cache is ten minutes. The shapes
   * only change on a deploy, so the path-specific STATIC registration has to be
   * the one that lands, or every app revalidates six times an hour for nothing.
   */
  it('is cached for a day, not the ten minutes the rest of /_internal gets', async () => {
    const res = await app.request(url, {}, env)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400, s-maxage=86400')
  })

  it('answers a revalidation with a bodyless 304', async () => {
    const etag = (await app.request(url, {}, env)).headers.get('ETag')!
    const res = await app.request(url, { headers: { 'If-None-Match': etag } }, env)
    expect(res.status).toBe(304)
  })
})
