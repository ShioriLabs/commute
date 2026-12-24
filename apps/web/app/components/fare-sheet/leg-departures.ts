import type { FareLegDeparture, OtwJourney, OtwStep } from '@commute/schemas'
import { formatClock } from 'utils/format'

/*
 * Choosing a different train on one ride, and what that does to the rides after
 * it. A ride goes by the id of its BOARD step, as in `departures.byBoard`. Pure and in a `.ts` so it is testable.
 *
 * The API anchors every ride's `upcoming` on the journey it timed, so
 * each list is "trains you can make if you caught the train before this one on
 * time". Picking a LATER train on one leg only pushes the legs after it later,
 * and the lists already contain everything they could move to. Nothing here
 * asks the server again.
 *
 * Whether a change can be made is the engine's call, not this file's: each
 * later ride carries `minChangeS`, the allowance the engine charged into it at
 * the rider's own pace, gates and in-station walking included. Copying that
 * rule here once let the client reject the engine's own connection for a brisk
 * rider and accept one it would refuse for a slow one.
 */

// `minChangeS` is optional in the schema; the engine never charges less than this.
const FALLBACK_MIN_CHANGE_S = 60

/** Spare time under this, beyond the change itself, makes a connection tight. */
const TIGHT_SLACK_S = 2 * 60

/** Past this many options a row of chips stops being scannable; use a ladder. */
export const CHIP_ROW_MAX = 4

/*
 * A train is gone a minute after it was due, the same grace leaveInLabel gives
 * "Berangkat sekarang", so the one at the platform now is still offered.
 */
const DEPARTED_GRACE_S = 60

/**
 * Why an option cannot be picked: the rider cannot reach it after the train
 * chosen before it, or nothing on a later leg connects from it.
 */
export type Blocked = 'MISSED' | 'NO_ONWARD'

export interface LegOption {
  departure: FareLegDeparture
  /** Null when the option can be picked. */
  blocked: Blocked | null
  selected: boolean
  /**
   * Seconds between getting off this train and boarding the next leg's earliest
   * train that still completes the journey. Null on the last timed leg, or when
   * nothing connects.
   */
  gapToNextS: number | null
  /** That change leaves less than TIGHT_SLACK_S beyond the engine's allowance. */
  tight: boolean
}

export interface TimedLeg {
  /** The ride's BOARD step id. */
  id: string
  chosen: FareLegDeparture
  /**
   * The trains to show, at most CHIP_ROW_MAX: only ones the rider can make,
   * always including `chosen`. The engine lists a
   * later leg long enough to connect from every train on the leg before it, so
   * showing all of it would turn every row into a ladder.
   */
  options: LegOption[]
}

const seconds = (iso: string) => Date.parse(iso) / 1000

type Choice = NonNullable<OtwJourney['departures']>['byBoard'][number]

/** The rides with trains to choose from, in riding order. */
const choicesOf = (journey: Pick<OtwJourney, 'departures'>): readonly Choice[] =>
  (journey.departures?.byBoard ?? []).filter(choice => choice.upcoming.length > 0)

/*
 * The part of options worth showing: from the first train the rider can make,
 * slid on where needed so the chosen one stays in view.
 *
 * Never the one just missed. It used to lead the row as a struck-through
 * "tak terkejar" chip, which spent a slot on a train nobody can take; like
 * Citymapper, the row is the trains you can ride, and it moves with the pick
 * on the leg before. The engine lists enough past every earlier train for the
 * row to stay full.
 */
function windowOf(options: readonly LegOption[]): LegOption[] {
  const reachable = options.findIndex(option => option.blocked !== 'MISSED')
  const selected = options.findIndex(option => option.selected)
  const start = Math.max(0, reachable, selected - CHIP_ROW_MAX + 1)
  return options.slice(start, start + CHIP_ROW_MAX)
}

const minChangeS = (choice: Choice): number => choice.minChangeS ?? FALLBACK_MIN_CHANGE_S

/*
 * Spare seconds when the previous ride lands at `arrivalS` and the rider goes
 * for `next`: negative means it cannot be made.
 *
 * Behind a level crossing the engine says outright how late that ride may land
 * (`connectBy`), because whether the crossing is open depends on the clock and
 * no fixed change can tell. Everywhere else the change allowance does.
 */
function slackS(arrivalS: number, next: FareLegDeparture, changeS: number): number {
  if (next.connectBy !== undefined) return seconds(next.connectBy) - arrivalS
  return seconds(next.departureAt) - (arrivalS + changeS)
}

const connects = (arrivalS: number, next: FareLegDeparture, changeS: number) => slackS(arrivalS, next, changeS) >= 0

const isTight = (slack: number) => slack < TIGHT_SLACK_S

/**
 * Every timed ride with its options, resolved against the rider's picks.
 *
 * `picks` maps a BOARD step id to a `tripId`. A pick that can no longer be made, or
 * that no later train connects from, is ignored and the leg falls back to the
 * earliest train that works, so a stale pick never produces a connection that
 * runs backwards in time or a journey that stops halfway.
 *
 * Trains that left before `nowMs` are dropped first. A "now" answer is timed
 * from the start of its slot and can be held for the whole of it, so at 18.33
 * it still listed the 18.24 and 18.29 as trains to catch. A leg with nothing
 * left ends the resolution there, and retimeJourney then keeps the journey as
 * it came until the next answer arrives.
 */
export function resolveTimedLegs(
  journey: Pick<OtwJourney, 'departures'>,
  picks: Readonly<Record<string, string>>,
  nowMs = Number.NEGATIVE_INFINITY
): TimedLeg[] {
  const goneBeforeS = nowMs / 1000 - DEPARTED_GRACE_S
  const choices = choicesOf(journey)
  const upcomingAt = (choice: Choice) => choice.upcoming.filter(departure => seconds(departure.departureAt) >= goneBeforeS)

  /*
   * Which trains on each leg can still finish the journey, worked back from the
   * last leg. Every train on the last leg can; a train on an earlier leg can if
   * some finishing train on the next leg leaves after it lands plus the change.
   * Without this, picking the last train on a leg whose next leg's list ends
   * sooner left no onward train, and the view fell apart into two journeys.
   */
  const finishing = new Map<Choice, ReadonlySet<string>>()
  for (let position = choices.length - 1; position >= 0; position--) {
    const choice = choices[position]!
    const next = choices[position + 1]
    const upcoming = upcomingAt(choice)
    if (next === undefined) {
      finishing.set(choice, new Set(upcoming.map(departure => departure.tripId)))
      continue
    }
    const nextFinishing = upcomingAt(next).filter(departure => finishing.get(next)!.has(departure.tripId))
    finishing.set(choice, new Set(upcoming
      .filter(departure => nextFinishing.some(onward => connects(seconds(departure.arrivalAt), onward, minChangeS(next))))
      .map(departure => departure.tripId)))
  }

  const resolved: TimedLeg[] = []
  let previousArrivalS: number | null = null

  for (const [position, choice] of choices.entries()) {
    const upcoming = upcomingAt(choice)
    const landedS: number | null = previousArrivalS
    const blockedOf = (departure: FareLegDeparture): Blocked | null => {
      if (landedS !== null && !connects(landedS, departure, minChangeS(choice))) return 'MISSED'
      return finishing.get(choice)!.has(departure.tripId) ? null : 'NO_ONWARD'
    }

    const picked = upcoming.find(departure => departure.tripId === picks[choice.step] && blockedOf(departure) === null)
    const chosen = picked ?? upcoming.find(departure => blockedOf(departure) === null)
    // Nothing usable: every train listed has left. Stop rather than
    // emit a connection that runs backwards; the caller keeps the trains it had.
    if (!chosen) break

    const next = choices[position + 1]
    const change = next === undefined ? 0 : minChangeS(next)
    const nextUpcoming = next === undefined
      ? []
      : upcomingAt(next).filter(departure => finishing.get(next)!.has(departure.tripId))
    const options = upcoming.map((departure): LegOption => {
      const nextTrain = nextUpcoming.find(onward => connects(seconds(departure.arrivalAt), onward, change))
      const gapToNextS = nextTrain ? seconds(nextTrain.departureAt) - seconds(departure.arrivalAt) : null
      return {
        departure,
        blocked: blockedOf(departure),
        selected: departure.tripId === chosen.tripId,
        gapToNextS,
        tight: nextTrain !== undefined && isTight(slackS(seconds(departure.arrivalAt), nextTrain, change))
      }
    })

    resolved.push({ id: choice.step, chosen, options: windowOf(options) })
    previousArrivalS = seconds(chosen.arrivalAt)
  }
  return resolved
}

/**
 * The time between getting off one ride and boarding the next, with whether it
 * is tight. Null when either is untimed: a gap with one end unknown is not a number.
 */
export function changeBetween(
  journey: Pick<OtwJourney, 'departures'>,
  timed: readonly TimedLeg[],
  beforeId: string,
  afterId: string
): { gapS: number, tight: boolean } | null {
  const before = timed.find(leg => leg.id === beforeId)
  const after = timed.find(leg => leg.id === afterId)
  const choice = choicesOf(journey).find(entry => entry.step === afterId)
  if (!before || !after || !choice) return null
  const arrivalS = seconds(before.chosen.arrivalAt)
  const gapS = seconds(after.chosen.departureAt) - arrivalS
  return { gapS, tight: isTight(slackS(arrivalS, after.chosen, minChangeS(choice))) }
}

/**
 * The journey's own clock after the picks: when it leaves and when it lands.
 * Null when no ride leg is timed.
 */
export function journeyClockOf(timed: readonly TimedLeg[]): { departureAt: string, arrivalAt: string } | null {
  const first = timed[0]
  const last = timed.at(-1)
  return first && last ? { departureAt: first.chosen.departureAt, arrivalAt: last.chosen.arrivalAt } : null
}

/*
 * The journey as the rider's picks have re-timed it, so every surface that
 * reads a journey (the plate, the timeline, the clock line) agrees with the
 * train they chose rather than the one the API caught.
 *
 * A changed ride loses what only the planned train knew: stop times, whether it
 * is the last one, where it renumbers, and a car position that depends on the
 * hour. Absent means "unknown" and the UI omits it, the schema's own rule.
 *
 * Unchanged, as the same object, when nothing was picked or the picks could not
 * be resolved for every timed ride — a half re-timed journey would print an
 * arrival that skipped one.
 */
export function retimeJourney(journey: OtwJourney, timed: readonly TimedLeg[]): OtwJourney {
  const planned = new Map(journey.steps.flatMap(step => (step.type === 'BOARD' ? [[step.id, step.tripId] as const] : [])))
  const changed = new Map(timed.flatMap(({ id, chosen }) => (planned.has(id) && planned.get(id) !== chosen.tripId ? [[id, chosen] as const] : [])))
  if (changed.size === 0 || timed.length !== choicesOf(journey).length) return journey

  const steps: OtwStep[] = []
  let riding: FareLegDeparture | undefined
  for (const [index, step] of journey.steps.entries()) {
    // How to cross Sudirman's tracks depends on when the rider gets there, so any pick makes it unknown.
    if (step.type === 'WALK' && (step.via === 'CROSSING' || (step.via && journey.steps[index - 1]?.type === 'ENTER'))) continue
    if (step.type === 'BOARD') riding = changed.get(step.id)
    if (!riding) {
      steps.push(step)
      continue
    }
    if (step.type === 'BOARD') {
      const board = {
        ...step,
        line: riding.line,
        headsign: riding.headsign ?? step.headsign,
        at: riding.departureAt,
        tripId: riding.tripId
      }
      delete board.lastService
      if (board.carPositionWindows) {
        delete board.carPosition
        delete board.carPositionFor
        delete board.carPositionWindows
      }
      steps.push(board)
    } else if (step.type === 'RIDE') {
      const before = steps.at(-1)
      // Past a STAY this train may not make: one run, not two.
      if (before?.type === 'RIDE') {
        steps[steps.length - 1] = { ...before, stops: [...before.stops, ...step.stops.slice(1)], distanceM: before.distanceM + step.distanceM }
        continue
      }
      const run = {
        ...step,
        line: riding.line,
        headsign: riding.headsign ?? step.headsign,
        durationS: seconds(riding.arrivalAt) - seconds(riding.departureAt)
      }
      delete run.stopTimes
      steps.push(run)
    } else if (step.type === 'ALIGHT') {
      steps.push({ ...step, at: riding.arrivalAt })
      riding = undefined
    }
  }

  const clock = journeyClockOf(timed)
  /*
   * `more` is dropped: it lists the route's other boardings relative to the train
   * the API caught, so after a pick it would name the train the rider just chose
   * as a "later" one.
   */
  const departures = { ...journey.departures! }
  delete departures.more
  return { ...journey, steps, departures, ...(journey.arrivalAt && clock ? { arrivalAt: clock.arrivalAt } : {}) }
}

/**
 * "Berangkat 4 mnt lagi", or null when the departure is more than an hour away
 * and the clock alone says it better.
 */
export function leaveInLabel(departureAt: string, nowMs: number): string | null {
  const minutes = Math.floor((Date.parse(departureAt) - nowMs) / 60000)
  if (minutes < -1) return 'Sudah berangkat'
  if (minutes <= 0) return 'Berangkat sekarang'
  return minutes < 60 ? `Berangkat ${minutes} mnt lagi` : null
}

/** A departure tile's big figure: minutes inside the hour, else the clock. */
export function tileLead(departureAt: string, nowMs: number): { value: string, unit: 'menit' | null } {
  const minutes = Math.floor((Date.parse(departureAt) - nowMs) / 60000)
  if (minutes <= 0) return { value: 'Sekarang', unit: null }
  return minutes < 60 ? { value: String(minutes), unit: 'menit' } : { value: formatClock(departureAt), unit: null }
}
