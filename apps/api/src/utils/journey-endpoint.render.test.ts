import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import type { FareContext } from '@commute/constants'
import type { Tsundere } from '@commute/tsundere'

const store = new Map<string, unknown>()

vi.mock('db/repositories/kv', () => ({
  KVRepository: class {
    get = async (key: string) => store.get(key) ?? null
    set = async (key: string, value: unknown) => {
      store.set(key, structuredClone(value))
    }
  }
}))
vi.mock('db/repositories/stations', () => ({
  StationRepository: class {
    getByIds = async (ids: string[]) => ids.map(id => ({ id, name: id }))
  }
}))

const { handleJourneyRequest } = await import('utils/journey-endpoint')

const context = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T08:00:00+07:00') } as unknown as FareContext

/* /otw sends another shape than it caches, so the cached and the fresh path must both convert, and only on the way out. */
describe('handleJourneyRequest render', () => {
  const build = vi.fn(async () => ({ route: 'r' }))
  const app = new Hono<{ Bindings: never }>()
  app.get('/:from/:to', c => handleJourneyRequest<{ route: string, at?: string }>(c as never, async () => ({}) as Tsundere, () => context, {
    keyPrefix: 'otw',
    build,
    retime: async body => ({ ...body, at: '08:00' }),
    render: (body, c) => ({ steps: [body.route, body.at], inside: c.req.query('inside') === '1' })
  }))
  const get = async (query = '') => {
    const res = await app.request(`/KCI-SUD/MRTJ-DKA${query}`, {}, { DB: {}, KV: {}, API_VERSION: 'v1' }, { waitUntil: () => {}, passThroughException: () => {} } as never)
    return (await res.json() as { data: unknown }).data
  }

  beforeEach(() => {
    store.clear()
    build.mockClear()
  })

  it('sends the same rendered body fresh and cached', async () => {
    const fresh = await get()
    expect(fresh).toEqual({ steps: ['r', '08:00'], inside: false })
    expect(await get()).toEqual(fresh)
    expect(build).toHaveBeenCalledTimes(1)
  })

  it('caches the body before timing and rendering, under its own prefix', async () => {
    await get()
    expect([...store]).toEqual([[expect.stringMatching(/^otw:KCI-SUD:MRTJ-DKA:/), { route: 'r' }]])
  })

  it('answers a request-only option from the same entry', async () => {
    await get()
    expect(await get('?inside=1')).toEqual({ steps: ['r', '08:00'], inside: true })
    expect(build).toHaveBeenCalledTimes(1)
  })
})
