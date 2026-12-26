import { describe, expect, it } from 'vitest'

import app from 'app'
import type { Bindings } from 'app'
import { fareCacheKey } from 'routes/fares'
import { tripCacheKey } from 'routes/internal'

// Check that /_internal gets the limiter and cache headers, and never shares a fare's cache entry.

const peak = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T08:00:00+07:00') } as const
const offpeak = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T12:00:00+07:00') } as const
const jaklingko = { paymentMethod: 'JAKLINGKO', departureAt: new Date('2026-07-20T08:00:00+07:00') } as const

describe('tripCacheKey', () => {
  it('encodes payment method, service day and departure slot', () => {
    // A Monday, so WD; 08:00 is slot 0800.
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3')).toBe('trips:KCI-BKS:MRTJ-LBB:STORED_VALUE:WD:0800:v3')
  })

  it('produces distinct keys per payment method and per departure slot', () => {
    const base = tripCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3')
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', jaklingko, 'v3')).not.toBe(base) // method differs
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', offpeak, 'v3')).not.toBe(base) // slot differs
  })

  // The shapes differ, so the keys must.
  it('never collides with a fare key for the same arguments', () => {
    expect(tripCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3'))
      .not.toBe(fareCacheKey('KCI-BKS', 'MRTJ-LBB', peak, 'v3'))
  })
})

/** Fake Cloudflare limiter. */
const limiter = (success: boolean) => ({ limit: async () => ({ success }) })

/** Must be a deployed host; cacheControl is off on localhost. */
const ORIGIN = 'https://api.commute.shiorilabs.id'

const request = (path: string, env: Partial<Bindings>, init?: RequestInit) =>
  app.fetch(new Request(`${ORIGIN}${path}`, init), env as Bindings)

describe('/_internal/trips', () => {
  // Rejected before any binding is used. Also proves the route is mounted.
  it('rejects an identical origin and destination', async () => {
    const res = await request('/_internal/trips/KCI-BKS/KCI-BKS', {})
    expect(res.status).toBe(404)
    expect(await res.json()).toMatchObject({ error: { code: 'SAME_STATION' } })
  })

  // Fails without the `app.use('/_internal/*')` line.
  it('is behind the fare limiter', async () => {
    const res = await request('/_internal/trips/KCI-BKS/MRTJ-LBB', { RATE_LIMIT_FARE: limiter(false) })
    expect(res.status).toBe(429)
  })

  it('exempts our own front ends, the embed included', async () => {
    const res = await request('/_internal/trips/KCI-BKS/KCI-BKS', { RATE_LIMIT_FARE: limiter(false) }, {
      headers: { Origin: 'https://transportforjakarta.or.id' }
    })
    // Past the limiter; this 404 is the handler's.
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

describe('arriveBy', () => {
  const by = encodeURIComponent('2026-12-28T08:30:00+07:00')

  it.each(['/_internal/otw', '/_internal/trips'])('rejects a deadline %s can\'t read, or one sent with `at`', async (route) => {
    for (const query of ['arriveBy=besok', 'arriveBy=', `arriveBy=${by}&at=${by}`]) {
      const res = await request(`${route}/KCI-BKS/MRTJ-LBB?${query}`, {})
      expect(res.status, query).toBe(400)
      expect(await res.json()).toMatchObject({ error: { code: 'INVALID_ARRIVE_BY' } })
    }
  })

  it('shares the cached search of an hour before', async () => {
    const keys: string[] = []
    const env = {
      API_VERSION: 'v1',
      KV: {
        get: async (key: string) => {
          if (key.startsWith('otw:')) keys.push(key)
          return { outcome: 'CLOSED', nextServiceAt: '2026-12-28T05:00:00+07:00' }
        }
      }
    } as unknown as Partial<Bindings>
    await request(`/_internal/otw/KCI-BKS/MRTJ-LBB?arriveBy=${by}`, env)
    await request(`/_internal/otw/KCI-BKS/MRTJ-LBB?at=${encodeURIComponent('2026-12-28T07:30:00+07:00')}`, env)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
  })
})

// Only `/searchables` is shared at the edge. See middleware/cache-policy.test.ts.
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
  // cacheControl is off on localhost.
  const url = 'https://api.commute.shiorilabs.id/_internal/track-shapes'
  const env = {} as Bindings

  it('serves the prebaked shapes', async () => {
    const res = await app.request(url, {}, env)
    expect(res.status).toBe(200)
    const body = await res.json() as { data: { version: string, shapes: Record<string, string> } }
    expect(body.data.version).toMatch(/^[0-9a-f]{8}$/)
    expect(body.data.shapes['KCI-BPR>KCI-BST']).toBeTypeOf('string')
  })

  // The specific STATIC cache must win over `/_internal/*`'s ten minutes.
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
