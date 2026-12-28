import type { OtwJourney } from '@commute/schemas'
import { quantiseToSlot } from 'utils/departure-time'

/** When to walk out of the door, and for what. Times are ISO. */
export interface LeavePlan {
  journey: OtwJourney
  /** Null when a bus comes first, which has no timetable. */
  leaveAt: string | null
  boardsAt?: string
  arrivalAt?: string
  /** `leaveAt` is worked out for a bus, so say "sekitar". */
  approx: boolean
  /** Other times to leave for the same route, in the order to show. */
  others: string[]
}

const OTHERS_SHOWN = 2

/** In WIB, like the API's times. */
const wibIso = (ms: number): string => `${new Date(ms + 7 * 3_600_000).toISOString().slice(0, 19)}+07:00`
const leaveFor = (iso: string, minutes: number): number => Date.parse(iso) - minutes * 60_000

/** The first ride's trains. Empty when a bus comes first, even with a timed train after it. */
function boardingsOf(journey: OtwJourney): { departureAt: string, arrivalAt?: string }[] {
  const first = journey.steps.find(step => step.type === 'BOARD')
  if (first?.type !== 'BOARD' || !first.at) return []
  return [{ departureAt: first.at, ...(journey.arrivalAt === undefined ? {} : { arrivalAt: journey.arrivalAt }) }, ...(journey.departures?.more ?? [])]
}

/** From an arrive-by answer: the last chance to leave and still make it. Null when it has gone. */
export function planToArrive(journeys: readonly OtwJourney[], now: number, minutes: number): LeavePlan | null {
  let best: LeavePlan | null = null
  for (const journey of journeys) {
    if (journey.late) continue
    const boardings = boardingsOf(journey)
      .map(boarding => ({ ...boarding, leave: leaveFor(boarding.departureAt, minutes) }))
      .filter(boarding => boarding.leave >= now)
      .sort((a, b) => b.leave - a.leave)
    const [last, ...earlier] = boardings
    const plan: LeavePlan | null = last
      ? {
          journey,
          leaveAt: wibIso(last.leave),
          boardsAt: last.departureAt,
          ...(last.arrivalAt === undefined ? {} : { arrivalAt: last.arrivalAt }),
          approx: false,
          others: earlier.slice(0, OTHERS_SHOWN).map(boarding => wibIso(boarding.leave))
        }
      : journey.leaveBy && leaveFor(journey.leaveBy, minutes) >= now
        ? { journey, leaveAt: wibIso(leaveFor(journey.leaveBy, minutes)), approx: true, others: [] }
        : null
    if (plan && (!best || Date.parse(plan.leaveAt!) > Date.parse(best.leaveAt!))) best = plan
  }
  return best
}

/**
 * The trip that arrives first, leaving at `from` or later. Of two that arrive together, the later
 * one. Without any arrival, the first to leave, then a bus.
 */
export function planToLeave(journeys: readonly OtwJourney[], from: number, minutes: number): LeavePlan | null {
  const options = journeys
    .filter(journey => !journey.departures?.resumesAt)
    .flatMap(journey => boardingsOf(journey).map(boarding => ({
      journey, ...boarding, leave: leaveFor(boarding.departureAt, minutes), arrive: boarding.arrivalAt ? Date.parse(boarding.arrivalAt) : Infinity
    })))
    .filter(option => option.leave >= from)
    .sort((a, b) => (a.arrive === b.arrive ? (a.arrive === Infinity ? a.leave - b.leave : b.leave - a.leave) : a.arrive - b.arrive))
  const best = options[0]
  if (!best) {
    const bus = journeys.find(journey => !journey.departures?.resumesAt && boardingsOf(journey).length === 0)
    return bus ? { journey: bus, leaveAt: null, approx: false, others: [] } : null
  }
  return {
    journey: best.journey,
    leaveAt: wibIso(best.leave),
    boardsAt: best.departureAt,
    ...(best.arrivalAt === undefined ? {} : { arrivalAt: best.arrivalAt }),
    approx: false,
    others: options
      .filter(option => option.journey === best.journey && option.leave > best.leave)
      .map(option => option.leave)
      .sort((a, b) => a - b)
      .slice(0, OTHERS_SHOWN)
      .map(wibIso)
  }
}

/** The warning for a deadline. A late trip gets it even when nobody knows if a better one was missed. */
export function deadlineNoticeOf({ missed, late }: { missed: boolean, late: boolean }): string | null {
  if (late) return 'Udah gak keburu'
  return missed ? 'Udah mepet' : null
}

/**
 * When to ask again for, once an answer has nothing left: the restart, or when the rider gets to the
 * station if that is later. By slot, so the request holds still.
 */
export function nextAskAt({ answered, resumesAt, reachAt }: { answered: boolean, resumesAt: string | null, reachAt: number }): string | null {
  if (resumesAt && Date.parse(resumesAt) >= reachAt) return resumesAt
  return answered || resumesAt ? quantiseToSlot(new Date(reachAt)).toISOString() : null
}
