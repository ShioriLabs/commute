import { describe, expect, it, vi } from 'vitest'

import type { Bindings } from 'app'

/*
 * Which responses may be shared at the edge, checked through the real app.
 * Workers Cache stores anything with no Cache-Control, so a route that loses its
 * header is a stale-answer bug, not just a missed optimisation.
 */
const { station } = vi.hoisted(() => ({
  station: {
    id: 'KCI-MRI', name: 'Manggarai', formattedName: null, code: 'MRI', regionCode: 'CGK', operator: 'KCI',
    latitude: -6.2, longitude: 106.8, score: 0, amenities: null, searchable: 1, lines: 'B'
  }
}))

vi.mock('db', () => {
  const builder: unknown = new Proxy({}, {
    get(_target, prop) {
      if (prop === 'then') return undefined
      if (prop === 'execute') return async () => []
      if (prop === 'executeTakeFirst') return async () => station
      return () => builder
    }
  })
  return { db: () => builder }
})

const app = (await import('app')).default

const ORIGIN = 'https://api.commute.shiorilabs.id'
const ctx = { waitUntil: () => undefined, passThroughOnException: () => undefined } as unknown as ExecutionContext

/** Every cached entry is `body`; the config flags stay unset. */
const envWith = (body: unknown, extra: Partial<Bindings> = {}) => ({
  API_VERSION: 'v1',
  KV: { get: async (key: string) => key.startsWith('config:') ? null : body, put: async () => undefined },
  DB: {},
  ...extra
}) as unknown as Bindings

const get = async (path: string, env: Bindings, init?: RequestInit) =>
  app.fetch(new Request(`${ORIGIN}${path}`, init), env, ctx)

const policy = async (path: string, body: unknown = []) => {
  const res = await get(path, envWith(body))
  expect(res.status).toBe(200)
  return res.headers.get('Cache-Control')
}

const shared = (maxAge: number, sMaxAge = maxAge) => `public, max-age=${maxAge}, s-maxage=${sMaxAge}`

describe('shared at the edge', () => {
  it.each([
    ['/stations', 3600],
    ['/stations/KCI/MRI', 3600],
    ['/stations/KCI/MRI/transfers', 3600],
    ['/stations/KCI/MRI/exits', 3600],
    ['/hubs', 3600],
    ['/lines/KCI/B', 86400],
    ['/operators', 86400],
    ['/_internal/track-shapes', 86400],
    ['/_internal/searchables', 600],
    ['/openapi.json', 3600]
  ])('%s for %i s', async (path, ttl) => {
    expect(await policy(path)).toBe(shared(ttl))
  })

  it.each([
    ['/stations/KCI/MRI/timetable', 1800],
    ['/stations/KCI/MRI/timetable/grouped', 1800],
    ['/stations/KCI/MRI/density', 3600]
  ])('%s holds an implicit "today" only briefly', async (path, ttl) => {
    expect(await policy(`${path}?day=SAT`)).toBe(shared(ttl))
    expect(await policy(path)).toBe(shared(ttl, 300))
    expect(await policy(`${path}?day=nope`)).toBe(shared(ttl, 300))
  })
})

describe('never shared', () => {
  it.each([
    ['/stations/KCI/MRI/headway?day=WD', []],
    ['/_internal/trips/KCI-BKS/MRTJ-LBB', { journeys: [] }],
    ['/_internal/otw/KCI-BKS/MRTJ-LBB', { journeys: [] }],
    ['/fares/KCI-BKS/MRTJ-LBB', { legs: [] }]
  ])('%s is private', async (path, body) => {
    expect(await policy(path, body)).toBe('private, max-age=600')
  })

  it('does not store a CLOSED answer, which would outlive the reopening', async () => {
    const env = envWith({ outcome: 'CLOSED', nextServiceAt: '2026-12-23T05:00:00+07:00' })
    for (const path of ['/_internal/trips/KCI-BKS/MRTJ-LBB', '/_internal/otw/KCI-BKS/MRTJ-LBB', '/fares/KCI-BKS/MRTJ-LBB']) {
      const res = await get(path, env)
      expect(res.status).toBe(404)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
  })

  it('does not store other errors, a rejection or an unknown route', async () => {
    const limited = envWith([], { RATE_LIMIT_DEFAULT: { limit: async () => ({ success: false }) } })
    const cases: [string, Bindings, number][] = [
      ['/stations/ZZZ/MRI', envWith([]), 404],
      ['/stations/KCI/MRI', limited, 429],
      ['/nope', envWith([]), 404]
    ]
    for (const [path, env, status] of cases) {
      const res = await get(path, env)
      expect(res.status).toBe(status)
      expect(res.headers.get('Cache-Control')).toBe('no-store')
    }
  })
})
