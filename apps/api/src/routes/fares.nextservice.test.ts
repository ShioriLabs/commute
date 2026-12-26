import { describe, expect, it } from 'vitest'
import { loadGraph } from '@commute/tsundere'
import { nextServiceAt } from 'routes/fares'
import { SERVICE_HOURS } from 'db/data/service-hours'

/** Real lines on the real SERVICE_HOURS. `9C` runs 05:00-22:00; `1` never closes. */
const edge = (lineCode: string, from: string, to: string, distance = 1000) => ([
  { lineCode, fromStationId: from, toStationId: to, distance },
  { lineCode, fromStationId: to, toStationId: from, distance }
])

const at = (h: number, m = 0) => new Date(`2026-09-07T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+07:00`)
const context = (departureAt: Date) => ({ paymentMethod: 'STORED_VALUE' as const, departureAt })

describe('nextServiceAt', () => {
  // Reachable by a daytime corridor only.
  const daytimeOnly = loadGraph({ edges: edge('9C', 'TJ-X', 'TJ-Y'), transfers: [] })

  it('reports the next opening when the only corridor is shut', () => {
    const found = nextServiceAt(daytimeOnly, 'TJ-X', 'TJ-Y', context(at(3)))
    expect(found).not.toBeNull()
    // 9C opens at 05:00.
    expect(found!.departureS).toBe(5 * 3600)
    expect(found!.at.toISOString()).toBe('2026-09-06T22:00:00.000Z') // 05:00 WIB
  })

  // No path at all is NO_ROUTE, not "come back later".
  it('returns null when no opening makes the pair routable', () => {
    const disconnected = loadGraph({
      edges: [...edge('9C', 'TJ-X', 'TJ-Y'), ...edge('9C', 'TJ-P', 'TJ-Q')],
      transfers: []
    })
    expect(nextServiceAt(disconnected, 'TJ-X', 'TJ-Q', context(at(3)))).toBeNull()
  })

  // The last opening has passed.
  it('does not wrap into tomorrow', () => {
    expect(nextServiceAt(daytimeOnly, 'TJ-X', 'TJ-Y', context(at(23)))).toBeNull()
  })

  it('is not consulted for a corridor that never closes', () => {
    // Koridor 1 runs all day.
    expect(SERVICE_HOURS['1']?.ALL).toEqual([0, 86399])
  })
})
