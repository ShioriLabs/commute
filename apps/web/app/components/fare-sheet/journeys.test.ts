import { describe, expect, it } from 'vitest'
import type { FareJourney, Line } from '@commute/schemas'
import { JOURNEY_LABELS, JOURNEY_LABEL_DESCRIPTIONS } from './journey-labels'
import { ENDPOINT_ROUNDEL_MAX, endpointRoundelLines, estimatedDurationOf, liveDeparturesOf, sortJourneyLabels } from './journeys'

const journey = (over: Partial<FareJourney> = {}): FareJourney => ({
  legs: [],
  segments: [],
  totalFare: 10500,
  totalDistanceM: 27463,
  transferCount: 2,
  labels: [],
  boardings: 3,
  walkDistanceM: 460,
  ...over
})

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

  /*
   * The engine has no timetable and no duration model. Copy that reads as a
   * time promise ("tercepat", "sampai 20 menit lagi") would claim something it
   * cannot compute, which is the rule utils/fare-criteria.ts sets out. Guard it
   * here so a later copy edit has to argue with a failing test.
   */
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

  /*
   * Routed: the journey has named the line, so the stack collapses to it. The
   * other lines serving the stop are not part of this trip, and saying which
   * one is ridden is the whole point of the roundel.
   */
  it('shows the ridden line alone once a route exists', () => {
    const ridden = { line: line('C'), operator: 'KCI' }
    expect(endpointRoundelLines(station('A', 'B', 'C'), ridden)).toEqual([ridden])
  })

  // Unrouted: nothing has picked a line yet, so the row says what the stop is
  // rather than implying one of its lines was chosen.
  it('stacks the stop\'s own lines when nothing is routed', () => {
    const stacked = endpointRoundelLines(station('A', 'B'), null)
    expect(stacked.map(l => l.line.lineCode)).toEqual(['A', 'B'])
  })

  /*
   * Juanda serves 11. Past three the discs behind the anchor stop resolving as
   * separate marks, so a fourth adds width without adding a fact — see
   * ENDPOINT_ROUNDEL_MAX.
   */
  it('caps the stack at three', () => {
    expect(endpointRoundelLines(station('1', '2', '3', '4', '5'), null)).toHaveLength(3)
  })

  it('keeps display order when it stacks', () => {
    const stacked = endpointRoundelLines(station('7T', '10', '13'), null)
    expect(stacked.map(l => l.line.lineCode)).toEqual(['7T', '10', '13'])
  })

  // Every roundel in a stack is the stop's own, so they all take its operator.
  it('signs a stacked roundel with the stop\'s operator', () => {
    expect(endpointRoundelLines(station('A'), null)[0]!.operator).toBe('KCI')
  })

  // The row draws its placeholder dot off an empty stack; it must never get a
  // list of undefineds to map over.
  it('says nothing when there is no station and no route', () => {
    expect(endpointRoundelLines(null, null)).toEqual([])
    expect(endpointRoundelLines(station(), null)).toEqual([])
  })
})

describe('endpointRoundelLines cap', () => {
  const line = (lineCode: string): Line => ({ name: `Lin ${lineCode}`, lineCode, colorCode: '#25B8EB' })
  const station = (...codes: string[]) => ({ operator: 'KCI' as const, sortedLines: codes.map(line) })

  /*
   * The fare panel's fields have less room to grow into than the map rail's
   * rows, so they ask for a shallower stack. The default stays the rail's.
   */
  it('takes a caller-supplied cap', () => {
    expect(endpointRoundelLines(station('1', '2', '3', '4'), null, 2)).toHaveLength(2)
    expect(endpointRoundelLines(station('1', '2', '3', '4'), null)).toHaveLength(ENDPOINT_ROUNDEL_MAX)
  })

  /*
   * The ANCHOR is the last entry — the one drawn on top, and the only one whose
   * code can be read. Capping off the front keeps it, so a stop signs itself the
   * same way in the panel as on the map rail; capping off the back would promote
   * a different line to the readable slot and make the two surfaces disagree
   * about the same station.
   */
  it('keeps the anchor when it caps', () => {
    const capped = endpointRoundelLines(station('7T', '10', '13'), null, 2)
    expect(capped.map(l => l.line.lineCode)).toEqual(['10', '13'])
  })

  it('anchors on the same line whatever the cap', () => {
    const anchorOf = (max?: number) =>
      endpointRoundelLines(station('A', 'B', 'C'), null, max).at(-1)!.line.lineCode
    expect(anchorOf(2)).toBe(anchorOf())
  })

  // A routed end is one line whatever the cap says: the cap is about how many of
  // a STOP's lines to show, and a ride has already answered that with one.
  it('does not apply the cap to a ridden line', () => {
    const ridden = { line: line('C'), operator: 'KCI' }
    expect(endpointRoundelLines(station('A', 'B', 'C'), ridden, 2)).toEqual([ridden])
  })
})

describe('liveDeparturesOf', () => {
  const at = (hhmm: string) => `2026-10-05T${hhmm}:00+07:00`
  const timed = (departureAt?: string, extra: Partial<FareJourney> = {}): FareJourney => ({
    legs: [{
      type: 'RIDE',
      line: 'KCI:C',
      operator: 'KCI',
      from: { id: 'KCI-CUK', name: 'Cakung' },
      to: { id: 'KCI-SUD', name: 'Sudirman' },
      stationCount: 2,
      stops: [],
      headsign: null,
      distanceM: 20000,
      ...(departureAt ? { departureAt } : {})
    }],
    segments: [],
    totalFare: 3000,
    totalDistanceM: 20000,
    transferCount: 0,
    labels: [],
    boardings: 1,
    walkDistanceM: 0,
    ...extra
  })
  const now = Date.parse(at('08:00'))

  it('leads with the card\'s own train, then the ones riding along', () => {
    const journey = timed(at('08:11'), {
      arrivalAt: at('08:56'),
      moreDepartures: [{ departureAt: at('08:22'), arrivalAt: at('09:07') }, { departureAt: at('08:33') }]
    })
    expect(liveDeparturesOf(journey, now)).toEqual([
      { departureAt: at('08:11'), arrivalAt: at('08:56') },
      { departureAt: at('08:22'), arrivalAt: at('09:07') },
      { departureAt: at('08:33') }
    ])
  })

  // A body held for a whole slot: the card's own train has gone, the next has not.
  it('drops the trains that have already left', () => {
    const journey = timed(at('07:55'), { moreDepartures: [{ departureAt: at('08:06') }] })
    expect(liveDeparturesOf(journey, now).map(d => d.departureAt)).toEqual([at('08:06')])
  })

  it('is empty for an untimed route', () => {
    expect(liveDeparturesOf(timed(), now)).toEqual([])
  })

  it('reads a body cached before more departures existed', () => {
    expect(liveDeparturesOf(timed(at('08:11')), now)).toEqual([{ departureAt: at('08:11') }])
  })
})

describe('estimatedDurationOf', () => {
  it('prints an estimated bus journey with its ± mark', () => {
    expect(estimatedDurationOf(journey({ estimate: { durationS: 2700, fromS: 0, rideS: [1800] } }))).toBe('±45 mnt')
  })

  // A train-then-bus card counts from boarding the train, like a timed card.
  it('counts from the first boarding when a timed ride opens the journey', () => {
    expect(estimatedDurationOf(journey({ estimate: { durationS: 3000, fromS: 480, rideS: [null, 1200] } }))).toBe('±42 mnt')
  })

  it('says nothing without an estimate, or with an impossible one', () => {
    expect(estimatedDurationOf(journey())).toBeNull()
    expect(estimatedDurationOf(journey({ estimate: { durationS: 300, fromS: 300, rideS: [] } }))).toBeNull()
  })
})
