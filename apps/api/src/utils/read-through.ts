import type { Context } from 'hono'
import type { Bindings } from 'app'
import { KVRepository } from 'db/repositories/kv'
import { cachedOrBuilt } from 'utils/cached-or-built'
import { Ok } from 'utils/response'

/**
 * Serve from KV, else run `load` and cache the result. When KV is slow, `load` starts early; see
 * cachedOrBuilt. A Response is sent as is, uncached. `shouldCache` can skip an empty result.
 */
export async function readThrough<T>(
  c: Context<{ Bindings: Bindings }>,
  key: string,
  load: () => Promise<T>,
  shouldCache: (value: Exclude<T, Response>) => boolean = () => true
): Promise<Response> {
  const kv = new KVRepository(c.env.KV)

  // Treat a failed lookup as a miss.
  const lookup = kv.get(key).catch((error: unknown) => {
    console.error(error)
    return null
  })

  const answer = await cachedOrBuilt(lookup, load, work => c.executionCtx.waitUntil(work))
  if ('cached' in answer) return c.json(Ok(answer.cached), 200)

  const loaded = answer.built
  if (loaded instanceof Response) {
    // It may be an error, so let a slow hit replace it.
    const cached = await lookup
    return cached ? c.json(Ok(cached), 200) : loaded
  }

  const value = loaded as Exclude<T, Response>
  if (shouldCache(value)) {
    c.executionCtx.waitUntil(lookup.then(async (cached) => {
      // Skip the write when a slow lookup turns out to be a hit.
      if (!cached) await kv.set(key, value)
    }))
  }

  return c.json(Ok(loaded), 200)
}
