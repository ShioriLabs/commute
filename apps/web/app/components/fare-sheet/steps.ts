import type { FareResultStation, OtwJourney, OtwStep, OtwTap } from '@commute/schemas'
import type { DrawnLeg } from '~/lib/map-route-overlay'

// Regroups a journey's `steps` for the screens. Never walk the list elsewhere. See docs/trip-events.md.

type StepOf<T extends OtwStep['type']> = Extract<OtwStep, { type: T }>
export type BoardStep = StepOf<'BOARD'>
export type RideStep = StepOf<'RIDE'>
export type AlightStep = StepOf<'ALIGHT'>
export type WalkStep = StepOf<'WALK'>
export type StayStep = StepOf<'STAY'>
export type GateStep = StepOf<'ENTER'> | StepOf<'EXIT'>

/** One time on board, even when the train renumbers. */
export interface Ride {
  /** The BOARD step's id, as in `departures.byBoard`. */
  id: string
  board: BoardStep
  alight: AlightStep
  line: RideStep['line']
  operator: RideStep['operator']
  serviceLines?: RideStep['serviceLines']
  headsign: RideStep['headsign']
  stops: RideStep['stops']
  /** Matches `stops`. */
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
    // Runs share the stop between them.
    stops: runs.flatMap((run, i) => (i === 0 ? run.stops : run.stops.slice(1))),
    ...(timed && { stopTimes: runs.flatMap((run, i) => (i === 0 ? run.stopTimes! : run.stopTimes!.slice(1))) }),
    distanceM: runs.reduce((sum, run) => sum + run.distanceM, 0),
    ...(lasts && { durationS: runs.reduce((sum, run) => sum + run.durationS!, 0) }),
    stays
  }
}

/** One entry per time on board. */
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

/** In order. */
export const ridesOf = (journey: Pick<OtwJourney, 'steps'>): Ride[] => grouped(journey.steps).filter(isRide)

/** What happens between, before or after rides. */
export type ChangeItem =
  | { kind: 'GATE', step: GateStep }
  // Through two gates in one building.
  | { kind: 'REGATE', id: string, station: FareResultStation }
  | { kind: 'FEE', step: GateStep, surcharge: NonNullable<OtwTap['surcharge']> }
  | { kind: 'WALK', step: WalkStep }

export type TimelineRow =
  | { type: 'RIDE', ride: Ride }
  | {
    type: 'CHANGE'
    items: ChangeItem[]
    /** Set when changing within one station. */
    spot?: { walk?: WalkStep }
    before: Ride | null
    after: Ride | null
  }

/** Rides and what is between them. */
export function rowsOf(journey: Pick<OtwJourney, 'steps'>): TimelineRow[] {
  const entries = grouped(journey.steps)
  const rows: TimelineRow[] = []
  let before: Ride | null = null
  let pending: Exclude<(typeof entries)[number], Ride>[] = []

  const flush = (after: Ride | null) => {
    const items = pending.flatMap((step, i): ChangeItem[] => {
      if (step.type === 'WALK') return [{ kind: 'WALK', step }]
      // The other half has the pair.
      if (step.type === 'TAP') return step.tap.direction === 'OUT' ? [{ kind: 'REGATE', id: step.id, station: step.station }] : []
      if (step.tap?.surcharge) return [{ kind: 'FEE', step, surcharge: step.tap.surcharge }]
      // Skip the first tap in and last tap out, but name a door.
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

/** The real ends, which can be another stop of the place. */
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

/** Fees for passing through a station, with its two ends. */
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

/** For the map; walks inside a station aren't drawn. */
export function drawnLegsOf(journey: Pick<OtwJourney, 'steps'>): DrawnLeg[] {
  return grouped(journey.steps).flatMap((entry): DrawnLeg[] => {
    if (isRide(entry)) {
      return [{ type: 'RIDE', line: entry.line, operator: entry.operator, from: entry.board.station, to: entry.alight.station, stops: entry.stops }]
    }
    return entry.type === 'WALK' && entry.from.id !== entry.to.id ? [{ type: 'TRANSFER', from: entry.from, to: entry.to }] : []
  })
}
