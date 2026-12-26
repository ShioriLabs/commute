import { Hono } from 'hono'
import type { MiddlewareHandler } from 'hono'
import { describe, expect, it } from 'vitest'

import type { Bindings } from 'app'

import { cacheControl, MAX_AGE, noStoreByDefault } from './cache-control'
import { rateLimit, RATE_LIMITS } from './rate-limit'

// Pin the regressions nobody would notice: a 304 without validators, a cacheable error, a limiter
// that fails closed.

type Env = { Bindings: Bindings }

/** cacheControl is off on localhost, so tests must name a deployed host. */
const DEPLOYED = 'https://api.commute.shiorilabs.id'

const app = (...mw: MiddlewareHandler<Env>[]) => {
  const a = new Hono<Env>()
  for (const m of mw) a.use('*', m)
  a.get('/ok', c => c.json({ status: 200, data: { hello: 'world' } }))
  a.get('/missing', c => c.json({ status: 404, error: { code: 'NOT_FOUND', message: 'Not found' } }, 404))
  return a
}

describe('cacheControl', () => {
  it('sets max-age and s-maxage on a 200', async () => {
    const res = await app(cacheControl(MAX_AGE.TOPOLOGY)).request(`${DEPLOYED}/ok`)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=3600, s-maxage=3600')
  })

  it('attaches a weak ETag', async () => {
    const res = await app(cacheControl(MAX_AGE.STATIC)).request(`${DEPLOYED}/ok`)
    expect(res.headers.get('ETag')).toMatch(/^W\/"[0-9a-f]+"$/)
  })

  // If this breaks, clients quietly pay for full bodies again.
  it('answers a matching If-None-Match with a bodyless 304', async () => {
    const a = app(cacheControl(MAX_AGE.STATIC))
    const first = await a.request(`${DEPLOYED}/ok`)
    const etag = first.headers.get('ETag')!

    const second = await a.request(`${DEPLOYED}/ok`, { headers: { 'If-None-Match': etag } })
    expect(second.status).toBe(304)
    expect(await second.text()).toBe('')
    // A 304 needs its validators, or the client can't extend its copy.
    expect(second.headers.get('ETag')).toBe(etag)
    expect(second.headers.get('Cache-Control')).toBe('public, max-age=86400, s-maxage=86400')
  })

  it('serves the body when If-None-Match does not match', async () => {
    const res = await app(cacheControl(MAX_AGE.STATIC)).request(`${DEPLOYED}/ok`, {
      headers: { 'If-None-Match': 'W/"stale"' }
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 200, data: { hello: 'world' } })
  })

  // The broad middleware finishes last and must not overwrite the specific TTL.
  it('lets a more specific registration win over a broader one', async () => {
    const a = new Hono()
    a.use('/stations/*', cacheControl(MAX_AGE.TOPOLOGY))
    a.use('/stations/:operator/:code/timetable/*', cacheControl(MAX_AGE.TIMETABLE))
    a.get('/stations/:operator/:code/timetable/today', c => c.json({ ok: true }))
    a.get('/stations/:operator/:code', c => c.json({ ok: true }))
    const timetable = await a.request(`${DEPLOYED}/stations/KCI/MRI/timetable/today`)
    expect(timetable.headers.get('Cache-Control')).toBe(`public, max-age=${MAX_AGE.TIMETABLE}, s-maxage=${MAX_AGE.TIMETABLE}`)
    const station = await a.request(`${DEPLOYED}/stations/KCI/MRI`)
    expect(station.headers.get('Cache-Control')).toBe(`public, max-age=${MAX_AGE.TOPOLOGY}, s-maxage=${MAX_AGE.TOPOLOGY}`)
  })

  it('produces different ETags for different bodies', async () => {
    const a = new Hono()
    a.use('*', cacheControl(MAX_AGE.STATIC))
    a.get('/a', c => c.json({ v: 1 }))
    a.get('/b', c => c.json({ v: 2 }))
    const [x, y] = await Promise.all([a.request(`${DEPLOYED}/a`), a.request(`${DEPLOYED}/b`)])
    expect(x.headers.get('ETag')).not.toBe(y.headers.get('ETag'))
  })

  // Local dev must never cache; production must.
  it('disables caching entirely on localhost', async () => {
    const res = await app(cacheControl(MAX_AGE.FARE)).request('http://localhost:3000/ok')
    expect(res.headers.get('Cache-Control')).toBe('no-store')
    expect(res.headers.get('ETag')).toBeNull()
  })

  it('still caches on a deployed host', async () => {
    const res = await app(cacheControl(MAX_AGE.FARE)).request('https://api.commute.shiorilabs.id/ok')
    expect(res.headers.get('Cache-Control')).toBe(`public, max-age=${MAX_AGE.FARE}, s-maxage=${MAX_AGE.FARE}`)
    expect(res.headers.get('ETag')).not.toBeNull()
  })

  // A cached 404 would outlive its fix.
  it('does not cache non-200 responses', async () => {
    const res = await app(cacheControl(MAX_AGE.STATIC)).request(`${DEPLOYED}/missing`)
    expect(res.status).toBe(404)
    expect(res.headers.get('Cache-Control')).toBeNull()
    expect(res.headers.get('ETag')).toBeNull()
  })
})

describe('cacheControl options', () => {
  it('keeps an unshared response out of the edge, with its ETag and 304 intact', async () => {
    const a = app(cacheControl(MAX_AGE.FARE, { shared: false }))
    const first = await a.request(`${DEPLOYED}/ok`)
    expect(first.headers.get('Cache-Control')).toBe('private, max-age=600')
    const etag = first.headers.get('ETag')!
    const second = await a.request(`${DEPLOYED}/ok`, { headers: { 'If-None-Match': etag } })
    expect(second.status).toBe(304)
    expect(second.headers.get('Cache-Control')).toBe('private, max-age=600')
  })

  it('shortens only the edge lifetime when the day is implied', async () => {
    const a = app(cacheControl(MAX_AGE.TIMETABLE, { dayScoped: true }))
    const header = async (query: string) => (await a.request(`${DEPLOYED}/ok${query}`)).headers.get('Cache-Control')
    expect(await header('?day=sat')).toBe('public, max-age=1800, s-maxage=1800')
    expect(await header('')).toBe('public, max-age=1800, s-maxage=300')
    expect(await header('?day=MON')).toBe('public, max-age=1800, s-maxage=300')
  })
})

describe('noStoreByDefault', () => {
  it('covers a 200, a 404 and a thrown 500 that say nothing themselves', async () => {
    const a = app(noStoreByDefault())
    a.get('/boom', () => {
      throw new Error('boom')
    })
    a.onError((_error, c) => c.json({ status: 500 }, 500))
    for (const [path, status] of [['/ok', 200], ['/missing', 404], ['/boom', 500]] as const) {
      const res = await a.request(`${DEPLOYED}${path}`)
      expect(res.status).toBe(status)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
  })

  it('leaves a policy that was set alone', async () => {
    const res = await app(noStoreByDefault(), cacheControl(MAX_AGE.STATIC)).request(`${DEPLOYED}/ok`)
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=86400, s-maxage=86400')
  })
})

/** Fake Cloudflare limiter. */
const limiter = (success: boolean, seen: string[] = []) => ({
  limit: async ({ key }: { key: string }) => {
    seen.push(key)
    return { success }
  }
})

const withEnv = async (
  a: Hono<Env>,
  path: string,
  env: Partial<Bindings>,
  init?: RequestInit
) => a.fetch(new Request(`http://localhost${path}`, init), env as Bindings)

describe('rateLimit', () => {
  it('passes the request through when under the limit', async () => {
    const a = app(rateLimit('DEFAULT'))
    const res = await withEnv(a, '/ok', { RATE_LIMIT_DEFAULT: limiter(true) })
    expect(res.status).toBe(200)
  })

  it('returns a 429 in the standard error envelope when over', async () => {
    const a = app(rateLimit('DEFAULT'))
    const res = await withEnv(a, '/ok', { RATE_LIMIT_DEFAULT: limiter(false) })
    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('60')
    expect(await res.json()).toEqual({
      status: 429,
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Slow down and try again shortly.' }
    })
  })

  // Fail open: a limiter fault must not take the API down.
  it('fails open when the binding is absent', async () => {
    const res = await withEnv(app(rateLimit('DEFAULT')), '/ok', {})
    expect(res.status).toBe(200)
  })

  it('fails open when the binding throws', async () => {
    const throwing = {
      limit: async () => {
        throw new Error('binding down')
      }
    }
    const res = await withEnv(app(rateLimit('DEFAULT')), '/ok', { RATE_LIMIT_DEFAULT: throwing })
    expect(res.status).toBe(200)
  })

  // A shared office address must not lock out our own site.
  it('exempts our own front ends by Origin', async () => {
    const a = app(rateLimit('DEFAULT'))
    const res = await withEnv(a, '/ok', { RATE_LIMIT_DEFAULT: limiter(false) }, {
      headers: { Origin: 'https://commute.shiorilabs.id' }
    })
    expect(res.status).toBe(200)
  })

  it('does not exempt an unknown origin', async () => {
    const a = app(rateLimit('DEFAULT'))
    const res = await withEnv(a, '/ok', { RATE_LIMIT_DEFAULT: limiter(false) }, {
      headers: { Origin: 'https://scraper.example' }
    })
    expect(res.status).toBe(429)
  })

  it('keys on the client IP, scoped per class', async () => {
    const seen: string[] = []
    const a = app(rateLimit('FARE'))
    await withEnv(a, '/ok', { RATE_LIMIT_FARE: limiter(true, seen) }, {
      headers: { 'CF-Connecting-IP': '203.0.113.7' }
    })
    expect(seen).toEqual(['FARE:203.0.113.7'])
  })

  // One noisy path must not use up the rest's budget.
  it('uses a separate binding per class', async () => {
    const fareSeen: string[] = []
    const defaultSeen: string[] = []
    const env = {
      RATE_LIMIT_DEFAULT: limiter(true, defaultSeen),
      RATE_LIMIT_FARE: limiter(true, fareSeen)
    }
    await withEnv(app(rateLimit('FARE')), '/ok', env, { headers: { 'CF-Connecting-IP': '1.1.1.1' } })
    expect(fareSeen).toHaveLength(1)
    expect(defaultSeen).toHaveLength(0)
  })

  it('falls back to a single bucket when CF-Connecting-IP is absent', async () => {
    const seen: string[] = []
    await withEnv(app(rateLimit('DEFAULT')), '/ok', { RATE_LIMIT_DEFAULT: limiter(true, seen) })
    expect(seen).toEqual(['DEFAULT:local'])
  })

  // Origin can be forged, so never honour it for writes.
  it('does not exempt our own origins from the upload limit', async () => {
    const a = app(rateLimit('UPLOAD'))
    const res = await withEnv(a, '/ok', { RATE_LIMIT_UPLOAD: limiter(false) }, {
      headers: { Origin: 'https://commute.shiorilabs.id' }
    })
    expect(res.status).toBe(429)
  })

  it('keys uploads on their own binding', async () => {
    const seen: string[] = []
    await withEnv(app(rateLimit('UPLOAD')), '/ok', { RATE_LIMIT_UPLOAD: limiter(true, seen) }, {
      headers: { 'CF-Connecting-IP': '203.0.113.7' }
    })
    expect(seen).toEqual(['UPLOAD:203.0.113.7'])
  })

  it('prices fares tighter than ordinary reads', () => {
    expect(RATE_LIMITS.FARE).toBeLessThan(RATE_LIMITS.DEFAULT)
  })
})

describe('a path with an encoded line break', () => {
  // Hono before 4.13.16 skipped '*' middleware here (GHSA-h7mg-cq63-vhpq).
  it.each(['%0A', '%0D', '%E2%80%A8'])('still gets the wildcard middleware: %s', async (lineBreak) => {
    const res = await app(noStoreByDefault()).request(`${DEPLOYED}/nope${lineBreak}`)
    expect(res.status).toBe(404)
    expect(res.headers.get('Cache-Control')).toBe('no-store')
  })
})
