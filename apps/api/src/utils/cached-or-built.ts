/** How long KV gets before we build anyway. A hit takes about 5 ms, a first miss about 180. */
const KV_HEAD_START_MS = 15

/**
 * The cached value, or a built one. Build early when the lookup is slow, and take whichever answers
 * first. `keepAlive` lets a build that lost finish: it may be loading something other requests share.
 */
export async function cachedOrBuilt<C, B>(
  lookup: Promise<C | null>,
  build: () => Promise<B>,
  keepAlive: (work: Promise<unknown>) => void
): Promise<{ cached: C } | { built: B }> {
  type Answer = { cached: C } | { built: B }
  const hit = lookup.then((cached): Answer | null => cached ? { cached } : null)

  let timer: ReturnType<typeof setTimeout> | undefined
  const slow = new Promise<'SLOW'>((resolve) => {
    timer = setTimeout(() => resolve('SLOW'), KV_HEAD_START_MS)
  })
  const first = await Promise.race([hit, slow])
  clearTimeout(timer)
  if (first !== 'SLOW') return first ?? { built: await build() }

  const work = build().then((built): Answer => ({ built }))
  keepAlive(work.catch(() => undefined))
  return Promise.race([
    hit.then(found => found ?? work),
    // A failed build can still be saved by a hit.
    work.catch(async (error: unknown) => {
      const found = await hit
      if (found) return found
      throw error
    })
  ])
}
