import type { FareJourneyDeparture, FareJourneyLabel, Line, OtwJourney, OtwResult } from '@commute/schemas'
import { formatEstimate } from 'utils/format'
import { boardsAtOf } from 'utils/journey-key'
import type { WalkStep } from './steps'

// A `.ts`, so vitest finds its tests.

/** A route's boardings still to come, soonest first. Empty without a timetable. */
export function liveDeparturesOf(journey: OtwJourney, now: number): FareJourneyDeparture[] {
  const boardsAt = boardsAtOf(journey)
  if (boardsAt === null) return []
  const own: FareJourneyDeparture = {
    departureAt: boardsAt,
    ...(journey.arrivalAt === undefined ? {} : { arrivalAt: journey.arrivalAt })
  }
  return [own, ...(journey.departures?.more ?? [])]
    .filter(departure => Date.parse(departure.departureAt) >= now)
}

/** How long after its time a train counts as gone. Matches leg-departures.ts. */
const GONE_AFTER_MS = 60_000

export const hasLeft = (departureAt: string, now: number): boolean => Date.parse(departureAt) < now - GONE_AFTER_MS

export type ArriveByNotice
  = | { kind: 'MISSED', departureAt: string }
    | { kind: 'MISSED_BUS', leaveBy: string }
    | { kind: 'LATE', arriveBy: string }

/** What to say above an arrive-by answer nothing can meet: it is too late to go, or no train is early enough. */
export function arriveByNoticeOf(result: OtwResult, now: number): ArriveByNotice | null {
  if (!result.arriveBy) return null
  const timed = result.journeys.filter(journey => boardsAtOf(journey) !== null)
  const trains = timed.filter(journey => !journey.late).map(journey => boardsAtOf(journey)!)
  const buses = result.journeys.flatMap(journey => journey.leaveBy ?? [])
  if ([...trains, ...buses].some(at => !hasLeft(at, now))) return null

  const latestOf = (times: string[]) => times.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a))
  if (trains.length > 0) return { kind: 'MISSED', departureAt: latestOf(trains) }
  if (buses.length > 0) return { kind: 'MISSED_BUS', leaveBy: latestOf(buses) }
  return timed.length > 0 ? { kind: 'LATE', arriveBy: result.arriveBy } : null
}

/** Estimated length of a TJ journey, or null. Counts from the first boarding. */
export function estimatedDurationOf(journey: OtwJourney): string | null {
  const estimate = journey.estimate
  if (!estimate) return null
  const seconds = estimate.durationS - estimate.fromS
  return seconds > 0 ? formatEstimate(seconds) : null
}

/** Metres, or minutes when the distance is 0 (not measured). */
export const walkLength = (walk: Pick<WalkStep, 'distanceM' | 'durationS'>): string =>
  walk.distanceM ? `${walk.distanceM} m` : formatEstimate(walk.durationS)

/** The distance when there is no ride, else null. */
export function walkOnlyLength(journey: Pick<OtwJourney, 'steps'>): string | null {
  if (journey.steps.some(step => step.type === 'BOARD')) return null
  const walks = journey.steps.filter((step): step is WalkStep => step.type === 'WALK')
  if (walks.length === 0) return null
  return walkLength({
    distanceM: walks.every(walk => walk.distanceM) ? walks.reduce((sum, walk) => sum + walk.distanceM!, 0) : 0,
    durationS: walks.reduce((sum, walk) => sum + walk.durationS, 0)
  })
}

/** Badge order, price first. */
const LABEL_ORDER: FareJourneyLabel[] = ['CHEAPEST', 'FEWEST_CHANGES', 'LEAST_WALKING', 'SHORTEST_WAIT']

export function sortJourneyLabels(labels: readonly FareJourneyLabel[]): FareJourneyLabel[] {
  return LABEL_ORDER.filter(label => labels.includes(label))
}

/** More would be slivers, and would not fit the padding. */
export const ENDPOINT_ROUNDEL_MAX = 3

/** Which roundels to show: the ridden line once there is a route, else the stop's own lines. */
export function endpointRoundelLines(
  station: { operator: string, sortedLines: Line[] } | null,
  ridden: { line: Line, operator: string } | null,
  // How deep the stack may go.
  max: number = ENDPOINT_ROUNDEL_MAX
): { line: Line, operator: string }[] {
  // A ridden line is the answer, so no cap.
  if (ridden) return [ridden]
  const lines = station?.sortedLines ?? []
  // Drop from the front. The last one is on top, and must stay the same everywhere.
  return lines
    .slice(Math.max(0, lines.length - max))
    .map(line => ({ line, operator: station!.operator }))
}
