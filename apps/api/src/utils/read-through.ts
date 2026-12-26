import type { Context } from 'hono'
import type { Bindings } from 'app'
import { KVRepository } from 'db/repositories/kv'
import { Ok } from 'utils/response'

/**
 * Serve from KV, else run `load` and cache the result. A Response is sent as is, uncached.
 * `shouldCache` can skip an empty result.
 */
export async function readThrough<T>(
  c: Context<{ Bindings: Bindings }>,
  key: string,
  load: () => Promise<T>,
  shouldCache: (value: Exclude<T, Response>) => boolean = () => true
): Promise<Response> {
  const kv = new KVRepository(c.env.KV)

  const cached = await kv.get(key)
  if (cached) return c.json(Ok(cached), 200)

  const loaded = await load()
  if (loaded instanceof Response) return loaded

  const value = loaded as Exclude<T, Response>
  if (shouldCache(value)) {
    c.executionCtx.waitUntil(kv.set(key, value))
  }

  return c.json(Ok(loaded), 200)
}
