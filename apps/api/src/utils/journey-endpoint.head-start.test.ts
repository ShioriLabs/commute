import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import type { FareContext } from '@commute/constants'
import type { Tsundere } from '@commute/tsundere'

const kvGet = vi.fn<() => Promise<unknown>>()
const kvSet = vi.fn()

vi.mock('db/repositories/kv', () => ({
  KVRepository: class {
    get = kvGet
    set = kvSet
  }
}))
vi.mock('db/repositories/stations', () => ({
  StationRepository: class {
    getIndexed = async () => ['KCI-SUD', 'MRTJ-DKA'].map(id => ({ id, name: id, latitude: null, longitude: null }))
  }
}))

const { handleJourneyRequest } = await import('utils/journey-endpoint')

const context = { paymentMethod: 'STORED_VALUE', departureAt: new Date('2026-07-20T08:00:00+07:00') } as unknown as FareContext

const after = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(resolve, ms, value))
const failAfter = (ms: number) => after(ms, null).then(() => {
  throw new Error('down')
})

/** Longer than KV_HEAD_START_MS, by enough for a busy machine. */
const SLOW_MS = 80
const SLOWER_MS = 200

describe('handleJourneyRequest KV head start', () => {
  const build = vi.fn<() => Promise<unknown>>()

  const run = async () => {
    const app = new Hono<{ Bindings: never }>()
    app.get('/:from/:to', c => handleJourneyRequest(c as never, async () => ({}) as Tsundere, () => context, {
      keyPrefix: 'otw',
      build: build as never
    }))
    const background: Promise<unknown>[] = []
    const ctx = { waitUntil: (work: Promise<unknown>) => background.push(work), passThroughException: () => {} }
    const res = await app.request('/KCI-SUD/MRTJ-DKA', {}, { DB: {}, KV: {}, API_VERSION: 'v1' }, ctx as never)
    const body = await res.json() as { data?: { from: string }, error?: { code: string } }
    const setsBeforeBackground = kvSet.mock.calls.length
    await Promise.all(background)
    return { status: res.status, from: body.data?.from, code: body.error?.code, background: background.length, setsBeforeBackground }
  }

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    kvGet.mockReset()
    kvSet.mockReset().mockResolvedValue(undefined)
    build.mockReset().mockImplementation(async () => ({ from: 'build' }))
  })

  it('never builds on a fast hit', async () => {
    kvGet.mockResolvedValue({ from: 'kv' })
    expect(await run()).toMatchObject({ status: 200, from: 'kv', background: 0 })
    expect(build).not.toHaveBeenCalled()
  })

  it('builds once and saves on a fast miss', async () => {
    kvGet.mockResolvedValue(null)
    expect((await run()).from).toBe('build')
    expect(build).toHaveBeenCalledTimes(1)
    expect(kvSet).toHaveBeenCalledTimes(1)
  })

  it('answers before a slow miss comes back, then saves', async () => {
    kvGet.mockImplementation(() => after(SLOWER_MS, null))
    expect(await run()).toMatchObject({ from: 'build', setsBeforeBackground: 0 })
    expect(build).toHaveBeenCalledTimes(1)
    expect(kvSet).toHaveBeenCalledTimes(1)
  })

  it('does not write again when the slow lookup was a hit', async () => {
    kvGet.mockImplementation(() => after(SLOW_MS, { from: 'kv' }))
    expect((await run()).from).toBe('build')
    expect(kvSet).not.toHaveBeenCalled()
  })

  it('takes a slow hit over a slower build, and lets the build finish', async () => {
    let finished = false
    kvGet.mockImplementation(() => after(SLOW_MS, { from: 'kv' }))
    build.mockImplementation(async () => {
      await after(SLOWER_MS, null)
      finished = true
      return { from: 'build' }
    })
    expect(await run()).toMatchObject({ from: 'kv', background: 1 })
    expect(finished).toBe(true)
    expect(kvSet).not.toHaveBeenCalled()
  })

  it('falls back to a slow hit when the build fails', async () => {
    kvGet.mockImplementation(() => after(SLOW_MS, { from: 'kv' }))
    build.mockImplementation(() => failAfter(0))
    expect(await run()).toMatchObject({ status: 200, from: 'kv' })
  })

  it('answers 500 when the build fails and the slow lookup misses', async () => {
    kvGet.mockImplementation(() => after(SLOW_MS, null))
    build.mockImplementation(() => failAfter(0))
    expect(await run()).toMatchObject({ status: 500, code: 'DATABASE_ERROR' })
    expect(kvSet).not.toHaveBeenCalled()
  })

  it('treats a failed lookup as a miss, fast or slow', async () => {
    for (const ms of [0, SLOW_MS]) {
      kvGet.mockImplementation(() => failAfter(ms))
      expect(await run()).toMatchObject({ status: 200, from: 'build' })
    }
  })

  it('replays a slow cached CLOSED as CLOSED', async () => {
    kvGet.mockImplementation(() => after(SLOW_MS, { outcome: 'CLOSED', nextServiceAt: '2026-07-20T09:00:00+07:00' }))
    build.mockImplementation(() => after(SLOWER_MS, { from: 'build' }))
    expect(await run()).toMatchObject({ status: 404, code: 'CLOSED' })
  })

  // One slot can hold times on both sides of the reopening.
  it('builds over a cached CLOSED once its reopening has come', async () => {
    kvGet.mockResolvedValue({ outcome: 'CLOSED', nextServiceAt: '2026-07-20T08:00:00+07:00' })
    expect(await run()).toMatchObject({ status: 200, from: 'build' })
    expect(kvSet).toHaveBeenCalledTimes(1)
  })
})
