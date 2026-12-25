import { describe, expect, it } from 'vitest'
import * as v from 'valibot'
import type { FareContext, PaymentMethod } from '@commute/constants'
import { OtwResultSchema, type FareResultRideLeg, type OtwJourney, type OtwResult, type OtwStep, type TripResult } from '@commute/schemas'
import type { WalkingPreference } from '@commute/tsundere'
import { journeyKey } from '@commute/constants'
import { estimateInputs } from 'routes/fares'
import { searchTrips } from 'routes/internal'
import { assembleJourney, planJourney, stationNamer } from 'utils/fare-journey'
import { retimeTrips } from 'utils/journey-times'
import { stripWalkHops } from 'utils/merge-walks'
import { toOtwResult } from 'utils/otw-steps'
import { transferExitResolver } from 'utils/transfer-exits'
import { ROUTE_CASES } from './trips.regression.cases'
import { places, router } from './trips.snapshot'

/*
 * /_internal/otw on real journeys: the network snapshot, the committed
 * timetable, and the same functions the endpoint calls. See docs/trip-events.md.
 */

// The snapshot has no doors; these two stand in for the pinned rows.
const door = (id: string) => ({ id, ref: id.split(':')[1]!, name: null, signs: null })
const exitsOf = transferExitResolver([
  { fromStationId: 'KCI-SUD', toStationId: 'LRTJBDB-DKA', fromExit: door('KCI-SUD:C'), toExit: door('LRTJBDB-DKA:B') },
  { fromStationId: 'KCI-SUD', toStationId: 'MRTJ-DKA', fromExit: door('KCI-SUD:B'), toExit: door('MRTJ-DKA:D') }
] as Parameters<typeof transferExitResolver>[0])

interface Ask {
  at?: string
  walking?: WalkingPreference
  paymentMethod?: PaymentMethod
  inside?: boolean
}

function ask(from: string, to: string, { at = '07:30', walking, paymentMethod = 'STORED_VALUE', inside = false }: Ask = {}) {
  const context = { paymentMethod, departureAt: new Date(at.length > 5 ? at : `2026-12-28T${at}:00+07:00`) } as FareContext
  const namer = stationNamer([])
  const { journeys } = searchTrips(router, from, to, { places, context, observed: true, ...(walking && { walking }) })
  const plans = journeys.map(j => planJourney(j.legs, j.criteria, j.labels, context))
  const time = (notes: boolean): TripResult => retimeTrips(
    { from: namer.ref(from), to: namer.ref(to), journeys: plans.map(plan => assembleJourney(plan, namer, context, exitsOf, { notes })) },
    router, context, walking, { mode: 'sort', ...estimateInputs(context, true) }
  )
  return {
    trips: stripWalkHops(time(false)),
    otw: toOtwResult(time(true), { inside, ...(walking && { walking }) })
  }
}

/** One step in a few words, without clock times: the timetable is refreshed, the instructions are not. */
function say(step: OtwStep): string {
  const tapped = 'tap' in step && step.tap
    ? ` tap ${step.tap.direction} ${step.tap.operator}${step.tap.segment === undefined ? '' : `#${step.tap.segment}`}${step.tap.surcharge ? ` Rp${step.tap.surcharge.fare}` : ''}`
    : ''
  switch (step.type) {
    case 'ENTER':
    case 'EXIT':
      return `${step.type} ${step.station.id}${step.exit ? ` ${step.exit.ref}` : ''}${tapped}`
    case 'TAP': return `TAP ${step.station.id}${tapped}`
    case 'BOARD': return `BOARD ${step.line}${step.hint ? ` ${step.hint}` : ''}`
    case 'RIDE': return `RIDE ${step.stops[0]!.id} ${step.stops.at(-1)!.id}`
    case 'STAY': return `STAY ${step.station.id}`
    case 'ALIGHT': return `ALIGHT ${step.station.id}`
    case 'WALK': return `WALK ${step.from.id} ${step.to.id}${step.via ? ` ${step.via}` : ''}`
  }
}

const byKey = (result: OtwResult, key: string): OtwJourney => {
  const journey = result.journeys.find(j => j.key === key)
  expect(journey, `${key} among ${result.journeys.map(j => j.key).join(', ')}`).toBeDefined()
  return journey!
}
const stepsOf = (from: string, to: string, key: string, options?: Ask) => byKey(ask(from, to, options).otw, key).steps.map(say)
const walksOf = (journey: OtwJourney) => journey.steps.filter(s => s.type === 'WALK')

describe('steps of a journey', () => {
  it('leaves Sudirman by one door and enters Dukuh Atas by another', () => {
    expect(stepsOf('KCI-CUK', 'LRTJBDB-RAS', 'C.CUK-SUD~_DKA~BK.DKA-RAS')).toEqual([
      'ENTER KCI-CUK tap IN KCI#0',
      'BOARD KCI:C',
      'RIDE KCI-CUK KCI-SUD',
      'ALIGHT KCI-SUD',
      'EXIT KCI-SUD C tap OUT KCI#0',
      'WALK KCI-SUD LRTJBDB-DKA',
      'ENTER LRTJBDB-DKA B tap IN LRTJBDB#1',
      'BOARD LRTJBDB:BK',
      'RIDE LRTJBDB-DKA LRTJBDB-RAS',
      'ALIGHT LRTJBDB-RAS',
      'EXIT LRTJBDB-RAS tap OUT LRTJBDB#1'
    ])
  })

  it('walks through KCI Sudirman on the paid corridor, charged on the way out', () => {
    const corridor = (fare: number) => [
      'ALIGHT LRTJBDB-DKA',
      'EXIT LRTJBDB-DKA B tap OUT LRTJBDB#0',
      'WALK LRTJBDB-DKA KCI-SUD',
      'ENTER KCI-SUD C tap IN KCI',
      'WALK KCI-SUD KCI-SUD',
      `EXIT KCI-SUD B tap OUT KCI Rp${fare}`,
      'WALK KCI-SUD MRTJ-DKA',
      'ENTER MRTJ-DKA D tap IN MRTJ#1'
    ]
    const key = 'CB.SET-DKA~_DKA~M.DKA-BLM'
    expect(stepsOf('LRTJBDB-SET', 'MRTJ-BLM', key).slice(3, 11)).toEqual(corridor(1))
    expect(stepsOf('LRTJBDB-SET', 'MRTJ-BLM', key, { paymentMethod: 'QRIS_TAP' }).slice(3, 11)).toEqual(corridor(3000))
  })

  it('shares the corridor\'s one change allowance over its walks, by distance', () => {
    const walks = walksOf(byKey(ask('LRTJBDB-SET', 'MRTJ-BLM').otw, 'CB.SET-DKA~_DKA~M.DKA-BLM'))
    expect(walks.map(w => w.distanceM)).toEqual([310, 140, 90])
    const total = walks.reduce((sum, w) => sum + w.durationS, 0)
    for (const walk of walks) expect(Math.abs(walk.durationS - total * walk.distanceM! / 540)).toBeLessThanOrEqual(1)
  })

  it('taps between KRL and KA Bandara without leaving the station', () => {
    expect(stepsOf('KCI-MRI', 'KCI-BST', 'C.MRI-DU~A.DU-BST').slice(3, 7)).toEqual([
      'ALIGHT KCI-DU', 'TAP KCI-DU tap OUT KCI#0', 'TAP KCI-DU tap IN KCI#1', 'BOARD KCI:A'
    ])
  })

  it('stays on the train where it renumbers at Kampung Bandan', () => {
    const journey = byKey(ask('KCI-PSE', 'KCI-BKS').otw, 'C.PSE-BKS')
    expect(journey.steps.map(say).slice(1, -1)).toEqual([
      'BOARD KCI:C', 'RIDE KCI-PSE KCI-KPB', 'STAY KCI-KPB', 'RIDE KCI-KPB KCI-BKS', 'ALIGHT KCI-BKS'
    ])
    const [first, second] = journey.steps.filter(s => s.type === 'RIDE')
    expect([first!.id, second!.id]).toEqual(['l0.ride', 'l0.ride2'])
    expect(first!.stops.at(-1)).toEqual(second!.stops[0])
    expect(first!.stopTimes).toHaveLength(first!.stops.length)
  })

  it('crosses to platform 2 at Sudirman as its own walk', () => {
    const journey = byKey(ask('LRTJBDB-SET', 'KCI-BKS').otw, 'CB.SET-DKA~_SUD~C.SUD-BKS')
    const enter = journey.steps.findIndex(s => s.type === 'ENTER' && s.station.id === 'KCI-SUD')
    expect(journey.steps[enter + 1]).toMatchObject({ type: 'WALK', from: { id: 'KCI-SUD' }, to: { id: 'KCI-SUD' }, via: expect.stringMatching(/^(CROSSING|CONCOURSE)$/), durationS: expect.any(Number) })
    expect(journey.steps[enter + 1]).not.toHaveProperty('distanceM')
    expect(journey.steps[enter + 2]!.type).toBe('BOARD')
  })

  it('walks across the station where the platforms are far apart', () => {
    const manggarai = byKey(ask('KCI-CUK', 'KCI-DP').otw, 'C.CUK-MRI~B.MRI-DP')
    expect(manggarai.steps.map(say).slice(3, 6)).toEqual(['ALIGHT KCI-MRI', 'WALK KCI-MRI KCI-MRI CONCOURSE', 'BOARD KCI:B'])
    // Platforms 1/2 to 5/6: only the trains tell which.
    expect(stepsOf('KCI-MRI', 'KCI-PSE', 'C.MRI-JNG~C.JNG-PSE', { at: '09:00' })).toContain('WALK KCI-JNG KCI-JNG CONCOURSE')
  })

  it('says so at Manggarai even with no train times to go by', () => {
    const { otw } = ask('TJ-H00104P', 'KCI-DP', { at: '01:30' })
    const untimed = [...otw.journeys, ...ask('TJ-H00213P', 'KCI-DP').otw.journeys]
      .filter(j => j.steps.some(s => s.type === 'BOARD' && s.station.id === 'KCI-MRI' && s.line === 'KCI:B' && !s.at))
    expect(untimed.length).toBeGreaterThan(0)
    for (const j of untimed) expect(j.steps.map(say).join(' | ')).toMatch(/ALIGHT KCI-MRI \| WALK KCI-MRI KCI-MRI CONCOURSE \| BOARD KCI:B/)
  })

  it('says nothing about a change that is easy or unknown', () => {
    expect(stepsOf('KCI-TNG', 'KCI-SUD', 'T.TNG-DU~C.DU-SUD').slice(3, 5)).toEqual(['ALIGHT KCI-DU', 'BOARD KCI:C'])
  })

  // Setiabudi's escalators switch at 10.00, so a later train can need another car.
  it('says when the car position depends on the train, which /trips does not', () => {
    const { otw, trips } = ask('LRTJBDB-DKA', 'LRTJBDB-SET')
    const boards = otw.journeys.flatMap(j => j.steps.filter(s => s.type === 'BOARD' && s.at && s.carPosition !== undefined))
    expect(boards.length).toBeGreaterThan(0)
    for (const board of boards) expect(board).toHaveProperty('carPositionWindows')
    for (const leg of trips.journeys.flatMap(j => j.legs)) if ('departureAt' in leg) expect(leg).not.toHaveProperty('carPositionWindows')
  })

  it('estimates a TransJakarta ride and never gives it a clock time', () => {
    const journey = byKey(ask('LRTJBDB-SET', 'KCI-SUD').otw, '6.H00215P-H00118P~_SUD')
    const [board, ride] = [journey.steps.find(s => s.type === 'BOARD'), journey.steps.find(s => s.type === 'RIDE')]
    expect(board).not.toHaveProperty('at')
    expect(ride).toMatchObject({ durationS: expect.any(Number) })
    expect(ride).not.toHaveProperty('stopTimes')
    expect(journey.estimate).toEqual({ durationS: expect.any(Number), fromS: 0 })
  })

  it('sends an unmeasured walk as 0 m with a real time', () => {
    const [walk] = walksOf(ask('KCI-GGL', 'MRTJ-SNY').otw.journeys[0]!)
    expect(walk).toMatchObject({ to: { id: 'TJ-H00197S' }, distanceM: 0 })
    expect(walk!.durationS).toBeGreaterThan(60)
  })
})

describe('a journey that starts or ends on foot', () => {
  it('is just the way out and the walk when nothing is ridden', () => {
    expect(ask('MRTJ-DKA', 'KCI-SUD').otw.journeys.map(j => j.steps.map(say))).toEqual([
      ['EXIT MRTJ-DKA D', 'WALK MRTJ-DKA KCI-SUD']
    ])
  })

  it('taps in only where the first ride is', () => {
    expect(stepsOf('KCI-SUD', 'MRTJ-BLA', '_DKA~M.DKA-BLA').slice(0, 4)).toEqual([
      'EXIT KCI-SUD B', 'WALK KCI-SUD MRTJ-DKA', 'ENTER MRTJ-DKA D tap IN MRTJ#0', 'BOARD MRTJ:M'
    ])
  })

  it('ends on the walk', () => {
    expect(stepsOf('KCI-MRI', 'TJ-H00104P', 'C.MRI-MTR~_H00104P').slice(-3)).toEqual([
      'ALIGHT KCI-MTR', 'EXIT KCI-MTR tap OUT KCI#0', 'WALK KCI-MTR TJ-H00104P'
    ])
  })

  it('still pays the corridor when it ends or starts at KCI Sudirman', () => {
    expect(stepsOf('LRTJBDB-SET', 'KCI-SUD', 'CB.SET-DKA~_SUD').slice(-4)).toEqual([
      'EXIT LRTJBDB-DKA B tap OUT LRTJBDB#0', 'WALK LRTJBDB-DKA KCI-SUD', 'ENTER KCI-SUD C tap IN KCI', 'EXIT KCI-SUD tap OUT KCI Rp1'
    ])
    expect(stepsOf('KCI-SUD', 'LRTJBDB-SET', '_DKA~CB.DKA-SET').slice(0, 4)).toEqual([
      'ENTER KCI-SUD tap IN KCI', 'EXIT KCI-SUD C tap OUT KCI Rp1', 'WALK KCI-SUD LRTJBDB-DKA', 'ENTER LRTJBDB-DKA B tap IN LRTJBDB#0'
    ])
  })
})

// Dukuh Atas to Galunggung: the skybridge stays inside the paid area.
describe('a bridge inside the paid area', () => {
  it('has no taps between two rides, which are one fare segment', () => {
    const journey = byKey(ask('TJ-H00127P', 'TJ-H00215P').otw, '1.H00127P-H00047P~_H00283P~6.H00283P-H00215P')
    expect(journey.steps.map(say).slice(4, 7)).toEqual(['EXIT TJ-H00047P', 'WALK TJ-H00047P TJ-H00283P', 'ENTER TJ-H00283P'])
    expect(journey.segments).toHaveLength(1)
  })

  it('is tapped into at the origin when the journey opens on it', () => {
    expect(stepsOf('TJ-H00047P', 'TJ-H00215P', '_H00283P~6.H00283P-H00215P').slice(0, 5)).toEqual([
      'ENTER TJ-H00047P tap IN TJ#0', 'EXIT TJ-H00047P', 'WALK TJ-H00047P TJ-H00283P', 'ENTER TJ-H00283P', 'BOARD TJ:6'
    ])
  })

  it('is tapped out of at the destination when the journey ends on it', () => {
    expect(stepsOf('TJ-H00127P', 'TJ-H00283P', '1.H00127P-H00047P~_H00283P').slice(-4)).toEqual([
      'EXIT TJ-H00047P', 'WALK TJ-H00047P TJ-H00283P', 'ENTER TJ-H00283P', 'EXIT TJ-H00283P tap OUT TJ#0'
    ])
  })
})

describe('inside=1', () => {
  // What each id stands for, taps aside: `inside` may change whether an EXIT is tapped.
  const named = (journey: OtwJourney) => new Map(journey.steps.map(s => [s.id, say(s).replace(/ tap .*/, '')]))

  it('opens on the platform when the rider boards here', () => {
    const [outside, inside] = [false, true].map(inside => byKey(ask('KCI-MRI', 'TJ-H00104P', { inside }).otw, 'C.MRI-MTR~_H00104P'))
    expect(inside!.steps[0]!.type).toBe('BOARD')
    expect(inside!.steps).toEqual(outside!.steps.slice(1))
  })

  it('opens on tapping out when the route walks away', () => {
    expect(stepsOf('KCI-SUD', 'MRTJ-BLA', '_DKA~M.DKA-BLA', { inside: true })[0]).toBe('EXIT KCI-SUD B tap OUT KCI')
  })

  it('taps out first when the route starts behind another operator\'s gates in the same place', () => {
    const journey = ask('LRTJBDB-RAS', 'TJ-H00010P', { inside: true }).otw.journeys.find(j => j.key.startsWith('6.H00069P'))!
    expect(journey.steps.map(say).slice(0, 3)).toEqual(['EXIT LRTJBDB-RAS tap OUT LRTJBDB', 'ENTER TJ-H00069P tap IN TJ#0', 'BOARD TJ:6'])
  })

  it.each([['TJ-H00047P', 'TJ-H00215P'], ['KCI-SUD', 'LRTJBDB-SET'], ['LRTJBDB-RAS', 'TJ-H00010P'], ['KCI-SUD', 'MRTJ-BLA']])('keeps the other step ids, %s to %s', (from, to) => {
    const outside = ask(from, to).otw
    ask(from, to, { inside: true }).otw.journeys.forEach((journey, i) => {
      const known = named(outside.journeys[i]!)
      for (const [id, step] of named(journey)) if (!id.endsWith('.leave')) expect(known.get(id), id).toBe(step)
    })
  })
})

/*
 * Rules every answer keeps, on the regression routes plus the pairs above, at
 * different hours and paces.
 */
const PAIRS = [
  ...ROUTE_CASES.map(c => [c.from, c.to] as const),
  ['KCI-CUK', 'LRTJBDB-RAS'], ['LRTJBDB-SET', 'MRTJ-BLM'], ['LRTJBDB-SET', 'KCI-BKS'], ['LRTJBDB-SET', 'KCI-SUD'],
  ['LRTJBDB-DKA', 'MRTJ-DKA'], ['KCI-SUD', 'LRTJBDB-SET'], ['KCI-MRI', 'KCI-BST'], ['KCI-PSE', 'KCI-CKR'],
  ['KCI-CKR', 'KCI-PSE'], ['KCI-GGL', 'MRTJ-SNY'], ['TJ-H00127P', 'TJ-H00283P'], ['TJ-H00047P', 'TJ-H00215P'],
  ['KCI-CUK', 'KCI-DP'], ['KCI-MRI', 'KCI-PSE'], ['LRTJ-VEL', 'KCI-BOO'], ['KCI-TNG', 'TJ-H00069P'], ['MRTJ-BLA', 'LRTJBDB-SET'], ['MRTJ-DKA', 'KCI-SUD']
] as const

const ASKS: Ask[] = [
  { at: '06:40' },
  { at: '12:10', walking: 'SLOWEST', paymentMethod: 'QRIS_TAP' },
  { at: '2027-01-02T17:20:00+07:00', walking: 'BRISK', paymentMethod: 'JAKLINGKO' },
  { at: '23:40', walking: 'SLOW' }
]

/** What may come right after each step; null is the end of the trip. */
const AFTER: Record<OtwStep['type'], (OtwStep['type'] | null)[]> = {
  ENTER: ['BOARD', 'EXIT', 'WALK'],
  EXIT: ['WALK', null],
  TAP: ['TAP', 'BOARD', 'WALK'],
  BOARD: ['RIDE'],
  RIDE: ['STAY', 'ALIGHT'],
  STAY: ['RIDE'],
  ALIGHT: ['BOARD', 'EXIT', 'TAP', 'WALK'],
  WALK: ['ENTER', 'EXIT', 'BOARD', null]
}

describe.each(PAIRS)('every answer from %s to %s', (from, to) => {
  const answers = ASKS.map(options => ({ options, ...ask(from, to, options) }))
  const journeys = answers.flatMap(({ otw, trips }) => otw.journeys.map((journey, i) => ({ journey, trip: trips.journeys[i]! })))

  it('is offered', () => {
    expect(journeys.length).toBeGreaterThan(0)
  })

  it('is exactly the schema, with nothing private left in', () => {
    for (const { otw } of answers) expect(v.parse(OtwResultSchema, otw)).toEqual(otw)
    for (const { trips } of answers) expect(JSON.stringify(trips)).not.toMatch(/"(segment|noTap|corridor|crossingWalkS|stationWalk|hopsM)"/)
  })

  it('goes in a legal order, with one id per step', () => {
    for (const { journey: { steps } } of journeys) {
      steps.forEach((step, i) => expect(AFTER[step.type], steps.map(say).join(' | ')).toContain(steps[i + 1]?.type ?? null))
      expect(['ENTER', 'EXIT']).toContain(steps[0]!.type)
      expect(new Set(steps.map(s => s.id)).size).toBe(steps.length)
    }
  })

  it('gives one route the same ids whenever it is asked', () => {
    // Clock-dependent steps aside: which train is caught decides a STAY.
    const seen = new Map<string, string>()
    for (const { journey } of journeys) {
      if (journey.steps.some(s => s.type === 'STAY')) continue
      const ids = journey.steps.filter(s => s.type !== 'WALK' || s.via === undefined).map(s => s.id).join(' ')
      expect(seen.get(journey.key) ?? ids).toBe(ids)
      seen.set(journey.key, ids)
    }
  })

  it('taps out of everything it taps into, in the segment it says', () => {
    for (const { journey } of journeys) {
      const taps = journey.steps.flatMap(s => ('tap' in s && s.tap ? [s.tap] : []))
      expect(taps.length % 2).toBe(0)
      for (let i = 0; i < taps.length; i += 2) {
        const [tapIn, tapOut] = [taps[i]!, taps[i + 1]!]
        expect([tapIn.direction, tapOut.direction]).toEqual(['IN', 'OUT'])
        expect([tapOut.operator, tapOut.segment]).toEqual([tapIn.operator, tapIn.segment])
        if (tapIn.segment === undefined) expect(tapOut.surcharge).toBeDefined()
        else expect(journey.segments[tapIn.segment]!.operator).toBe(tapIn.operator)
      }
      // Every segment is tapped once, in order, so the fares on the taps are the fare paid.
      expect(taps.filter(t => t.direction === 'IN' && t.segment !== undefined).map(t => t.segment)).toEqual(journey.segments.map((_, i) => i))
    }
  })

  it('agrees with /trips on the route, the fare and the clock', () => {
    for (const { journey, trip } of journeys) {
      expect(journey).toMatchObject({
        key: journeyKey(trip),
        segments: trip.segments,
        totalFare: trip.totalFare,
        totalDistanceM: trip.totalDistanceM,
        transferCount: trip.transferCount,
        boardings: trip.boardings,
        walkDistanceM: trip.walkDistanceM,
        labels: trip.labels
      })
      expect(journey.arrivalAt).toBe(trip.arrivalAt)
      expect(journey.departures?.resumesAt).toBe(trip.resumesAt)
      expect(journey.departures?.more).toEqual(trip.moreDepartures)

      const rides = trip.legs.filter((l): l is FareResultRideLeg => l.type === 'RIDE')
      const boards = journey.steps.filter(s => s.type === 'BOARD')
      const alights = journey.steps.filter(s => s.type === 'ALIGHT')
      expect(boards.map(s => [s.line, s.station.id, s.at, s.tripId])).toEqual(rides.map(l => [l.line, l.from.id, l.departureAt, l.tripId]))
      expect(alights.map(s => [s.station.id, s.at])).toEqual(rides.map(l => [l.to.id, l.arrivalAt]))
      const sum = (of: { distanceM?: number }[]) => of.reduce((total, x) => total + (x.distanceM ?? 0), 0)
      expect(sum(journey.steps.filter(s => s.type === 'RIDE'))).toBe(sum(rides))
      expect(sum(walksOf(journey))).toBe(sum(trip.legs.filter(l => l.type === 'TRANSFER')))
    }
  })

  // The client moves riders onto later trains with minChangeS, so the walk it shows must be the same number.
  it('times its walks as the change the engine charged', () => {
    for (const { journey } of journeys) {
      for (const { step, minChangeS } of journey.departures?.byBoard ?? []) {
        if (minChangeS === undefined) continue
        const board = journey.steps.findIndex(s => s.id === step)
        const alight = journey.steps.findLastIndex((s, i) => i < board && s.type === 'ALIGHT')
        const walks = journey.steps.slice(alight, board).filter((s, i, between) => s.type === 'WALK' && !(s.via && between[i - 1]?.type === 'ENTER'))
        if (walks.length > 0) expect(walks.reduce((sum, s) => sum + (s.type === 'WALK' ? s.durationS : 0), 0)).toBe(minChangeS)
      }
    }
  })
})
