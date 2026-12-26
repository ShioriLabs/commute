import type { OtwJourney } from '@commute/schemas'

/** Null when untimed. */
export function boardsAtOf(journey: Pick<OtwJourney, 'steps'>): string | null {
  for (const step of journey.steps) {
    if (step.type === 'BOARD' && step.at) return step.at
  }
  return null
}

/** As `HHMM` in WIB, for `?jt=`: which train of the route was tapped. `?at=` is too coarse. */
export function boardingClock(isoInstant: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Jakarta'
  }).formatToParts(new Date(isoInstant))
  const part = (type: string) => parts.find(p => p.type === type)?.value ?? '00'
  return `${part('hour')}${part('minute')}`
}

/** Null when the route is gone, so callers show the first. With `boardsAt`, prefer the train at that time. */
export function findJourneyByKey(journeys: readonly OtwJourney[], key: string | null, boardsAt: string | null = null): number | null {
  if (!key) return null
  if (boardsAt) {
    const exact = journeys.findIndex((journey) => {
      const at = boardsAtOf(journey)
      return journey.key === key && at !== null && boardingClock(at) === boardsAt
    })
    if (exact >= 0) return exact
  }
  const index = journeys.findIndex(journey => journey.key === key)
  return index >= 0 ? index : null
}
