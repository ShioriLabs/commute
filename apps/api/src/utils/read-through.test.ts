import { describe, expect, it, vi } from 'vitest'
import { readThrough } from 'utils/read-through'

/** Longer than KV_HEAD_START_MS, by enough for a busy machine. */
const SLOW_MS = 80
const after = <T>(ms: number, value: T) => new Promise<T>(resolve => setTimeout(resolve, ms, value))

function ctx(stored: Record<string, unknown> = {}, kvMs = 0) {
  const puts: Array<[string, string]> = []
  const pending: Promise<unknown>[] = []
  const c = {
    env: {
      KV: {
        get: async (k: string) => {
          if (kvMs > 0) await after(kvMs, null)
          return k in stored ? stored[k] : null
        },
        put: async (k: string, v: string) => { puts.push([k, v]) }
      }
    },
    executionCtx: { waitUntil: (p: Promise<unknown>) => { pending.push(p) } },
    json: (body: unknown, status: number) => new Response(JSON.stringify(body), { status })
  }
  return { c: c as never, puts, settle: () => Promise.all(pending) }
}

describe('readThrough', () => {
  it('serves the cached value without loading', async () => {
    const { c } = ctx({ k: [1] })
    const load = vi.fn()
    const res = await readThrough(c, 'k', load)
    expect(load).not.toHaveBeenCalled()
    expect(await res.json()).toEqual({ status: 200, data: [1] })
  })

  it('loads on a miss and writes the result back', async () => {
    const { c, puts, settle } = ctx()
    const res = await readThrough(c, 'k', async () => ['a'])
    await settle()
    expect(await res.json()).toEqual({ status: 200, data: ['a'] })
    expect(puts).toEqual([['k', '["a"]']])
  })

  it('passes a returned Response through and does not cache it', async () => {
    const { c, puts, settle } = ctx()
    const res = await readThrough(c, 'k', async () => new Response('nope', { status: 404 }))
    await settle()
    expect(res.status).toBe(404)
    expect(puts).toEqual([])
  })

  it('skips the write when shouldCache says no', async () => {
    const { c, puts, settle } = ctx()
    const res = await readThrough(c, 'k', async () => [] as number[], v => v.length > 0)
    await settle()
    expect(await res.json()).toEqual({ status: 200, data: [] })
    expect(puts).toEqual([])
  })
  it('answers before a slow miss comes back, then writes', async () => {
    const { c, puts, settle } = ctx({}, SLOW_MS)
    const res = await readThrough(c, 'k', async () => ['a'])
    expect(puts).toEqual([])
    await settle()
    expect(await res.json()).toEqual({ status: 200, data: ['a'] })
    expect(puts).toEqual([['k', '["a"]']])
  })

  it('does not write again when the slow lookup was a hit', async () => {
    const { c, puts, settle } = ctx({ k: ['kv'] }, SLOW_MS)
    const res = await readThrough(c, 'k', async () => ['fresh'])
    await settle()
    expect(await res.json()).toEqual({ status: 200, data: ['fresh'] })
    expect(puts).toEqual([])
  })

  it('prefers a slow hit over an error from the load', async () => {
    const { c } = ctx({ k: ['kv'] }, SLOW_MS)
    const res = await readThrough(c, 'k', async () => new Response('down', { status: 500 }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ status: 200, data: ['kv'] })
  })

  it('still sends the error when the slow lookup misses', async () => {
    const { c, puts, settle } = ctx({}, SLOW_MS)
    const res = await readThrough(c, 'k', async () => new Response('down', { status: 500 }))
    await settle()
    expect(res.status).toBe(500)
    expect(puts).toEqual([])
  })

  it('loads when the lookup fails', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    const { c } = ctx()
    ;(c as { env: { KV: { get: unknown } } }).env.KV.get = async () => {
      throw new Error('KV down')
    }
    expect((await readThrough(c, 'k', async () => ['a'])).status).toBe(200)
  })
})
