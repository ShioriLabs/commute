import type { FareJourneyDeparture, FareJourneyLabel, Line, OtwJourney } from '@commute/schemas'
import { formatEstimate } from 'utils/format'
import { boardsAtOf } from 'utils/journey-key'
import type { WalkStep } from './steps'

// Kept in a `.ts` so it is testable: vitest collects `.test.ts` only.

/**
 * A route's boardings that have not left yet, soonest first: the card's own
 * train, then the later ones that ride along with it in `departures.more`.
 *
 * Filtered against the clock rather than trusted as sent: home holds a body
 * for a whole departure slot, so the card's own train can be gone while the
 * next ones on the same route are still catchable. Empty for an untimed route,
 * which has no clock to show.
 */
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

/**
 * A TransJakarta journey's estimated duration as the card prints it, or null
 * when the API could not estimate one.
 *
 * Counted from the first boarding where a timed ride opens the journey
 * (`fromS`), so a train-then-bus card measures the same span as a fully timed
 * one beside it.
 */
export function estimatedDurationOf(journey: OtwJourney): string | null {
  const estimate = journey.estimate
  if (!estimate) return null
  const seconds = estimate.durationS - estimate.fromS
  return seconds > 0 ? formatEstimate(seconds) : null
}

/** A walk's length: metres, or minutes where the distance is not measured (0). */
export const walkLength = (walk: Pick<WalkStep, 'distanceM' | 'durationS'>): string =>
  walk.distanceM ? `${walk.distanceM} m` : formatEstimate(walk.durationS)

/** How far a journey with nothing to ride is, or null when it has a ride. */
export function walkOnlyLength(journey: Pick<OtwJourney, 'steps'>): string | null {
  if (journey.steps.some(step => step.type === 'BOARD')) return null
  const walks = journey.steps.filter((step): step is WalkStep => step.type === 'WALK')
  if (walks.length === 0) return null
  return walkLength({
    distanceM: walks.every(walk => walk.distanceM) ? walks.reduce((sum, walk) => sum + walk.distanceM!, 0) : 0,
    durationS: walks.reduce((sum, walk) => sum + walk.durationS, 0)
  })
}

/*
 * Badge order.
 *
 * The engine assigns labels in its own order (boardings, walking, wait, fare),
 * which puts price last — and price is what riders scan for first. A fixed order
 * also means two cards never disagree about which of their shared labels leads.
 */
const LABEL_ORDER: FareJourneyLabel[] = ['CHEAPEST', 'FEWEST_CHANGES', 'LEAST_WALKING', 'SHORTEST_WAIT']

export function sortJourneyLabels(labels: readonly FareJourneyLabel[]): FareJourneyLabel[] {
  return LABEL_ORDER.filter(label => labels.includes(label))
}

/**
 * How many of a stop's own lines an endpoint row will stack.
 *
 * Juanda serves eleven; three is where a stack stops being informative. Only
 * the anchor's code is readable — the ones behind it are a deck, saying "this
 * stop serves others" rather than enumerating them — and each is drawn smaller
 * than the last, so a fourth is a sliver too small to resolve as its own mark.
 * It would add width without adding a fact. The stack also grows leftward out
 * of the mark column into the card's padding, and three is what that headroom
 * holds.
 */
export const ENDPOINT_ROUNDEL_MAX = 3

/**
 * The roundels signing one end of the pair.
 *
 * Two different questions, depending on whether a route exists yet:
 *
 * Routed, this is "which line do you ride from here" and the answer is exactly
 * one — the journey named it, and the stop's other lines are not part of this
 * trip. Unrouted, there is no such answer to give, so the row says what the
 * STOP is instead: an interchange shows the lines it serves rather than
 * silently promoting whichever one sorts first, which is what made the single
 * roundel read as a claim about a route that had not been chosen.
 *
 * Each entry carries its own operator because the two cases disagree about it:
 * a ridden line takes the operator running it, which a cross-operator journey
 * can move away from the stop's own, while a stacked line is by definition the
 * stop's.
 */
export function endpointRoundelLines(
  station: { operator: string, sortedLines: Line[] } | null,
  ridden: { line: Line, operator: string } | null,
  /*
   * How deep the stack may go, for a caller with less room than the map rail.
   * The fare panel's fields are clipped by their card, so they ask for two where
   * the rail takes three — see ENDPOINT_ROUNDEL_MAX for what sets the default.
   */
  max: number = ENDPOINT_ROUNDEL_MAX
): { line: Line, operator: string }[] {
  // A ride has already answered "which line", so the cap does not apply: it
  // governs how many of a STOP's lines to show when nothing has.
  if (ridden) return [ridden]
  const lines = station?.sortedLines ?? []
  /*
   * Capped off the FRONT, keeping the tail.
   *
   * The last entry is the anchor — drawn on top, and the only one whose code can
   * be read. Dropping from the back would hand that readable slot to a different
   * line as the cap tightened, so Manggarai signed itself "C" on the map rail and
   * "B" in the fare panel: one stop, two answers, on surfaces a rider moves
   * between.
   */
  return lines
    .slice(Math.max(0, lines.length - max))
    .map(line => ({ line, operator: station!.operator }))
}
