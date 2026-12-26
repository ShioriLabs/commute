import { describe, expect, it } from 'vitest'
import type { Line, OtwJourney, OtwResult } from '@commute/schemas'
import { JOURNEY_LABELS, JOURNEY_LABEL_DESCRIPTIONS } from './journey-labels'
import { arriveByNoticeOf, ENDPOINT_ROUNDEL_MAX, endpointRoundelLines, estimatedDurationOf, liveDeparturesOf, sortJourneyLabels, walkOnlyLength } from './journeys'
import { otwJourney, station } from './steps.fixture'

describe('sortJourneyLabels', () => {
  it('puts price first, whatever order the engine assigned', () => {
    expect(sortJourneyLabels(['SHORTEST_WAIT', 'CHEAPEST'])).toEqual(['CHEAPEST', 'SHORTEST_WAIT'])
  })

  it('orders a one-seat ride that wins several axes', () => {
    expect(sortJourneyLabels(['LEAST_WALKING', 'SHORTEST_WAIT', 'FEWEST_CHANGES']))
      .toEqual(['FEWEST_CHANGES', 'LEAST_WALKING', 'SHORTEST_WAIT'])
  })

  it('drops nothing and invents nothing', () => {
    expect(sortJourneyLabels([])).toEqual([])
    expect(sortJourneyLabels(['CHEAPEST'])).toEqual(['CHEAPEST'])
  })
})

describe('journey label copy', () => {
  it('has a label and a description for every axis', () => {
    for (const [key, label] of Object.entries(JOURNEY_LABELS)) {
      expect(label.length, key).toBeGreaterThan(0)
      expect(JOURNEY_LABEL_DESCRIPTIONS[key as keyof typeof JOURNEY_LABELS].length, key).toBeGreaterThan(0)
    }
  })

  // See utils/fare-criteria.ts.
  it('never promises a duration or an arrival time', () => {
    const forbidden = /cepat|menit|jam |tiba|sampai lebih/i
    for (const [key, text] of Object.entries({ ...JOURNEY_LABELS, ...JOURNEY_LABEL_DESCRIPTIONS })) {
      expect(text, `${key}: "${text}"`).not.toMatch(forbidden)
    }
  })
})

describe('endpointRoundelLines', () => {
  const line = (lineCode: string): Line => ({ name: `Lin ${lineCode}`, lineCode, colorCode: '#25B8EB' })
  const station = (...codes: string[]) => ({ operator: 'KCI' as const, sortedLines: codes.map(line) })

  // The ridden line alone.
  it('shows the ridden line alone once a route exists', () => {
    const ridden = { line: line('C'), operator: 'KCI' }
    expect(endpointRoundelLines(station('A', 'B', 'C'), ridden)).toEqual([ridden])
  })

  // No line is chosen yet, so show what the stop has.
  it('stacks the stop\'s own lines when nothing is routed', () => {
    const stacked = endpointRoundelLines(station('A', 'B'), null)
    expect(stacked.map(l => l.line.lineCode)).toEqual(['A', 'B'])
  })

  // See ENDPOINT_ROUNDEL_MAX.
  it('caps the stack at three', () => {
    expect(endpointRoundelLines(station('1', '2', '3', '4', '5'), null)).toHaveLength(3)
  })

  it('keeps display order when it stacks', () => {
    const stacked = endpointRoundelLines(station('7T', '10', '13'), null)
    expect(stacked.map(l => l.line.lineCode)).toEqual(['7T', '10', '13'])
  })

  // They all take the stop's operator.
  it('signs a stacked roundel with the stop\'s operator', () => {
    expect(endpointRoundelLines(station('A'), null)[0]!.operator).toBe('KCI')
  })

  // Never a list of undefined.
  it('says nothing when there is no station and no route', () => {
    expect(endpointRoundelLines(null, null)).toEqual([])
    expect(endpointRoundelLines(station(), null)).toEqual([])
  })
})

describe('endpointRoundelLines cap', () => {
  const line = (lineCode: string): Line => ({ name: `Lin ${lineCode}`, lineCode, colorCode: '#25B8EB' })
  const station = (...codes: string[]) => ({ operator: 'KCI' as const, sortedLines: codes.map(line) })

  // The panel has less room than the rail.
  it('takes a caller-supplied cap', () => {
    expect(endpointRoundelLines(station('1', '2', '3', '4'), null, 2)).toHaveLength(2)
    expect(endpointRoundelLines(station('1', '2', '3', '4'), null)).toHaveLength(ENDPOINT_ROUNDEL_MAX)
  })

  // The last one is on top and readable, so cut from the front.
  it('keeps the anchor when it caps', () => {
    const capped = endpointRoundelLines(station('7T', '10', '13'), null, 2)
    expect(capped.map(l => l.line.lineCode)).toEqual(['10', '13'])
  })

  it('anchors on the same line whatever the cap', () => {
    const anchorOf = (max?: number) =>
      endpointRoundelLines(station('A', 'B', 'C'), null, max).at(-1)!.line.lineCode
    expect(anchorOf(2)).toBe(anchorOf())
  })

  // A ridden end is always one line.
  it('does not apply the cap to a ridden line', () => {
    const ridden = { line: line('C'), operator: 'KCI' }
    expect(endpointRoundelLines(station('A', 'B', 'C'), ridden, 2)).toEqual([ridden])
  })
})

describe('liveDeparturesOf', () => {
  const at = (hhmm: string) => `2026-10-05T${hhmm}:00+07:00`
  const timed = (departureAt?: string, extra: Partial<OtwJourney> = {}) => otwJourney([{ at: departureAt }], extra)
  const now = Date.parse(at('08:00'))

  it('leads with the card\'s own train, then the ones riding along', () => {
    const journey = timed(at('08:11'), {
      arrivalAt: at('08:56'),
      departures: { byBoard: [], more: [{ departureAt: at('08:22'), arrivalAt: at('09:07') }, { departureAt: at('08:33') }] }
    })
    expect(liveDeparturesOf(journey, now)).toEqual([
      { departureAt: at('08:11'), arrivalAt: at('08:56') },
      { departureAt: at('08:22'), arrivalAt: at('09:07') },
      { departureAt: at('08:33') }
    ])
  })

  // The card's own train has gone, the next has not.
  it('drops the trains that have already left', () => {
    const journey = timed(at('07:55'), { departures: { byBoard: [], more: [{ departureAt: at('08:06') }] } })
    expect(liveDeparturesOf(journey, now).map(d => d.departureAt)).toEqual([at('08:06')])
  })

  it('is empty for an untimed route', () => {
    expect(liveDeparturesOf(timed(), now)).toEqual([])
  })

  it('leads with its own train alone when nothing rides along', () => {
    expect(liveDeparturesOf(timed(at('08:11')), now)).toEqual([{ departureAt: at('08:11') }])
  })
})

describe('estimatedDurationOf', () => {
  it('prints an estimated bus journey with its ± mark', () => {
    expect(estimatedDurationOf(otwJourney([{}], { estimate: { durationS: 2700, fromS: 0 } }))).toBe('±45 mnt')
  })

  // Count from the train.
  it('counts from the first boarding when a timed ride opens the journey', () => {
    expect(estimatedDurationOf(otwJourney([{}], { estimate: { durationS: 3000, fromS: 480 } }))).toBe('±42 mnt')
  })

  it('says nothing without an estimate, or with an impossible one', () => {
    expect(estimatedDurationOf(otwJourney([{}]))).toBeNull()
    expect(estimatedDurationOf(otwJourney([{}], { estimate: { durationS: 300, fromS: 300 } }))).toBeNull()
  })
})

describe('walkOnlyLength', () => {
  const walk = (distanceM: number) => ({ type: 'WALK' as const, from: station('KCI-SUD'), to: station('MRTJ-DKA'), distanceM, durationS: 150 })
  it('gives the metres, or the time where the distance is not measured', () => {
    expect(walkOnlyLength(otwJourney([[walk(90)]]))).toBe('90 m')
    expect(walkOnlyLength(otwJourney([[walk(0)]]))).toBe('±3 mnt')
  })
  it('is null once there is something to ride', () => {
    expect(walkOnlyLength(otwJourney([[walk(90)], {}]))).toBeNull()
  })
})

describe('arriveByNoticeOf', () => {
  const at = (hhmm: string) => `2026-12-28T${hhmm}:00+07:00`
  const leaving = (hhmm: string, late?: true) => otwJourney([{ at: at(hhmm), arrivesAt: at('08:20') }], late && { late })
  const bus = otwJourney([{ line: 'TJ:1' }])
  const busBy = (hhmm: string) => otwJourney([{ line: 'TJ:1' }], { leaveBy: at(hhmm) })
  const answer = (journeys: OtwJourney[], arriveBy: string | undefined = at('08:30')): OtwResult =>
    ({ from: station('KCI-A'), to: station('KCI-B'), journeys, arriveBy })
  const notice = (result: OtwResult, now: string) => arriveByNoticeOf(result, Date.parse(at(now)))

  it('says nothing while a train still makes it', () => {
    expect(notice(answer([leaving('07:42'), leaving('07:20')]), '07:30')).toBeNull()
  })
  it('names the last train once it has left, buses or not', () => {
    expect(notice(answer([leaving('07:42'), leaving('07:20'), bus]), '07:50')).toEqual({ kind: 'MISSED', departureAt: at('07:42') })
  })
  it('says when no train arrives that early', () => {
    expect(notice(answer([leaving('04:00', true), bus]), '03:30')).toEqual({ kind: 'LATE', arriveBy: at('08:30') })
  })
  it('says nothing while a bus still makes it, even with every train gone or late', () => {
    expect(notice(answer([leaving('07:42'), busBy('07:50')]), '07:45')).toBeNull()
    expect(notice(answer([busBy('07:50'), leaving('04:00', true)]), '07:45')).toBeNull()
    expect(notice(answer([leaving('07:42'), busBy('07:30')]), '07:35')).toBeNull()
  })
  it('names the latest bus time once it is too late, trains first', () => {
    expect(notice(answer([busBy('07:15'), busBy('07:25')]), '07:30')).toEqual({ kind: 'MISSED_BUS', leaveBy: at('07:25') })
    expect(notice(answer([leaving('07:20'), busBy('07:25')]), '07:30')).toEqual({ kind: 'MISSED', departureAt: at('07:20') })
  })
  it('stays quiet for buses without a time, and for a normal answer', () => {
    expect(notice(answer([bus]), '07:50')).toBeNull()
    expect(arriveByNoticeOf({ ...answer([leaving('07:42')]), arriveBy: undefined }, Date.parse(at('09:00')))).toBeNull()
  })
})
