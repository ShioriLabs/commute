import type { FareLegDeparture, OperatorCode, OtwJourney, OtwStep } from '@commute/schemas'

// Journeys for the tests, in the shape /_internal/otw sends.

type NoId<T> = T extends unknown ? Omit<T, 'id'> : never

export const station = (id: string) => ({ id, name: id })

export interface RideFixture {
  line?: string
  stops?: string[]
  at?: string
  arrivesAt?: string
  tripId?: string
  upcoming?: FareLegDeparture[]
  minChangeS?: number
  board?: Partial<Extract<OtwStep, { type: 'BOARD' }>>
  run?: Partial<Extract<OtwStep, { type: 'RIDE' }>>
  /** Where the train renumbers, splitting the ride in two. */
  stayAt?: string
}

export type LegFixture = RideFixture | NoId<OtwStep>[]

/** Rides and the steps between them, with ids by position as the API makes them (`l0.board`). */
export function otwJourney(legs: LegFixture[], over: Partial<OtwJourney> = {}): OtwJourney {
  const steps: OtwStep[] = []
  const byBoard: NonNullable<OtwJourney['departures']>['byBoard'] = []
  const push = (leg: number, step: NoId<OtwStep>) => {
    const base = `l${leg}.${step.type.toLowerCase()}`
    let id = base
    for (let n = 2; steps.some(s => s.id === id); n++) id = `${base}${n}`
    steps.push({ id, ...step } as OtwStep)
  }
  legs.forEach((leg, index) => {
    if (Array.isArray(leg)) {
      for (const step of leg) push(index, step)
      return
    }
    const { line = 'KCI:C', stops = ['KCI-A', 'KCI-B'], stayAt } = leg
    const operator = line.slice(0, line.indexOf(':')) as OperatorCode
    push(index, { type: 'BOARD', station: station(stops[0]!), line, headsign: null, ...(leg.at && { at: leg.at }), ...(leg.tripId && { tripId: leg.tripId }), ...leg.board })
    const run = (ids: string[]) => push(index, { type: 'RIDE', line, operator, headsign: null, stops: ids.map(station), distanceM: 1000, ...leg.run })
    if (stayAt) {
      const split = stops.indexOf(stayAt)
      run(stops.slice(0, split + 1))
      push(index, { type: 'STAY', station: station(stayAt), continuesAs: { tripId: `${leg.tripId}+`, headsign: null } })
      run(stops.slice(split))
    } else {
      run(stops)
    }
    push(index, { type: 'ALIGHT', station: station(stops.at(-1)!), ...(leg.arrivesAt && { at: leg.arrivesAt }) })
    if (leg.upcoming) byBoard.push({ step: `l${index}.board`, upcoming: leg.upcoming, ...(leg.minChangeS !== undefined && { minChangeS: leg.minChangeS }) })
  })
  const { departures, ...rest } = over
  return {
    key: 'C.A-B',
    steps,
    segments: [],
    totalFare: 3000,
    totalDistanceM: 1000,
    transferCount: 0,
    labels: [],
    boardings: legs.filter(leg => !Array.isArray(leg)).length,
    walkDistanceM: 0,
    ...rest,
    ...(byBoard.length > 0 || departures ? { departures: { byBoard, ...departures } } : {})
  }
}
