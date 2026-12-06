import { describe, expect, it } from 'vitest'
import type { FareLegDeparture, FareResultLeg } from '@commute/schemas'
import type { FareJourney } from '@commute/schemas'
import { changeAt, journeyClockOf, leaveInLabel, resolveTimedLegs, retimeJourney, tileLead } from './leg-departures'

const at = (hhmm: string) => `2026-10-16T${hhmm}:00+07:00`
const train = (tripId: string, dep: string, arr: string): FareLegDeparture => ({
  tripId,
  departureAt: at(dep),
  arrivalAt: at(arr),
  line: 'KCI:BK'
})

const ride = (upcomingDepartures: FareLegDeparture[]): FareResultLeg => ({
  type: 'RIDE',
  line: 'KCI:BK',
  operator: 'KCI',
  from: { id: 'A', name: 'A' },
  to: { id: 'B', name: 'B' },
  stationCount: 3,
  stops: [],
  headsign: null,
  distanceM: 1000,
  upcomingDepartures
})

const walk = (distanceM: number): FareResultLeg => ({
  type: 'TRANSFER',
  from: { id: 'B', name: 'B' },
  to: { id: 'B2', name: 'B2' },
  distanceM
})

// Depok → Manggarai (07.12 and later), then Manggarai → Bekasi.
const first = [train('a1', '07:12', '07:46'), train('a2', '07:20', '07:54'), train('a3', '07:28', '08:02'), train('a4', '07:36', '08:10')]
const second = [train('b1', '07:52', '08:14'), train('b2', '08:00', '08:22'), train('b3', '08:10', '08:32')]
const legs = [ride(first), ride(second)]

describe('resolveTimedLegs', () => {
  it('chooses the first train on every leg by default', () => {
    const timed = resolveTimedLegs(legs, {})
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a1', 'b1'])
  })

  it('moves the later leg when an earlier pick lands after its train', () => {
    // a2 arrives 07.54, so b1 (07.52) is gone and b2 takes over.
    const timed = resolveTimedLegs(legs, { 0: 'a2' })
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a2', 'b2'])
  })

  it('starts a later leg at the first train it can make', () => {
    const second = resolveTimedLegs(legs, { 0: 'a2' })[1]!
    expect(second.options.map(option => [option.departure.tripId, option.blocked])).toEqual([['b2', null], ['b3', null]])
  })

  it('drops trains that have left, and boards the next one', () => {
    // 07.22: a1 and a2 both left more than the minute's grace ago.
    const timed = resolveTimedLegs(legs, {}, Date.parse(at('07:22')))
    expect(timed[0]!.options.map(option => option.departure.tripId)).toEqual(['a3', 'a4'])
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a3', 'b3'])
  })

  it('still offers a train due within the last minute', () => {
    const timed = resolveTimedLegs(legs, {}, Date.parse(at('07:12')) + 45_000)
    expect(timed[0]!.chosen.tripId).toBe('a1')
  })

  /*
   * Behind Sudirman's level crossing the engine says how late the ride before
   * may land, and that wins over the change allowance: b1 at 07.52 would make
   * a 07.46 arrival plus a minute, but the crossing shuts for it at 07.49.
   */
  describe('behind a level crossing', () => {
    const gated = [
      { ...train('b1', '07:52', '08:14'), connectBy: at('07:45') },
      { ...train('b2', '08:00', '08:22'), connectBy: at('07:53') },
      { ...train('b3', '08:10', '08:32'), connectBy: at('08:03') }
    ]
    const crossingLegs = [ride(first), walk(60), ride(gated)]

    it('misses a train the crossing shuts out, though the walk would make it', () => {
      expect(resolveTimedLegs(crossingLegs, {}).map(leg => leg.chosen.tripId)).toEqual(['a1', 'b2'])
    })

    it('connects from an arrival right at the cutoff', () => {
      // a2 lands 07.54, one minute past b2's cutoff, so b3.
      expect(resolveTimedLegs(crossingLegs, { 0: 'a2' }).map(leg => leg.chosen.tripId)).toEqual(['a2', 'b3'])
    })

    it('calls a change tight on the spare time before the cutoff', () => {
      const timed = resolveTimedLegs(crossingLegs, {})
      // a1 lands 07.46, b2's cutoff 07.53: seven minutes spare, not tight.
      expect(changeAt(crossingLegs, timed, 2)).toEqual({ gapS: 14 * 60, tight: false })
      const late = resolveTimedLegs([ride(first), walk(60), ride([{ ...train('b2', '08:00', '08:22'), connectBy: at('07:47') }])], {})
      expect(changeAt([ride(first), walk(60), ride(late[1]!.options.map(o => o.departure))], late, 2)?.tight).toBe(true)
    })
  })

  it('resolves nothing once every listed train has left', () => {
    expect(resolveTimedLegs(legs, {}, Date.parse(at('07:40')))).toEqual([])
  })

  /*
   * The engine lists a later leg long enough to connect from the earlier leg's
   * last train; the row shows the part around where the rider is.
   */
  it('shows a later leg from the first train it makes, at most a chip row', () => {
    const many = [
      train('c1', '07:40', '08:00'), train('c2', '07:50', '08:10'), train('c3', '08:00', '08:20'),
      train('c4', '08:05', '08:25'), train('c5', '08:10', '08:30'), train('c6', '08:15', '08:35')
    ]
    const second = resolveTimedLegs([ride(first), ride(many)], { 0: 'a2' })[1]!
    // a2 lands 07.54: c1 and c2 are missed, c3 is the first it makes.
    expect(second.options.map(option => option.departure.tripId)).toEqual(['c3', 'c4', 'c5', 'c6'])
  })

  it('slides the row so a later pick stays in view', () => {
    const many = [
      train('c1', '07:50', '08:00'), train('c2', '07:55', '08:05'), train('c3', '08:00', '08:10'),
      train('c4', '08:05', '08:15'), train('c5', '08:10', '08:20'), train('c6', '08:15', '08:25')
    ]
    const second = resolveTimedLegs([ride(first), ride(many)], { 1: 'c6' })[1]!
    expect(second.options.map(option => option.departure.tripId)).toEqual(['c3', 'c4', 'c5', 'c6'])
  })

  it('keeps a pick on a later leg without touching the earlier one', () => {
    const timed = resolveTimedLegs(legs, { 1: 'b3' })
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a1', 'b3'])
  })

  it('ignores a pick that no longer connects', () => {
    // b1 is picked but a3 arrives at 08.02, after it left.
    const timed = resolveTimedLegs(legs, { 0: 'a3', 1: 'b1' })
    expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a3', 'b3'])
  })

  it('reports the gap to the next boarding for each option', () => {
    const [firstLeg] = resolveTimedLegs(legs, {})
    expect(firstLeg!.options.map(option => option.gapToNextS)).toEqual([360, 360, 480, null])
  })

  it('treats a change as at least a minute even with no walk leg', () => {
    // a4 arrives 08.10, b3 leaves 08.10: a zero-second change is not a change.
    const [firstLeg] = resolveTimedLegs(legs, {})
    expect(firstLeg!.options[3]!.gapToNextS).toBeNull()
    expect(firstLeg!.options[3]!.blocked).toBe('NO_ONWARD')
  })

  it('charges the transfer walk at average pace', () => {
    // 600 m at 1.2 m/s is 500 s, so a 07.46 arrival cannot make a 07.52 train.
    const withWalk = [ride(first), walk(600), ride(second)]
    const timed = resolveTimedLegs(withWalk, {})
    expect(timed[1]!.chosen.tripId).toBe('b2')
  })

  it('skips untimed legs and yields nothing for an untimed journey', () => {
    expect(resolveTimedLegs([ride([])], {})).toEqual([])
  })

  it('re-times nothing when no train can finish the journey', () => {
    // Only reachable from a body whose lists disagree with themselves; the
    // caller then keeps the journey exactly as the API sent it.
    const late = [ride([train('a1', '09:00', '09:30')]), ride([train('b1', '07:00', '07:20')])]
    expect(resolveTimedLegs(late, {})).toEqual([])
  })

  describe('with the engine\'s change allowance', () => {
    // 600 m between the rides: the fallback would demand 500 s at average pace.
    const withAllowance = (minChangeS: number) => [
      ride(first),
      walk(600),
      { ...(ride(second) as FareResultLeg & { type: 'RIDE' }), minChangeS }
    ]

    it('trusts the engine over its own fallback', () => {
      // A brisk rider: the engine allows 300 s, so the 07.52 is made from a 07.46 arrival.
      const timed = resolveTimedLegs(withAllowance(300), {})
      expect(timed[1]!.chosen.tripId).toBe('b1')
      expect(timed[1]!.options[0]!.blocked).toBeNull()
    })

    it('judges tight on the spare time beyond the allowance, not on the gap', () => {
      const [firstLeg] = resolveTimedLegs(withAllowance(300), {})
      // a1 → b1 is a 360 s gap: only 60 s to spare, so tight.
      expect(firstLeg!.options[0]).toMatchObject({ gapToNextS: 360, tight: true })
      // a3 → b3 is 480 s: 180 s to spare.
      expect(firstLeg!.options[2]).toMatchObject({ gapToNextS: 480, tight: false })
    })

    it('reports the same verdict for the change row in the timeline', () => {
      const allowed = withAllowance(300)
      expect(changeAt(allowed, resolveTimedLegs(allowed, {}), 1)).toEqual({ gapS: 360, tight: true })
    })
  })

  describe('a train nothing later connects from', () => {
    // b's list ends at 08.10, so a4 (in 08.10) has no onward train.
    it('is offered but cannot be picked, and says why', () => {
      const [firstLeg] = resolveTimedLegs(legs, {})
      expect(firstLeg!.options.map(option => option.blocked)).toEqual([null, null, null, 'NO_ONWARD'])
    })

    it('ignores a pick of it rather than splitting the journey in two', () => {
      const timed = resolveTimedLegs(legs, { 0: 'a4' })
      expect(timed.map(leg => leg.chosen.tripId)).toEqual(['a1', 'b1'])
    })

    it('looks past the next leg to the ones after it', () => {
      // c only runs early: b3 cannot finish, so neither can a3, which only connects to b3.
      const third = [train('c1', '08:20', '08:30'), train('c2', '08:30', '08:40')]
      const timed = resolveTimedLegs([ride(first), ride(second), ride(third)], {})
      expect(timed[1]!.options.map(option => option.blocked)).toEqual([null, null, 'NO_ONWARD'])
      expect(timed[0]!.options.map(option => option.blocked)).toEqual([null, null, 'NO_ONWARD', 'NO_ONWARD'])
    })
  })
})

describe('journeyClockOf', () => {
  it('spans the first boarding to the last alighting', () => {
    expect(journeyClockOf(resolveTimedLegs(legs, { 0: 'a2' }))).toEqual({ departureAt: at('07:20'), arrivalAt: at('08:22') })
  })

  it('is null with nothing timed', () => {
    expect(journeyClockOf([])).toBeNull()
  })
})

const journeyOf = (): FareJourney => ({
  legs: [
    { ...(ride(first) as FareResultLeg & { type: 'RIDE' }), tripId: 'a1', departureAt: at('07:12'), arrivalAt: at('07:46'), stopTimes: [at('07:12')], lastService: true },
    { ...(ride(second) as FareResultLeg & { type: 'RIDE' }), tripId: 'b1', departureAt: at('07:52'), arrivalAt: at('08:14') }
  ],
  segments: [],
  totalFare: 6000,
  totalDistanceM: 1,
  transferCount: 1,
  labels: [],
  boardings: 2,
  walkDistanceM: 0,
  arrivalAt: at('08:14')
})

describe('retimeJourney', () => {
  it('returns the same object when nothing changed', () => {
    const base = journeyOf()
    expect(retimeJourney(base, resolveTimedLegs(base.legs, {}))).toBe(base)
  })

  // b1 stays b1 here, but the rider now reaches the crossing on a later train.
  it('forgets how to cross once any pick moves the clock', () => {
    const base = journeyOf()
    const crossing = { ...base, legs: [base.legs[0]!, { ...(base.legs[1] as FareResultLeg & { type: 'RIDE' }), crossingVia: 'CONCOURSE' as const }] }
    expect(retimeJourney(crossing, resolveTimedLegs(crossing.legs, { 0: 'a2' })).legs[1]).not.toHaveProperty('crossingVia')
    expect(retimeJourney(crossing, resolveTimedLegs(crossing.legs, {})).legs[1]).toHaveProperty('crossingVia', 'CONCOURSE')
  })

  it('moves every leg and the arrival, and drops what only the caught trip knew', () => {
    const base = journeyOf()
    const view = retimeJourney(base, resolveTimedLegs(base.legs, { 0: 'a2' }))
    const [firstLeg, secondLeg] = view.legs
    expect(firstLeg).toMatchObject({ tripId: 'a2', departureAt: at('07:20') })
    expect(firstLeg).not.toHaveProperty('stopTimes')
    expect(firstLeg).not.toHaveProperty('lastService')
    expect(secondLeg).toMatchObject({ tripId: 'b2' })
    expect(view.arrivalAt).toBe(at('08:22'))
  })

  it('drops the route-level later departures, which name the train just chosen', () => {
    const base = { ...journeyOf(), moreDepartures: [{ departureAt: at('12:00') }] }
    const view = retimeJourney(base, resolveTimedLegs(base.legs, { 0: 'a2' }))
    expect(view).not.toHaveProperty('moreDepartures')
  })

  it('does not mutate the journey it was given', () => {
    const base = journeyOf()
    retimeJourney(base, resolveTimedLegs(base.legs, { 0: 'a2' }))
    expect(base.arrivalAt).toBe(at('08:14'))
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
