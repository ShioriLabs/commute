import { createMiddleware } from 'hono/factory'

import type { Bindings } from 'app'

// Abuse backstop, not a quota: counters are per location and only roughly accurate. Keep limits
// generous, since mobile CGNAT puts many riders behind one IP.

/** Requests per minute per IP. Match `[[ratelimits]]` in wrangler.toml. */
export const RATE_LIMITS = {
  // Station, line, hub, operator and timetable reads.
  DEFAULT: 600,
  // Tighter: the costliest route, and easy to miss cache on.
  FARE: 120,
  // Leaves room for a phone flushing its backlog.
  UPLOAD: 10
} as const

export type RateLimitClass = keyof typeof RATE_LIMITS

/**
 * Our own front ends, exempt so a shared NAT can't lock itself out. Spoofable, and not a security
 * boundary.
 */
export const EXEMPT_ORIGINS = new Set([
  // Local dev ports. See docs/dev-ports.md.
  'http://localhost:3000',
  'http://localhost:5173',
  'http://localhost:5174',
  'https://commute.shiorilabs.id',
  'https://dev.commute.shiorilabs.id',
  'https://data.commute.shiorilabs.id',
  'https://transportforjakarta.or.id'
])

/** Limit by client IP and class. Fails open when the binding is missing or throws. */
export function rateLimit(limitClass: RateLimitClass) {
  return createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
    // Never exempt writes; an Origin is free to forge.
    const origin = c.req.header('Origin')
    if (limitClass !== 'UPLOAD' && origin && EXEMPT_ORIGINS.has(origin)) return next()

    const limiter = {
      DEFAULT: c.env.RATE_LIMIT_DEFAULT,
      FARE: c.env.RATE_LIMIT_FARE,
      UPLOAD: c.env.RATE_LIMIT_UPLOAD
    }[limitClass]
    if (!limiter) return next()

    // Clients can't spoof this. Absent only in local dev.
    const ip = c.req.header('CF-Connecting-IP') ?? 'local'
    const key = `${limitClass}:${ip}`

    let success = true
    try {
      ({ success } = await limiter.limit({ key }))
    } catch {
      return next()
    }

    if (success) return next()

    // Send the whole window; the binding doesn't say how much is left.
    return c.json(
      {
        status: 429,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Slow down and try again shortly.'
        }
      },
      429,
      { 'Retry-After': '60' }
    )
  })
}
