import type { FareJourneyDeparture, OtwJourney } from '@commute/schemas'
import { boardsAtOf } from 'utils/journey-key'
import { liveDeparturesOf } from '~/components/fare-sheet/journeys'

/**
 * One row per route, by its next live boarding, since cached trains may have left. Untimed routes
 * follow in the planner's order. Leave out routes with `resumesAt`; they are over.
 */
export interface UpcomingRow {
  journey: OtwJourney
  /** Soonest first. Empty when untimed. */
  departures: FareJourneyDeparture[]
}

export function upcomingJourneys(journeys: readonly OtwJourney[], now: number, limit: number): UpcomingRow[] {
  const timed: UpcomingRow[] = []
  const untimed: UpcomingRow[] = []
  for (const journey of journeys) {
    // Over for the night. See resumeTimeOf.
    if (journey.departures?.resumesAt) continue
    if (boardsAtOf(journey) === null) {
      untimed.push({ journey, departures: [] })
      continue
    }
    const departures = liveDeparturesOf(journey, now)
    if (departures.length > 0) timed.push({ journey, departures })
  }
  timed.sort((a, b) => Date.parse(a.departures[0]!.departureAt) - Date.parse(b.departures[0]!.departureAt))
  return [...timed, ...untimed].slice(0, limit)
}

/** The earliest restart, for "mulai lagi HH.MM". Null when none says. */
export function resumeTimeOf(journeys: readonly OtwJourney[]): string | null {
  let earliest: string | null = null
  for (const journey of journeys) {
    const resumesAt = journey.departures?.resumesAt
    if (resumesAt && (earliest === null || Date.parse(resumesAt) < Date.parse(earliest))) earliest = resumesAt
  }
  return earliest
}
