import { createMiddleware } from 'hono/factory'
import { matchTrap, trapResponse } from '@commute/constants'

/*
 * Answers scanner probes (/wp-admin, /.env, ...) with a fake page and a
 * rickroll. Mounted ahead of everything in app.ts so a probe costs no KV/D1
 * read and burns no rate-limit budget. Content lives in @commute/constants.
 */
export const honeypot = () => createMiddleware(async (c, next) => {
  const trap = matchTrap(new URL(c.req.url).pathname)
  if (trap) return trapResponse(trap, c.req.method)
  return next()
})
