import { describe, expect, it } from 'vitest'
import type { FareContext, PaymentMethod } from '@commute/constants'
import { OtwResultSchema, type FareJourney, type TripResult } from '@commute/schemas'
import * as v from 'valibot'
import { loadGraph, transferSeconds, type TripPattern, type Tsundere, type WalkingPreference } from '@commute/tsundere'
import { estimateInputs } from 'routes/fares'
import { searchTrips } from 'routes/internal'
import { arriveByContext, arriveByTrips, parseArriveBy } from 'utils/arrive-by'
import { atSecondsOfDay, secondsSinceLocalMidnight, serviceDay } from 'utils/fare'
import { assembleJourney, planJourney, stationNamer } from 'utils/fare-journey'
import { clockOnce, hasTjRide, toRouteLegs } from 'utils/journey-times'
import { toOtwResult } from 'utils/otw-steps'
import { places, router } from '../routes/trips.snapshot'

const wibTime = (iso: string | undefined) => iso?.slice(11, 16)

function ask(from: string, to: string, by: string, { modes, paymentMethod = 'STORED_VALUE', walking }: { modes?: 'rail', paymentMethod?: PaymentMethod, walking?: WalkingPreference } = {}) {
  const deadline = new Date(`${by}:00+07:00`)
  const context = arriveByContext(deadline, paymentMethod)
  const namer = stationNamer([])
  const { journeys } = searchTrips(router, from, to, { places, context, observed: true, ...(modes && { modes }), ...(walking && { walking }) })
  const untimed: TripResult = {
    from: namer.ref(from),
    to: namer.ref(to),
    journeys: journeys.map(j => assembleJourney(planJourney(j.legs, j.criteria, j.labels, context), namer, context))
  }
  const result = arriveByTrips(untimed, router, context, deadline, walking, { mode: 'sort', ...estimateInputs(context, true) })
  return { ...result, context, deadline }
}

const boardsAt = (journey: FareJourney) => journey.legs.find(leg => leg.type === 'RIDE' && leg.departureAt) as { departureAt: string } | undefined
const rides = (journey: FareJourney) => journey.legs.flatMap(leg => (leg.type === 'RIDE' ? [leg] : []))
const isTimed = (journey: FareJourney) => journey.arrivalAt !== undefined
/** Walks after the last ride, which `arrivalAt` leaves out. */
const tailMs = (journey: FareJourney) => {
  const { legs } = toRouteLegs(journey.legs)
  const last = legs.findLastIndex(leg => leg.type === 'RIDE')
  return legs.slice(last + 1).reduce((sum, leg) => sum + (leg.type === 'TRANSFER' ? transferSeconds(leg) : 0), 0) * 1000
}

describe('arriveByContext', () => {
  const at = (deadline: string) => arriveByContext(new Date(deadline), 'STORED_VALUE').departureAt.getTime()
  const time = (iso: string) => Date.parse(iso)

  it('searches an hour before the deadline', () => {
    expect(at('2026-12-28T08:30:00+07:00')).toBe(time('2026-12-28T07:30:00+07:00'))
  })
  it('stays inside hours when every line runs', () => {
    expect(at('2026-12-28T05:00:00+07:00')).toBe(time('2026-12-28T06:00:00+07:00'))
    expect(at('2026-12-28T23:30:00+07:00')).toBe(time('2026-12-28T21:00:00+07:00'))
  })
  it('keeps a deadline before 03:00 on the night before', () => {
    expect(at('2026-12-28T00:30:00+07:00')).toBe(time('2026-12-27T21:00:00+07:00'))
    expect(at('2026-12-28T03:00:00+07:00')).toBe(time('2026-12-28T06:00:00+07:00'))
  })
  it('reads a bad deadline as none', () => {
    expect(parseArriveBy('besok')).toBeNull()
    expect(parseArriveBy(undefined)).toBeNull()
  })
})

const PAIRS: [string, string][] = [
  ['KCI-BOO', 'MRTJ-LBB'], // a walk between operators
  ['KCI-BKS', 'KCI-SUD'],
  ['KCI-CKR', 'KCI-PSE'], // same-line changes
  ['KCI-CKR', 'KCI-TNG'],
  ['LRTJBDB-JTM', 'KCI-MRI'], // the Sudirman crossing
  ['LRTJBDB-JTM', 'KCI-BOO'],
  ['KCI-MRI', 'LRTJBDB-HAL'],
  ['MRTJ-BLA', 'KCI-RK'],
  ['KCI-BKS', 'KCI-BST'], // the separately gated airport line
  ['MRTJ-LBB', 'MRTJ-BHI'],
  ['LRTJ-VEL', 'LRTJ-PGD'],
  ['MRTJ-LBB', 'KCI-SUD'], // a walk after the last train
  ['LRTJBDB-DKA', 'KCI-MRI'], // the crossing, before the first train
  ['LRTJBDB-DKA', 'KCI-TNG']
]
const DAYS = ['2026-12-28', '2027-01-03', '2027-01-09']
const CLOCKS = ['05:20', '06:45', '08:30', '09:05', '12:00', '17:35', '21:10', '23:40']

describe('the contract, on the real network', () => {
  it('leaves on the last train that makes it: every later one arrives after the deadline', () => {
    let checked = 0
    let late = 0
    for (const [from, to] of PAIRS) for (const day of DAYS) for (const clock of CLOCKS) {
      const { journeys, context, deadline } = ask(from, to, `${day}T${clock}`, { modes: 'rail' })
      const where = `${from} > ${to} by ${day} ${clock}`
      for (const journey of journeys.filter(isTimed)) {
        const limit = deadline.getTime() - tailMs(journey)
        const boards = Date.parse(boardsAt(journey)!.departureAt)
        const arrives = Date.parse(journey.arrivalAt!)
        if (journey.late) {
          late++
          expect(arrives, where).toBeGreaterThan(limit)
          continue
        }
        checked++
        expect(arrives, where).toBeLessThanOrEqual(limit)

        // Setting off at any minute, no later train makes it.
        const route = toRouteLegs(journey.legs)
        const boardS = (boards - atSecondsOfDay(context.departureAt, 0).getTime()) / 1000
        const base = atSecondsOfDay(context.departureAt, 0).getTime()
        for (let startS = boardS - 20 * 60; startS < boardS + 90 * 60; startS += 60) {
          const next = clockOnce(route, router, context, startS)
          if (!next || next.arrivalS === null || base + next.arrivalS * 1000 > limit) continue
          expect(next.departureS, `${where}: a later train also makes it`).toBeLessThanOrEqual(boardS)
        }

        // Safer trains leave and arrive earlier each time.
        const all = [{ departureAt: boardsAt(journey)!.departureAt, arrivalAt: journey.arrivalAt }, ...(journey.moreDepartures ?? [])]
        for (let i = 1; i < all.length; i++) {
          expect(Date.parse(all[i]!.departureAt), where).toBeLessThan(Date.parse(all[i - 1]!.departureAt))
          expect(Date.parse(all[i]!.arrivalAt!), where).toBeLessThan(Date.parse(all[i - 1]!.arrivalAt!))
        }
        expect(all.length).toBeLessThanOrEqual(4)

        // The last ride lists only trains that make it, the first only the boardings on offer.
        expect(rides(journey).at(-1)!.upcomingDepartures!.every(train => Date.parse(train.arrivalAt) <= limit), where).toBe(true)
        const firstTrains = rides(journey)[0]!.upcomingDepartures!
        expect(firstTrains.map(train => train.departureAt), where).toEqual(all.map(train => train.departureAt).reverse())
      }
    }
    expect(checked).toBeGreaterThan(300)
    expect(late).toBeGreaterThan(0)
  }, 60_000)

  it('puts the latest departure first, then late rows, then rows without times', () => {
    for (const [from, to] of [...PAIRS, ['KCI-MRI', 'TJ-H00069P'], ['KCI-BKS', 'MRTJ-BLA']] as [string, string][]) {
      const { journeys } = ask(from, to, '2026-12-28T08:30')
      const group = (j: FareJourney) => (!isTimed(j) ? 2 : j.late ? 1 : 0)
      const groups = journeys.map(group)
      expect(groups).toEqual([...groups].sort())
      const departures = journeys.filter(j => group(j) === 0).map(j => Date.parse(boardsAt(j)!.departureAt))
      expect(departures).toEqual([...departures].sort((a, b) => b - a))
    }
  })

  it('keeps clock times off journeys with a bus, but estimates them', () => {
    const { journeys } = ask('KCI-BOO', 'TJ-H00069P', '2026-12-28T08:30')
    const buses = journeys.filter(hasTjRide)
    expect(buses.length).toBeGreaterThan(0)
    for (const bus of buses) {
      expect(rides(bus).every(leg => leg.departureAt === undefined)).toBe(true)
      expect(bus.arrivalAt).toBeUndefined()
    }
    expect(buses.some(bus => bus.estimate && bus.estimate.durationS > bus.estimate.fromS)).toBe(true)
  })

  it('answers a deadline after midnight with a train from the night before', () => {
    const [first] = ask('KCI-MRI', 'KCI-BOO', '2026-12-29T00:30', { modes: 'rail' }).journeys
    expect(boardsAt(first!)!.departureAt.slice(0, 10)).toBe('2026-12-28')
    expect(Date.parse(first!.arrivalAt!)).toBeLessThanOrEqual(Date.parse('2026-12-29T00:30:00+07:00'))
    expect(Date.parse(first!.arrivalAt!)).toBeGreaterThan(Date.parse('2026-12-28T23:00:00+07:00'))
  })

  it('uses the first train, marked late, for a deadline before it arrives', () => {
    const [first] = ask('KCI-BOO', 'KCI-JAKK', '2026-12-28T04:30', { modes: 'rail' }).journeys
    expect(first!.late).toBe(true)
    expect(Date.parse(first!.arrivalAt!)).toBeGreaterThan(Date.parse('2026-12-28T04:30:00+07:00'))
  })

  it('charges LRT Jabodebek by when the rider boards, not when the deadline is', () => {
    const fareBy = (clock: string) => {
      const journey = ask('LRTJBDB-JTM', 'LRTJBDB-DKA', `2027-01-12T${clock}`, { modes: 'rail' }).journeys[0]!
      return { boards: wibTime(boardsAt(journey)!.departureAt)!, total: journey.totalFare, segment: journey.segments[0]!.fare }
    }
    // Searched at 08:58, boarded after 09:00.
    const after = fareBy('09:58')
    expect(after.boards >= '09:00').toBe(true)
    expect(after).toMatchObject({ total: 10000, segment: 10000 })
    const during = fareBy('09:20')
    expect(during.boards < '09:00').toBe(true)
    expect(during.total).toBeGreaterThan(10000)
    expect(during.total).toBe(during.segment)
  })

  it('sends the deadline and late rows as steps too', () => {
    const { from, to, journeys, arriveBy } = ask('KCI-BOO', 'KCI-JAKK', '2026-12-28T04:30', { modes: 'rail' })
    const otw = toOtwResult({ from, to, journeys, arriveBy }, { inside: false })
    expect(v.parse(OtwResultSchema, otw)).toEqual(otw)
    expect(otw.arriveBy).toBe('2026-12-28T04:30:00+07:00')
    expect(otw.journeys[0]!.late).toBe(true)
  })

  it('stays on one service day', () => {
    const { context } = ask('KCI-MRI', 'KCI-BOO', '2026-12-29T00:30')
    expect(serviceDay(context.departureAt)).toBe('WD')
    expect(secondsSinceLocalMidnight(context.departureAt)).toBe(21 * 3600)
  })
})

describe('arriveByTrips on a small timetable', () => {
  const station = (id: string) => ({ id, name: id })
  const t = (h: number, m: number) => h * 3600 + m * 60
  const ALL = 0b111
  const stops = ['KCI-CKR', 'KCI-BKS', 'KCI-KLDB', 'KCI-PSE']
  const engine = (trips: TripPattern[]): Tsundere => loadGraph({
    edges: stops.slice(1).map((id, i) => ({ lineCode: 'C', fromStationId: stops[i]!, toStationId: id, distance: 5000 })),
    transfers: [],
    trips
  })
  const train = (id: string, stationIds: string[], ...departuresS: number[]): TripPattern => ({ lineCode: 'C', stationIds, trips: [{ id, dayMask: ALL, departuresS }] })
  const card = {
    legs: [{
      type: 'RIDE', line: 'KCI:C', operator: 'KCI', from: station('KCI-CKR'), to: station('KCI-PSE'),
      stationCount: 4, stops: stops.map(station), headsign: null, distanceM: 15000
    }],
    segments: [], totalFare: 3000, totalDistanceM: 15000, transferCount: 0, labels: [], boardings: 1, walkDistanceM: 0
  } as unknown as FareJourney
  const result = { from: station('KCI-CKR'), to: station('KCI-PSE'), journeys: [card] } as unknown as TripResult
  const run = (trips: TripPattern[], by: string) => {
    const deadline = new Date(`2026-12-28T${by}:00+07:00`)
    return arriveByTrips(result, engine(trips), arriveByContext(deadline, 'STORED_VALUE') as FareContext, deadline).journeys
  }
  const tripIds = (journey: FareJourney) => rides(journey).map(leg => leg.tripId)

  const through = train('6019', stops, t(7, 0), t(7, 10), t(7, 20), t(7, 40))
  const short = train('5047', stops.slice(0, 2), t(7, 20), t(7, 30))
  const origin = train('6015', stops.slice(1), t(7, 36), t(7, 44), t(7, 56))

  it('takes a train that arrives exactly on the deadline', () => {
    expect(run([through], '07:40')[0]!.late).toBeUndefined()
    expect(run([through], '07:39')[0]!.late).toBe(true)
  })

  it('offers a same-line change that lets the rider leave later', () => {
    const rows = run([through, short, origin], '08:00')
    expect(rows.map(tripIds)).toEqual([['5047', '6015'], ['6019']])
    expect(rows[0]!.boardings).toBe(2)
  })

  it('leaves the change out when it misses the deadline', () => {
    expect(run([through, short, origin], '07:50').map(tripIds)).toEqual([['6019']])
  })

  it('uses the change when no single train runs through', () => {
    expect(run([short, origin], '08:00').map(tripIds)).toEqual([['5047', '6015']])
  })

  it('keeps an untimed route when it is the only answer', () => {
    const rows = run([], '08:00')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.arrivalAt).toBeUndefined()
    expect(rows[0]!.late).toBeUndefined()
  })
})
