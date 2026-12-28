import type { OtwJourney } from '@commute/schemas'
import { describe, expect, it } from 'vitest'
import { otwJourney } from '~/components/fare-sheet/steps.fixture'
import { deadlineNoticeOf, nextAskAt, planToArrive, planToLeave } from './leave-plan'

const at = (hhmm: string, day = 28) => `2026-12-${day}T${hhmm}:00+07:00`
const ms = (hhmm: string, day = 28) => Date.parse(at(hhmm, day))
type Run = [departs: string, arrives?: string]
const run = ([departs, arrives]: Run) => ({ departureAt: at(departs), ...(arrives ? { arrivalAt: at(arrives) } : {}) })
const train = (line: string, first: Run, ...more: Run[]): OtwJourney => ({
  ...otwJourney([{ line, at: at(first[0]) }]),
  ...(first[1] ? { arrivalAt: at(first[1]) } : {}),
  departures: { byBoard: [], more: more.map(run) }
})
const bus = (over: Partial<OtwJourney> = {}): OtwJourney => ({ ...otwJourney([{ line: 'TJ:1' }]), ...over })

describe('deadlineNoticeOf', () => {
  it('warns about a late trip, even when the arrive-by request failed', () => {
    expect(deadlineNoticeOf({ missed: false, late: true })).toBe('Udah gak keburu')
    expect(deadlineNoticeOf({ missed: true, late: true })).toBe('Udah gak keburu')
  })

  it('says a missed deadline is tight when the trip still makes it', () => {
    expect(deadlineNoticeOf({ missed: true, late: false })).toBe('Udah mepet')
    expect(deadlineNoticeOf({ missed: false, late: false })).toBeNull()
  })
})

describe('planToLeave', () => {
  it('takes the trip that arrives first, not the one that leaves first', () => {
    const slow = train('KCI:B', ['07:20', '08:40'], ['07:30', '08:50'])
    const fast = train('KCI:C', ['07:25', '08:15'], ['07:35', '08:25'], ['07:45', '08:35'], ['07:55', '08:45'])
    expect(planToLeave([slow, fast], ms('07:04'), 15)).toMatchObject({
      journey: fast, leaveAt: at('07:10'), boardsAt: at('07:25'), arrivalAt: at('08:15'), others: [at('07:20'), at('07:30')]
    })
  })

  it('leaves later when two arrive together', () => {
    const early = train('KCI:B', ['07:20', '08:15'])
    const late = train('KCI:C', ['07:30', '08:15'])
    expect(planToLeave([early, late], ms('07:00'), 10)!.journey).toBe(late)
  })

  it('counts a train exactly the minutes away, and not a second later', () => {
    const journey = train('KCI:B', ['07:27', '08:00'], ['07:40', '08:13'])
    expect(planToLeave([journey], ms('07:12'), 15)!.boardsAt).toBe(at('07:27'))
    expect(planToLeave([journey], ms('07:12') + 1000, 15)!.boardsAt).toBe(at('07:40'))
  })

  it('takes the first to leave when no arrival is known, and any known arrival over it', () => {
    const toBus = train('KCI:B', ['07:30'], ['07:20'])
    expect(planToLeave([toBus], ms('07:00'), 10)!.boardsAt).toBe(at('07:20'))
    const timed = train('KCI:C', ['07:40', '08:30'])
    expect(planToLeave([toBus, timed], ms('07:00'), 10)!.journey).toBe(timed)
  })

  it('has no leaving time for a bus first, even with a timed train after it', () => {
    const journey = otwJourney([{ line: 'TJ:1' }, { line: 'KCI:B', at: at('07:40') }])
    expect(planToLeave([journey], ms('07:00'), 10)).toMatchObject({ journey, leaveAt: null })
  })

  it('works across midnight, and has nothing once all are gone or over', () => {
    const journey = { ...train('KCI:B', ['23:50', '23:59']), departures: { byBoard: [], more: [{ departureAt: at('00:05', 29), arrivalAt: at('00:30', 29) }] } }
    expect(planToLeave([journey], ms('23:45'), 10)!.leaveAt).toBe(at('23:55'))
    expect(planToLeave([journey], ms('00:00', 29), 10)).toBeNull()
    expect(planToLeave([bus({ departures: { byBoard: [], resumesAt: at('05:00', 29) } })], ms('23:45'), 10)).toBeNull()
  })
})

describe('planToArrive', () => {
  // In an arrive-by answer, `more` is earlier.
  const answer = train('KCI:B', ['07:52', '08:44'], ['07:40', '08:32'], ['07:31', '08:21'], ['07:20', '08:10'])

  it('waits for the last train that makes it, with earlier ones beside it', () => {
    expect(planToArrive([answer], ms('07:00'), 15)).toMatchObject({ leaveAt: at('07:37'), arrivalAt: at('08:44'), others: [at('07:25'), at('07:16')] })
  })

  it('leaves out earlier ones that have gone', () => {
    expect(planToArrive([answer], ms('07:20'), 15)!.others).toEqual([at('07:25')])
  })

  it('is null once the last has gone, or when every train is late', () => {
    expect(planToArrive([answer], ms('07:38'), 15)).toBeNull()
    expect(planToArrive([{ ...answer, late: true }], ms('07:00'), 15)).toBeNull()
  })

  it('uses the time to be at the stop for a bus', () => {
    expect(planToArrive([bus({ leaveBy: at('07:50') })], ms('07:00'), 10)).toMatchObject({ leaveAt: at('07:40'), approx: true })
  })
})

describe('nextAskAt', () => {
  const reachAt = ms('23:50')
  it('asks for the restart, unchanged, or for when the rider gets there', () => {
    expect(nextAskAt({ answered: false, resumesAt: at('03:52', 29), reachAt })).toBe(at('03:52', 29))
    expect(Date.parse(nextAskAt({ answered: false, resumesAt: at('23:41'), reachAt })!)).toBe(ms('23:40'))
    expect(Date.parse(nextAskAt({ answered: true, resumesAt: null, reachAt })!)).toBe(ms('23:40'))
  })
  it('asks nothing after a failed request', () => {
    expect(nextAskAt({ answered: false, resumesAt: null, reachAt })).toBeNull()
  })
})
