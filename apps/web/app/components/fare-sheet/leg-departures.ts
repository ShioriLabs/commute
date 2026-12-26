import type { FareLegDeparture, OtwJourney, OtwStep } from '@commute/schemas'
import { formatClock } from 'utils/format'

// Pick another train on one ride, and move the later ones. Pure; never asks the server. Use the
// engine's `minChangeS`, never your own rule.

/** The engine never charges less. */
const FALLBACK_MIN_CHANGE_S = 60

/** Less spare time than this is tight. */
const TIGHT_SLACK_S = 2 * 60

/** Above this, show a ladder. */
export const CHIP_ROW_MAX = 4

/** Offer a train for a minute after it was due. */
const DEPARTED_GRACE_S = 60

/** Why it can't be picked: missed, or nothing connects from it. */
export type Blocked = 'MISSED' | 'NO_ONWARD'

export interface LegOption {
  departure: FareLegDeparture
  /** Null when it can be picked. */
  blocked: Blocked | null
  selected: boolean
  /** Seconds until the next leg's train. Null on the last leg, or without a connection. */
  gapToNextS: number | null
  /** Less than TIGHT_SLACK_S to spare. */
  tight: boolean
}

export interface TimedLeg {
  /** The BOARD step's id. */
  id: string
  chosen: FareLegDeparture
  /** At most CHIP_ROW_MAX trains, always including `chosen`. */
  options: LegOption[]
}

const seconds = (iso: string) => Date.parse(iso) / 1000

type Choice = NonNullable<OtwJourney['departures']>['byBoard'][number]

/** In riding order. */
const choicesOf = (journey: Pick<OtwJourney, 'departures'>): readonly Choice[] =>
  (journey.departures?.byBoard ?? []).filter(choice => choice.upcoming.length > 0)

/** Start at the first train that can be made, and keep the chosen one in view. */
function windowOf(options: readonly LegOption[]): LegOption[] {
  const reachable = options.findIndex(option => option.blocked !== 'MISSED')
  const selected = options.findIndex(option => option.selected)
  const start = Math.max(0, reachable, selected - CHIP_ROW_MAX + 1)
  return options.slice(start, start + CHIP_ROW_MAX)
}

const minChangeS = (choice: Choice): number => choice.minChangeS ?? FALLBACK_MIN_CHANGE_S

/** Spare seconds for a change; negative can't be made. Behind a crossing, `connectBy` decides. */
function slackS(arrivalS: number, next: FareLegDeparture, changeS: number): number {
  if (next.connectBy !== undefined) return seconds(next.connectBy) - arrivalS
  return seconds(next.departureAt) - (arrivalS + changeS)
}

const connects = (arrivalS: number, next: FareLegDeparture, changeS: number) => slackS(arrivalS, next, changeS) >= 0

const isTight = (slack: number) => slack < TIGHT_SLACK_S

/** Every timed ride with its options. Drops trains that left, and ignores picks that no longer connect. */
export function resolveTimedLegs(
  journey: Pick<OtwJourney, 'departures'>,
  picks: Readonly<Record<string, string>>,
  nowMs = Number.NEGATIVE_INFINITY
): TimedLeg[] {
  const goneBeforeS = nowMs / 1000 - DEPARTED_GRACE_S
  const choices = choicesOf(journey)
  const upcomingAt = (choice: Choice) => choice.upcoming.filter(departure => seconds(departure.departureAt) >= goneBeforeS)

  // Work back from the last leg: which trains can still finish the trip.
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
    // Every train has left, so stop here.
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
 * For an arrive-by answer: start on the planned train, the latest that makes it, not the first
 * listed. Once every train has left, keep showing them.
 */
export function resolveArriveByLegs(
  journey: Pick<OtwJourney, 'departures' | 'steps'>,
  picks: Readonly<Record<string, string>>,
  nowMs: number
): TimedLeg[] {
  const first = journey.steps.find(step => step.type === 'BOARD')
  const planned = first?.type === 'BOARD' && first.tripId ? { [first.id]: first.tripId, ...picks } : picks
  const timed = resolveTimedLegs(journey, planned, nowMs)
  return timed.length === choicesOf(journey).length ? timed : resolveTimedLegs(journey, planned)
}

/** Time between two rides, and whether it is tight. Null without both times. */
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

/** When the journey leaves and lands. Null without times. */
export function journeyClockOf(timed: readonly TimedLeg[]): { departureAt: string, arrivalAt: string } | null {
  const first = timed[0]
  const last = timed.at(-1)
  return first && last ? { departureAt: first.chosen.departureAt, arrivalAt: last.chosen.arrivalAt } : null
}

/**
 * The journey after the picks. Changed rides drop what only the planned train knew. The same object
 * when nothing changed.
 */
export function retimeJourney(journey: OtwJourney, timed: readonly TimedLeg[]): OtwJourney {
  const planned = new Map(journey.steps.flatMap(step => (step.type === 'BOARD' ? [[step.id, step.tripId] as const] : [])))
  const changed = new Map(timed.flatMap(({ id, chosen }) => (planned.has(id) && planned.get(id) !== chosen.tripId ? [[id, chosen] as const] : [])))
  if (changed.size === 0 || timed.length !== choicesOf(journey).length) return journey

  const steps: OtwStep[] = []
  let riding: FareLegDeparture | undefined
  for (const [index, step] of journey.steps.entries()) {
    // The crossing depends on the time, so a pick makes it unknown.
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
      // This train may not renumber, so join both runs.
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
  // `more` is relative to the original train.
  const departures = { ...journey.departures! }
  delete departures.more
  return { ...journey, steps, departures, ...(journey.arrivalAt && clock ? { arrivalAt: clock.arrivalAt } : {}) }
}

/** "Berangkat 4 mnt lagi", or null beyond an hour. */
export function leaveInLabel(departureAt: string, nowMs: number): string | null {
  const minutes = Math.floor((Date.parse(departureAt) - nowMs) / 60000)
  if (minutes < -1) return 'Sudah berangkat'
  if (minutes <= 0) return 'Berangkat sekarang'
  return minutes < 60 ? `Berangkat ${minutes} mnt lagi` : null
}

/** Minutes within the hour, else the clock. */
export function tileLead(departureAt: string, nowMs: number): { value: string, unit: 'menit' | null } {
  const minutes = Math.floor((Date.parse(departureAt) - nowMs) / 60000)
  if (minutes < -1) return { value: formatClock(departureAt), unit: null }
  if (minutes <= 0) return { value: 'Sekarang', unit: null }
  return minutes < 60 ? { value: String(minutes), unit: 'menit' } : { value: formatClock(departureAt), unit: null }
}
