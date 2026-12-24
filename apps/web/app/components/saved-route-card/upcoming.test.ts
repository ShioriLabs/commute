import type { OtwJourney } from '@commute/schemas'
import { describe, expect, it } from 'vitest'
import { ridesOf } from '~/components/fare-sheet/steps'
import { otwJourney } from '~/components/fare-sheet/steps.fixture'
import { resumeTimeOf, upcomingJourneys } from './upcoming'

const journey = (line: string, at?: string): OtwJourney => otwJourney([{ line, at }])

const now = Date.parse('2026-10-01T08:00:00+07:00')

describe('upcomingJourneys', () => {
  it('sorts timed rows by boarding time and drops departed ones', () => {
    const rows = upcomingJourneys([
      journey('KCI:B', '2026-10-01T08:20:00+07:00'),
      journey('KCI:B', '2026-10-01T07:55:00+07:00'),
      journey('KCI:C', '2026-10-01T08:05:00+07:00')
    ], now, 3)
    expect(rows.map(row => row.departures[0]!.departureAt)).toEqual([
      '2026-10-01T08:05:00+07:00',
      '2026-10-01T08:20:00+07:00'
    ])
  })

  it('puts untimed journeys after timed ones, in planner order', () => {
    const rows = upcomingJourneys([
      journey('TJ:1'),
      journey('KCI:B', '2026-10-01T08:20:00+07:00'),
      journey('TJ:9')
    ], now, 3)
    expect(rows.map(row => ridesOf(row.journey)[0]!.line)).toEqual(['KCI:B', 'TJ:1', 'TJ:9'])
  })

  /*
   * A body held for a whole slot: the route's own train left at 07:55, but the
   * 08:06 riding along with it is still to come, so the route stays and leads
   * with that one.
   */
  it('keeps a route whose own train has left while a later one has not', () => {
    const stale = { ...journey('KCI:B', '2026-10-01T07:55:00+07:00'), departures: { byBoard: [], more: [{ departureAt: '2026-10-01T08:06:00+07:00' }, { departureAt: '2026-10-01T08:17:00+07:00' }] } }
    const [row] = upcomingJourneys([stale, journey('KCI:C', '2026-10-01T08:10:00+07:00')], now, 3)
    expect(row!.journey).toBe(stale)
    expect(row!.departures.map(d => d.departureAt)).toEqual(['2026-10-01T08:06:00+07:00', '2026-10-01T08:17:00+07:00'])
  })

  it('gives an untimed row no departures', () => {
    const [row] = upcomingJourneys([journey('TJ:1')], now, 3)
    expect(row!.departures).toEqual([])
  })

  it('caps the list', () => {
    const rows = upcomingJourneys([
      journey('KCI:B', '2026-10-01T08:10:00+07:00'),
      journey('KCI:B', '2026-10-01T08:20:00+07:00'),
      journey('KCI:B', '2026-10-01T08:30:00+07:00')
    ], now, 2)
    expect(rows).toHaveLength(2)
  })
})

describe('ended routes', () => {
  const ended = (resumesAt: string): OtwJourney => ({ ...journey('KCI:C'), departures: { byBoard: [], resumesAt } })

  it('drops routes whose service has ended instead of listing them untimed', () => {
    expect(upcomingJourneys([ended('2026-10-02T04:28:00+07:00')], now, 3)).toEqual([])
  })

  it('keeps live rows beside an ended route', () => {
    const live = journey('KCI:B', '2026-10-01T08:20:00+07:00')
    expect(upcomingJourneys([ended('2026-10-02T04:28:00+07:00'), live], now, 3).map(row => row.journey)).toEqual([live])
  })

  it('reports the earliest restart', () => {
    expect(resumeTimeOf([
      ended('2026-10-02T05:10:00+07:00'),
      journey('TJ:1'),
      ended('2026-10-02T04:28:00+07:00')
    ])).toBe('2026-10-02T04:28:00+07:00')
    expect(resumeTimeOf([journey('TJ:1')])).toBeNull()
  })
})
