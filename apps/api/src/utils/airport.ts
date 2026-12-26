import { OPERATORS } from '@commute/constants'
import type { RouteLeg } from '@commute/tsundere'
import { AIRPORT_TERMINUS_CODE } from 'operators/kci/airportFares'
import { APT_CGK_LINE } from 'operators/kci/lines'

const AIRPORT_STATION_ID = `${OPERATORS.KCI.code}-${AIRPORT_TERMINUS_CODE}`
const AIRPORT_LINES: ReadonlySet<string> = new Set([APT_CGK_LINE.lineCode])

/** Offer KA Bandara only for airport journeys, or it wins city trips on speed. */
function touchesAirport(stationId: string): boolean {
  return stationId === AIRPORT_STATION_ID || stationId.startsWith(`${OPERATORS.APCGK.code}-`)
}

/** A station id, or a whole place. */
type Endpoint = string | ReadonlySet<string>
const anyTouchesAirport = (endpoint: Endpoint) =>
  typeof endpoint === 'string' ? touchesAirport(endpoint) : [...endpoint].some(touchesAirport)

export function airportExclusion(from: Endpoint, to: Endpoint): ReadonlySet<string> {
  return anyTouchesAirport(from) || anyTouchesAirport(to) ? new Set() : AIRPORT_LINES
}

/** False when line A is ridden without BST at either end; those pairs have no fare. */
export function ridesAirportPairsOnly(legs: readonly RouteLeg[]): boolean {
  return legs.every(leg => leg.type !== 'RIDE'
    || !AIRPORT_LINES.has(leg.lineCode)
    || leg.fromStationId === AIRPORT_STATION_ID
    || leg.toStationId === AIRPORT_STATION_ID)
}

/** Both exclusions as one set. */
export function withAirportExclusion(from: Endpoint, to: Endpoint, excluded?: ReadonlySet<string>): ReadonlySet<string> {
  const airport = airportExclusion(from, to)
  if (!excluded || excluded.size === 0) return airport
  if (airport.size === 0) return excluded
  return new Set([...excluded, ...airport])
}
