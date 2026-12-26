import { classifyUa } from '@commute/constants'
import { createMiddleware } from 'hono/factory'
import { routePath } from 'hono/route'

import type { Bindings } from 'app'
import { EXEMPT_ORIGINS } from './rate-limit'

// Log one structured line per request, for the dashboard's Query Builder. Mount first, so timing
// covers everything.

/** Name the surface a Referer belongs to, from EXEMPT_ORIGINS. */
function classifyReferer(referer: string | undefined): string {
  if (!referer) return 'none'

  let origin: string
  try {
    origin = new URL(referer).origin
  } catch {
    return 'other'
  }

  if (!EXEMPT_ORIGINS.has(origin)) return 'other'
  if (origin.includes('transportforjakarta.or.id')) return 'fdtj'
  if (origin.includes('data.commute')) return 'cdp'
  if (origin.includes('localhost')) return 'dev'
  return 'commute'
}

export function requestLog() {
  return createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
    const start = performance.now()

    await next()

    // Never let a logging bug fail the request.
    try {
      const cf = c.req.raw.cf as IncomingRequestCfProperties | undefined
      console.log(JSON.stringify({
        path: c.req.path,
        // The route that answered, such as /stations/:operator/:stationCode. Read it after next().
        pathClass: routePath(c),
        method: c.req.method,
        status: c.res.status,
        ua: c.req.header('User-Agent') ?? null,
        uaClass: classifyUa(c.req.header('User-Agent')),
        referer: c.req.header('Referer') ?? null,
        refererClass: classifyReferer(c.req.header('Referer')),
        colo: cf?.colo ?? null,
        country: cf?.country ?? null,
        ms: Math.round((performance.now() - start) * 100) / 100
      }))
    } catch {
      // Never let logging affect the response.
    }
  })
}
