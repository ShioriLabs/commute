/**
 * A URL-safe name for a route: lines and stops in order, never departures. Keep in step with
 * `routeKey` in apps/api utils/journey-times.ts.
 */

/** Unreserved in RFC 3986, and never found in line codes or station ids. */
const LEG = '~'
const CODE = '.'
const STOP = '-'
/** A transfer. */
const WALK = '_'

/** Drop the operator prefix; the line key already gives it. */
const bare = (stationId: string) => stationId.slice(stationId.indexOf('-') + 1)

/** The parts of a journey leg the key reads. */
export type KeyedLeg =
  | { type: 'RIDE', line: string, from: { id: string }, to: { id: string } }
  | { type: 'TRANSFER', to: { id: string } }

/** Build the route key for a journey. Include transfers, or different interchanges collide. */
export function journeyKey(journey: { legs: readonly KeyedLeg[] }): string {
  return journey.legs
    .map(leg => (leg.type === 'RIDE'
      // Carry the code only; the station ids imply the operator.
      ? `${leg.line.slice(leg.line.indexOf(':') + 1)}${CODE}${bare(leg.from.id)}${STOP}${bare(leg.to.id)}`
      : `${WALK}${bare(leg.to.id)}`))
    .join(LEG)
}
