import { createMiddleware } from 'hono/factory'
import { matchTrap, trapResponse } from '@commute/constants'

/** Answer scanner probes with a fake page, before anything costs a read. */
export const honeypot = () => createMiddleware(async (c, next) => {
  const trap = matchTrap(new URL(c.req.url).pathname)
  if (trap) return trapResponse(trap, c.req.method)
  return next()
})
