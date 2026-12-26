import { createMiddleware } from 'hono/factory'

import type { Bindings } from 'app'
import { EXEMPT_ORIGINS } from './rate-limit'

// Log one structured line per request, for the dashboard's Query Builder. Mount first, so timing
// covers everything.

/** Keep in step with CRAWLER_UA in apps/web/functions/_middleware.ts. */
const UA_CLASSES: [label: string, needle: string][] = [
  ['googlebot', 'googlebot'],
  ['bingbot', 'bingbot'],
  ['facebook', 'facebookexternalhit'],
  ['twitter', 'twitterbot'],
  ['slack', 'slackbot'],
  ['discord', 'discordbot'],
  ['whatsapp', 'whatsapp'],
  ['telegram', 'telegrambot'],
  ['linkedin', 'linkedinbot'],
  ['pinterest', 'pinterest'],
  ['reddit', 'redditbot'],
  ['embedly', 'embedly'],
  ['skype', 'skypeuripreview'],
  ['applebot', 'applebot'],
  ['yandex', 'yandex'],
  ['duckduckbot', 'duckduckbot'],
  ['baidu', 'baiduspider']
]

function classifyUa(ua: string | undefined): string {
  if (!ua) return 'none'
  const lower = ua.toLowerCase()
  for (const [label, needle] of UA_CLASSES) {
    if (lower.includes(needle)) return label
  }
  // Browsers always send "Mozilla/"; anything else is its own bucket.
  return lower.includes('mozilla/') ? 'browser' : 'other'
}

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
