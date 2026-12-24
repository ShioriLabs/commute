import type { FareResultStation, OtwJourney, OtwStep, OtwTap } from '@commute/schemas'
import type { DrawnLeg } from '~/lib/map-route-overlay'

/*
 * What the screens need out of a journey's `steps` (docs/trip-events.md). The
 * only place that regroups them: nothing else should walk the list.
 */

type StepOf<T extends OtwStep['type']> = Extract<OtwStep, { type: T }>
export type BoardStep = StepOf<'BOARD'>
export type RideStep = StepOf<'RIDE'>
export type AlightStep = StepOf<'ALIGHT'>
export type WalkStep = StepOf<'WALK'>
export type StayStep = StepOf<'STAY'>
export type GateStep = StepOf<'ENTER'> | StepOf<'EXIT'>

/** One time on board: get on, ride, get off. A train that renumbers on the way is still one ride. */
export interface Ride {
  /** The BOARD step's id, which `departures.byBoard` and train picks refer to. */
  id: string
  board: BoardStep
  alight: AlightStep
  line: RideStep['line']
  operator: RideStep['operator']
  serviceLines?: RideStep['serviceLines']
  headsign: RideStep['headsign']
  stops: RideStep['stops']
  /** Lined up with `stops`. */
  stopTimes?: RideStep['stopTimes']
  distanceM: number
  durationS?: number
  stays: StayStep[]
}

function rideOf(board: BoardStep, runs: readonly RideStep[], stays: StayStep[], alight: AlightStep): Ride {
  const first = runs[0]!
  const timed = runs.every(run => run.stopTimes)
  const lasts = runs.every(run => run.durationS !== undefined)
  return {
    id: board.id,
    board,
    alight,
    line: first.line,
    operator: first.operator,
    ...(first.serviceLines && { serviceLines: first.serviceLines }),
    headsign: first.headsign,
    // A run starts at the stop the one before it ended on.
    stops: runs.flatMap((run, i) => (i === 0 ? run.stops : run.stops.slice(1))),
    ...(timed && { stopTimes: runs.flatMap((run, i) => (i === 0 ? run.stopTimes! : run.stopTimes!.slice(1))) }),
    distanceM: runs.reduce((sum, run) => sum + run.distanceM, 0),
    ...(lasts && { durationS: runs.reduce((sum, run) => sum + run.durationS!, 0) }),
    stays
  }
}

/** The steps with each time on board folded into one entry. */
function grouped(steps: readonly OtwStep[]): (Ride | Exclude<OtwStep, BoardStep | RideStep | StayStep | AlightStep>)[] {
  const out: ReturnType<typeof grouped> = []
  let board: BoardStep | null = null
  let runs: RideStep[] = []
  let stays: StayStep[] = []
  for (const step of steps) {
    switch (step.type) {
      case 'BOARD':
        board = step
        runs = []
        stays = []
        break
      case 'RIDE':
        runs.push(step)
        break
      case 'STAY':
        stays.push(step)
        break
      case 'ALIGHT':
        if (board && runs.length > 0) out.push(rideOf(board, runs, stays, step))
        board = null
        break
      default:
        out.push(step)
    }
  }
  return out
}

const isRide = (entry: ReturnType<typeof grouped>[number]): entry is Ride => 'board' in entry

/** The rides of a journey, in order. */
export const ridesOf = (journey: Pick<OtwJourney, 'steps'>): Ride[] => grouped(journey.steps).filter(isRide)

/** What happens between two rides, or before the first and after the last. */
export type ChangeItem =
  | { kind: 'GATE', step: GateStep }
  /** Out of one gate and into the next without leaving the building. */
  | { kind: 'REGATE', id: string, station: FareResultStation }
  | { kind: 'FEE', step: GateStep, surcharge: NonNullable<OtwTap['surcharge']> }
  | { kind: 'WALK', step: WalkStep }

export type TimelineRow =
  | { type: 'RIDE', ride: Ride }
  | {
    type: 'CHANGE'
    items: ChangeItem[]
    /** Set when the rider changes vehicles in one station, with nothing outside it. */
    spot?: { walk?: WalkStep }
    before: Ride | null
    after: Ride | null
  }

/** The timeline: rides, and what the rider does between them. */
export function rowsOf(journey: Pick<OtwJourney, 'steps'>): TimelineRow[] {
  const entries = grouped(journey.steps)
  const rows: TimelineRow[] = []
  let before: Ride | null = null
  let pending: Exclude<(typeof entries)[number], Ride>[] = []

  const flush = (after: Ride | null) => {
    const items = pending.flatMap((step, i): ChangeItem[] => {
      if (step.type === 'WALK') return [{ kind: 'WALK', step }]
      // Its other half carries the pair.
      if (step.type === 'TAP') return step.tap.direction === 'OUT' ? [{ kind: 'REGATE', id: step.id, station: step.station }] : []
      if (step.tap?.surcharge) return [{ kind: 'FEE', step, surcharge: step.tap.surcharge }]
      // Tapping in to start and out to finish goes without saying; a door is worth naming.
      const opens = before === null && i === 0
      const closes = after === null && i === pending.length - 1
      if (!step.exit && (opens || closes || !step.tap)) return []
      return [{ kind: 'GATE', step }]
    })
    const sameStation = before !== null && after !== null && before.alight.station.id === after.board.station.id
    const onTheSpot = sameStation && pending.every(step => step.type === 'TAP' || (step.type === 'WALK' && step.from.id === step.to.id))
    if (onTheSpot) {
      const walk = items.find(item => item.kind === 'WALK')
      rows.push({
        type: 'CHANGE',
        items: items.filter(item => item.kind !== 'WALK'),
        spot: walk ? { walk: walk.step } : {},
        before,
        after
      })
    } else if (items.length > 0) {
      rows.push({ type: 'CHANGE', items, before, after })
    }
    pending = []
  }

  for (const entry of entries) {
    if (!isRide(entry)) {
      pending.push(entry)
      continue
    }
    flush(entry)
    rows.push({ type: 'RIDE', ride: entry })
    before = entry
  }
  flush(null)
  return rows
}

/** Where the journey really starts and ends, which can be another stop in the place asked for. */
export function endsOf(journey: Pick<OtwJourney, 'steps'>): { from: FareResultStation, to: FareResultStation } | null {
  const first = journey.steps[0]
  const last = journey.steps.at(-1)
  if (!first || !last) return null
  const startOf = (step: OtwStep) => (step.type === 'WALK' ? step.from : step.type === 'RIDE' ? step.stops[0]! : step.station)
  const endOf = (step: OtwStep) => (step.type === 'WALK' ? step.to : step.type === 'RIDE' ? step.stops.at(-1)! : step.station)
  return { from: startOf(first), to: endOf(last) }
}

export interface Fee {
  id: string
  label: string
  fare: number
  from: FareResultStation
  to: FareResultStation
}

/** Fees charged for passing through a station, with the two stations the passage joins. */
export function feesOf(journey: Pick<OtwJourney, 'steps'>): Fee[] {
  const ends = endsOf(journey)
  return rowsOf(journey).flatMap((row) => {
    if (row.type !== 'CHANGE' || !ends) return []
    return row.items.flatMap(item => (item.kind === 'FEE'
      ? [{
          id: item.step.id,
          ...item.surcharge,
          from: row.before?.alight.station ?? ends.from,
          to: row.after?.board.station ?? ends.to
        }]
      : []))
  })
}

/** A journey as the map draws it: in-station walks have nothing to draw. */
export function drawnLegsOf(journey: Pick<OtwJourney, 'steps'>): DrawnLeg[] {
  return grouped(journey.steps).flatMap((entry): DrawnLeg[] => {
    if (isRide(entry)) {
      return [{ type: 'RIDE', line: entry.line, operator: entry.operator, from: entry.board.station, to: entry.alight.station, stops: entry.stops }]
    }
    return entry.type === 'WALK' && entry.from.id !== entry.to.id ? [{ type: 'TRANSFER', from: entry.from, to: entry.to }] : []
  })
}
