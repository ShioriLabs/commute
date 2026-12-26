import { createMiddleware } from 'hono/factory'
import type { Bindings } from '../app'
import { refreshObservedHeadwaysFlag, refreshObservedRuntimesFlag } from '../utils/observedFlag'

/**
 * Refresh the observed-headways and observed-runtimes flags, and pin them to the request so cache
 * key and search agree. See utils/observedFlag.ts.
 */
export function observedFlag() {
  return createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
    await Promise.all([
      refreshObservedHeadwaysFlag(c.env?.KV, c.req.raw),
      refreshObservedRuntimesFlag(c.env?.KV, c.req.raw)
    ])
    await next()
  })
}
