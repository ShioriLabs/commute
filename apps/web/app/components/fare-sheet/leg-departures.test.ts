import { describe, expect, it } from 'vitest'
import type { FareLegDeparture, OtwJourney } from '@commute/schemas'
import { changeBetween, journeyClockOf, leaveInLabel, resolveArriveByLegs, resolveTimedLegs, retimeJourney, tileLead } from './leg-departures'
import { ridesOf } from './steps'
import { otwJourney, station, type LegFixture, type RideFixture } from './steps.fixture'

const at = (hhmm: string) => `2026-10-16T${hhmm}:00+07:00`
const train = (tripId: string, dep: string, arr: string): FareLegDeparture => ({
  tripId,
  departureAt: at(dep),
  arrivalAt: at(arr),
  line: 'KCI:BK'
})

const ride = (upcoming: FareLegDeparture[], minChangeS?: number): RideFixture => ({ line: 'KCI:BK', upcoming, minChangeS })

/** Depok to Manggarai (from 07.12), then to Bekasi. */
const first = [train('a1', '07:12', '07:46'), train('a2', '07:20', '07:54'), train('a3', '07:28', '08:02'), train('a4', '07:36', '08:10')]
const second = [train('b1', '07:52', '08:14'), train('b2', '08:00', '08:22'), train('b3', '08:10', '08:32')]
const legs = otwJourney([ride(first), ride(second)])
const [FIRST, SECOND] = ['l0.board', 'l1.board']

describe('resolveTimedLegs', () => {
  it('chooses the first train on every leg by default', () => {
    const timed = resolveTimedLegs(legs, {})
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a1', 'b1'])
  })

  it('moves the later leg when an earlier pick lands after its train', () => {
    // a2 arrives 07.54, too late for b1 (07.52).
    const timed = resolveTimedLegs(legs, { [FIRST]: 'a2' })
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a2', 'b2'])
  })

  it('starts a later leg at the first train it can make', () => {
    const second = resolveTimedLegs(legs, { [FIRST]: 'a2' })[1]!
    expect(second.options.map(option => [option.departure.tripId, option.blocked])).toEqual([['b2', null], ['b3', null]])
  })

  it('drops trains that have left, and boards the next one', () => {
    // At 07.22, a1 and a2 are both gone.
    const timed = resolveTimedLegs(legs, {}, Date.parse(at('07:22')))
    expect(timed[0]!.options.map(option => option.departure.tripId)).toEqual(['a3', 'a4'])
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a3', 'b3'])
  })

  it('still offers a train due within the last minute', () => {
    const timed = resolveTimedLegs(legs, {}, Date.parse(at('07:12')) + 45_000)
    expect(timed[0]!.chosen.tripId).toBe('a1')
  })

  // Its cutoff beats the change allowance: b1 leaves 07.52, but the crossing closes at 07.49.
  describe('behind a level crossing', () => {
    const gated = [
      { ...train('b1', '07:52', '08:14'), connectBy: at('07:45') },
      { ...train('b2', '08:00', '08:22'), connectBy: at('07:53') },
      { ...train('b3', '08:10', '08:32'), connectBy: at('08:03') }
    ]
    const behind = otwJourney([ride(first), ride(gated)])

    it('misses a train the crossing shuts out, though the walk would make it', () => {
      expect(resolveTimedLegs(behind, {}).map(leg => leg.chosen.tripId)).toEqual(['a1', 'b2'])
    })

    it('connects from an arrival right at the cutoff', () => {
      // a2 lands at 07.54, a minute after b2's cutoff.
      expect(resolveTimedLegs(behind, { [FIRST]: 'a2' }).map(leg => leg.chosen.tripId)).toEqual(['a2', 'b3'])
    })

    it('calls a change tight on the spare time before the cutoff', () => {
      const timed = resolveTimedLegs(behind, {})
      // Seven minutes to spare, so not tight.
      expect(changeBetween(behind, timed, FIRST, SECOND)).toEqual({ gapS: 14 * 60, tight: false })
      const close = otwJourney([ride(first), ride([{ ...train('b2', '08:00', '08:22'), connectBy: at('07:47') }])])
      expect(changeBetween(close, resolveTimedLegs(close, {}), FIRST, SECOND)?.tight).toBe(true)
    })
  })

  it('resolves nothing once every listed train has left', () => {
    expect(resolveTimedLegs(legs, {}, Date.parse(at('07:40')))).toEqual([])
  })

  // Start at the first train the rider can make.
  it('shows a later leg from the first train it makes, at most a chip row', () => {
    const many = [
      train('c1', '07:40', '08:00'), train('c2', '07:50', '08:10'), train('c3', '08:00', '08:20'),
      train('c4', '08:05', '08:25'), train('c5', '08:10', '08:30'), train('c6', '08:15', '08:35')
    ]
    const second = resolveTimedLegs(otwJourney([ride(first), ride(many)]), { [FIRST]: 'a2' })[1]!
    // a2 lands at 07.54, so c3 is the first.
    expect(second.options.map(option => option.departure.tripId)).toEqual(['c3', 'c4', 'c5', 'c6'])
  })

  it('slides the row so a later pick stays in view', () => {
    const many = [
      train('c1', '07:50', '08:00'), train('c2', '07:55', '08:05'), train('c3', '08:00', '08:10'),
      train('c4', '08:05', '08:15'), train('c5', '08:10', '08:20'), train('c6', '08:15', '08:25')
    ]
    const second = resolveTimedLegs(otwJourney([ride(first), ride(many)]), { [SECOND]: 'c6' })[1]!
    expect(second.options.map(option => option.departure.tripId)).toEqual(['c3', 'c4', 'c5', 'c6'])
  })

  it('keeps a pick on a later leg without touching the earlier one', () => {
    const timed = resolveTimedLegs(legs, { [SECOND]: 'b3' })
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a1', 'b3'])
  })

  it('ignores a pick that no longer connects', () => {
    // a3 arrives at 08.02, after b1 left.
    const timed = resolveTimedLegs(legs, { [FIRST]: 'a3', [SECOND]: 'b1' })
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a3', 'b3'])
  })

  it('reports the gap to the next boarding for each option', () => {
    const [firstLeg] = resolveTimedLegs(legs, {})
    expect(firstLeg!.options.map(option => option.gapToNextS)).toEqual([360, 360, 480, null])
  })

  it('treats a change as at least a minute even with no walk leg', () => {
    // Zero seconds is not a change.
    const [firstLeg] = resolveTimedLegs(legs, {})
    expect(firstLeg!.options[3]!.gapToNextS).toBeNull()
    expect(firstLeg!.options[3]!.blocked).toBe('NO_ONWARD')
  })

  it('skips untimed legs and yields nothing for an untimed journey', () => {
    expect(resolveTimedLegs(otwJourney([ride([])]), {})).toEqual([])
  })

  it('re-times nothing when no train can finish the journey', () => {
    // Only when the lists disagree. Then keep the API's journey.
    const late = otwJourney([ride([train('a1', '09:00', '09:30')]), ride([train('b1', '07:00', '07:20')])])
    expect(resolveTimedLegs(late, {})).toEqual([])
  })

  describe('with the engine\'s change allowance', () => {
    const withAllowance = (minChangeS: number) => otwJourney([ride(first), ride(second, minChangeS)])

    it('makes or misses a train by it', () => {
      // 07.46 to 07.52 is 360 s.
      expect(resolveTimedLegs(withAllowance(300), {})[1]!.chosen.tripId).toBe('b1')
      expect(resolveTimedLegs(withAllowance(400), {})[1]!.chosen.tripId).toBe('b2')
    })

    it('judges tight on the spare time beyond the allowance, not on the gap', () => {
      const [firstLeg] = resolveTimedLegs(withAllowance(300), {})
      // 60 s to spare, so tight.
      expect(firstLeg!.options[0]).toMatchObject({ gapToNextS: 360, tight: true })
      // 180 s to spare.
      expect(firstLeg!.options[2]).toMatchObject({ gapToNextS: 480, tight: false })
    })

    it('reports the same verdict for the change row in the timeline', () => {
      const allowed = withAllowance(300)
      expect(changeBetween(allowed, resolveTimedLegs(allowed, {}), FIRST, SECOND)).toEqual({ gapS: 360, tight: true })
    })

    it('has no change to report beside an untimed ride', () => {
      const bus = otwJourney([ride(first), { line: 'TJ:1' }])
      expect(changeBetween(bus, resolveTimedLegs(bus, {}), FIRST, SECOND)).toBeNull()
    })
  })

  describe('a train nothing later connects from', () => {
    // b ends at 08.10, so a4 has nothing after it.
    it('is offered but cannot be picked, and says why', () => {
      const [firstLeg] = resolveTimedLegs(legs, {})
      expect(firstLeg!.options.map(option => option.blocked)).toEqual([null, null, null, 'NO_ONWARD'])
    })

    it('ignores a pick of it rather than splitting the journey in two', () => {
      const timed = resolveTimedLegs(legs, { [FIRST]: 'a4' })
      expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a1', 'b1'])
    })

    it('looks past the next leg to the ones after it', () => {
      // b3 can't finish, so neither can a3.
      const third = [train('c1', '08:20', '08:30'), train('c2', '08:30', '08:40')]
      const timed = resolveTimedLegs(otwJourney([ride(first), ride(second), ride(third)]), {})
      expect(timed[1]!.options.map(option => option.blocked)).toEqual([null, null, 'NO_ONWARD'])
      expect(timed[0]!.options.map(option => option.blocked)).toEqual([null, null, 'NO_ONWARD', 'NO_ONWARD'])
    })
  })
})

describe('journeyClockOf', () => {
  it('spans the first boarding to the last alighting', () => {
    expect(journeyClockOf(resolveTimedLegs(legs, { [FIRST]: 'a2' }))).toEqual({ departureAt: at('07:20'), arrivalAt: at('08:22') })
  })

  it('is null with nothing timed', () => {
    expect(journeyClockOf([])).toBeNull()
  })
})

const crossing = (via: 'CROSSING' | 'CONCOURSE') => [
  { type: 'ENTER' as const, station: station('KCI-SUD') },
  { type: 'WALK' as const, from: station('KCI-SUD'), to: station('KCI-SUD'), durationS: 21, via }
]
const journeyOf = (between: LegFixture[] = [], firstRide: RideFixture = {}) => otwJourney([
  { ...ride(first), tripId: 'a1', at: at('07:12'), arrivesAt: at('07:46'), board: { lastService: true }, run: { stopTimes: [at('07:12'), at('07:46')] }, ...firstRide },
  ...between,
  { ...ride(second), tripId: 'b1', at: at('07:52'), arrivesAt: at('08:14') }
], { arrivalAt: at('08:14') })
const pickFirst = (journey: OtwJourney, tripId: string) => retimeJourney(journey, resolveTimedLegs(journey, { [FIRST]: tripId }))

describe('retimeJourney', () => {
  it('returns the same object when nothing changed', () => {
    const base = journeyOf()
    expect(retimeJourney(base, resolveTimedLegs(base, {}))).toBe(base)
  })

  it('moves every ride and the arrival, and drops what only the planned train knew', () => {
    const view = pickFirst(journeyOf(), 'a2')
    const [firstRide, secondRide] = ridesOf(view)
    expect(firstRide!.board).toMatchObject({ tripId: 'a2', at: at('07:20') })
    expect(firstRide!.board).not.toHaveProperty('lastService')
    expect(firstRide!.alight.at).toBe(at('07:54'))
    expect(firstRide).not.toHaveProperty('stopTimes')
    expect(firstRide!.durationS).toBe(34 * 60)
    expect(secondRide!.board.tripId).toBe('b2')
    expect(view.arrivalAt).toBe(at('08:22'))
  })

  // It depends on when the rider gets there.
  it('forgets how to cross Sudirman once any pick moves the clock', () => {
    for (const via of ['CROSSING', 'CONCOURSE'] as const) {
      const base = journeyOf([crossing(via)])
      const view = retimeJourney(base, resolveTimedLegs(base, { 'l0.board': 'a2' }))
      expect(base.steps.some(step => step.type === 'WALK')).toBe(true)
      expect(view.steps.some(step => step.type === 'WALK')).toBe(false)
    }
  })

  it('keeps the walk across Manggarai, which every train there needs', () => {
    const view = pickFirst(journeyOf([[{ type: 'WALK', from: station('KCI-MRI'), to: station('KCI-MRI'), durationS: 175, via: 'CONCOURSE' }]]), 'a2')
    expect(view.steps.some(step => step.type === 'WALK' && step.via === 'CONCOURSE')).toBe(true)
  })

  it('stops promising the train renumbers on the way', () => {
    const base = journeyOf([], { stops: ['KCI-A', 'KCI-KPB', 'KCI-B'], stayAt: 'KCI-KPB', run: {} })
    expect(ridesOf(base)[0]!.stays).toHaveLength(1)
    const [firstRide] = ridesOf(pickFirst(base, 'a2'))
    expect(firstRide!.stays).toEqual([])
    expect(firstRide!.stops.map(stop => stop.id)).toEqual(['KCI-A', 'KCI-KPB', 'KCI-B'])
    expect(firstRide!.distanceM).toBe(2000)
  })

  it('keeps a car position that never changes, and drops one that depends on the hour', () => {
    const board = { carPosition: 2, carPositionFor: 'KCI-B:A' }
    expect(ridesOf(pickFirst(journeyOf([], { board }), 'a2'))[0]!.board).toMatchObject(board)
    const timed = { ...board, carPositionWindows: [{ from: '03:00', to: '10:00', mask: 2 }] }
    const after = ridesOf(pickFirst(journeyOf([], { board: timed }), 'a2'))[0]!.board
    for (const key of ['carPosition', 'carPositionFor', 'carPositionWindows']) expect(after).not.toHaveProperty(key)
  })

  it('drops the route-level later departures, which name the train just chosen', () => {
    const base = journeyOf()
    base.departures!.more = [{ departureAt: at('12:00') }]
    expect(pickFirst(base, 'a2').departures).not.toHaveProperty('more')
  })

  it('does not mutate the journey it was given', () => {
    const base = journeyOf()
    const before = structuredClone(base)
    pickFirst(base, 'a2')
    expect(base).toEqual(before)
  })
})

describe('leaveInLabel', () => {
  const now = Date.parse(at('07:08'))
  it('counts down inside the hour', () => {
    expect(leaveInLabel(at('07:12'), now)).toBe('Berangkat 4 mnt lagi')
  })
  it('says now, and gone', () => {
    expect(leaveInLabel(at('07:08'), now)).toBe('Berangkat sekarang')
    expect(leaveInLabel(at('07:00'), now)).toBe('Sudah berangkat')
  })
  it('stays quiet when it is far off', () => {
    expect(leaveInLabel(at('09:00'), now)).toBeNull()
  })
})

describe('tileLead', () => {
  const now = Date.parse(at('07:08'))
  it('counts minutes inside the hour', () => {
    expect(tileLead(at('07:12'), now)).toEqual({ value: '4', unit: 'menit' })
  })
  it('says now when it is due or just gone', () => {
    expect(tileLead(at('07:08'), now)).toEqual({ value: 'Sekarang', unit: null })
    expect(tileLead(at('07:07'), now)).toEqual({ value: 'Sekarang', unit: null })
  })
  it('gives the clock an hour or more out', () => {
    expect(tileLead(at('08:08'), now)).toEqual({ value: '08.08', unit: null })
  })
})

describe('resolveArriveByLegs', () => {
  // The planned train is the last one that makes it, a3.
  const planned = otwJourney([{ ...ride(first.slice(0, 3)), at: at('07:28'), tripId: 'a3' }, ride(second)])
  const chosen = (picks: Record<string, string>, now: string) =>
    resolveArriveByLegs(planned, picks, Date.parse(at(now))).map(leg => leg.chosen.tripId)

  it('starts on the planned train, not the first listed', () => {
    expect(chosen({}, '07:00')).toEqual(['a3', 'b3'])
  })

  it('moves to an earlier train the rider picks', () => {
    expect(chosen({ [FIRST]: 'a1' }, '07:00')).toEqual(['a1', 'b1'])
  })

  it('keeps showing the plan once every train has left', () => {
    expect(chosen({}, '09:00')).toEqual(['a3', 'b3'])
  })

  it('shows the clock, not "Sekarang", for a train long gone', () => {
    expect(tileLead(at('07:28'), Date.parse(at('07:40')))).toEqual({ value: '07.28', unit: null })
    expect(tileLead(at('07:28'), Date.parse(at('07:28')) + 30_000)).toEqual({ value: 'Sekarang', unit: null })
  })
})
