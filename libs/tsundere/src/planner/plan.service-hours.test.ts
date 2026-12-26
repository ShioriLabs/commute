import { describe, expect, it } from 'vitest'
import { buildGraph, type RouteLeg } from '../router'
import { plan } from './plan'
import type { ServiceWindow } from './service-hours'

const edge = (lineCode: string, from: string, to: string, distance = 1000) => ([
  { lineCode, fromStationId: from, toStationId: to, distance },
  { lineCode, fromStationId: to, toStationId: from, distance }
])

const at = (h: number, m = 0) => h * 3600 + m * 60

/**
 * DAY is direct and shuts at 22:00. NIGHT is longer and never shuts (Koridor 1 AMARI), so it must
 * win at 03:00.
 */
const edges = [
  ...edge('DAY', 'TJ-A', 'TJ-B', 1000),
  ...edge('DAY', 'TJ-B', 'TJ-Z', 1000),
  ...edge('NIGHT', 'TJ-A', 'TJ-M', 3000),
  ...edge('NIGHT', 'TJ-M', 'TJ-Z', 3000)
]
const graph = buildGraph(edges, [])

const DAYTIME: ServiceWindow = [at(5), at(22)]
const ROUND_THE_CLOCK: ServiceWindow = [0, 86399]
const serviceHours = new Map<string, ServiceWindow>([
  ['DAY', DAYTIME],
  ['NIGHT', ROUND_THE_CLOCK]
])

const linesOf = (journey: { legs: readonly RouteLeg[] }) =>
  journey.legs.flatMap(l => l.type === 'RIDE' ? [l.lineCode] : [])

describe('plan with service hours', () => {
  it('takes the direct corridor during the day', () => {
    const [best] = plan(graph, 'TJ-A', 'TJ-Z', {
      departureS: at(13),
      serviceHours
    })
    expect(best).toBeDefined()
    expect(linesOf(best!)).toEqual(['DAY'])
  })

  // Never offer a bus that isn't running.
  it('falls back to the all-night corridor at 3am', () => {
    const journeys = plan(graph, 'TJ-A', 'TJ-Z', {
      departureS: at(3),
      serviceHours
    })
    expect(journeys.length).toBeGreaterThan(0)
    for (const journey of journeys) expect(linesOf(journey)).not.toContain('DAY')
    expect(linesOf(journeys[0]!)).toEqual(['NIGHT'])
  })

  it('reopens the direct corridor the minute service starts', () => {
    const justBefore = plan(graph, 'TJ-A', 'TJ-Z', { departureS: at(4, 59), serviceHours })
    const justAfter = plan(graph, 'TJ-A', 'TJ-Z', { departureS: at(5), serviceHours })
    expect(justBefore.some(j => linesOf(j).includes('DAY'))).toBe(false)
    expect(justAfter.some(j => linesOf(j).includes('DAY'))).toBe(true)
  })

  // Without service hours, nothing changes.
  describe('backwards compatibility', () => {
    it('ignores service hours when no departure time is given', () => {
      const [best] = plan(graph, 'TJ-A', 'TJ-Z', { serviceHours })
      expect(linesOf(best!)).toEqual(['DAY'])
    })

    it('ignores a departure time when no service hours are given', () => {
      const [best] = plan(graph, 'TJ-A', 'TJ-Z', { departureS: at(3) })
      expect(linesOf(best!)).toEqual(['DAY'])
    })

    it('leaves a line with no window of its own always open', () => {
      const partial = new Map<string, ServiceWindow>([['DAY', DAYTIME]])
      const [best] = plan(graph, 'TJ-A', 'TJ-Z', { departureS: at(3), serviceHours: partial })
      // NIGHT has no window, so it stays open.
      expect(linesOf(best!)).toEqual(['NIGHT'])
    })
  })

  // Normal for rail. A wrong comparison closes the line all day without an error, so check both
  // sides of midnight.
  describe('a corridor running past midnight', () => {
    const overnight = new Map<string, ServiceWindow>([
      ['DAY', [at(3, 50), at(1, 7)]],
      ['NIGHT', ROUND_THE_CLOCK]
    ])

    it('is boardable on both sides of midnight', () => {
      for (const t of [at(0, 30), at(1, 7), at(4), at(23, 59)]) {
        const [best] = plan(graph, 'TJ-A', 'TJ-Z', { departureS: t, serviceHours: overnight })
        expect(linesOf(best!)).toEqual(['DAY'])
      }
    })

    it('is closed inside its overnight break', () => {
      for (const t of [at(1, 8), at(2, 30), at(3, 49)]) {
        const journeys = plan(graph, 'TJ-A', 'TJ-Z', { departureS: t, serviceHours: overnight })
        for (const journey of journeys) expect(linesOf(journey)).not.toContain('DAY')
      }
    })
  })

  // Never cut a ride that started while the line was open.
  it('does not filter the stops a boarded line merely passes through', () => {
    const throughLine = [
      ...edge('THROUGH', 'TJ-A', 'TJ-B'),
      ...edge('THROUGH', 'TJ-B', 'TJ-C'),
      ...edge('THROUGH', 'TJ-C', 'TJ-D')
    ]
    const [best] = plan(buildGraph(throughLine, []), 'TJ-A', 'TJ-D', {
      departureS: at(13),
      serviceHours: new Map([['THROUGH', DAYTIME]])
    })
    expect(best).toBeDefined()
    // Boards once at A and rides through B and C.
    expect(best!.criteria.boardings).toBe(1)
    expect(best!.legs).toHaveLength(1)
  })

  it('returns nothing when every line is shut', () => {
    const allClosed = new Map<string, ServiceWindow>([
      ['DAY', DAYTIME],
      ['NIGHT', DAYTIME]
    ])
    expect(plan(graph, 'TJ-A', 'TJ-Z', { departureS: at(3), serviceHours: allClosed })).toEqual([])
  })
})
