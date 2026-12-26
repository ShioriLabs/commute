import type { Edge } from 'db/schemas/edges'
import type { Transfer } from 'db/schemas/transfers'
import { loadGraph } from '@commute/tsundere'
import { describe, expect, it } from 'vitest'
import { summarizeFares } from 'utils/fare-summary'

// Check the seam with @commute/tsundere: Kysely rows must fit its inputs, and `noTap` must reach the fares.

/** Type these as full Kysely rows on purpose. */
const edges: Edge[] = [
  {
    id: 'C:KCI-A->KCI-B',
    lineCode: 'C',
    fromStationId: 'KCI-A',
    toStationId: 'KCI-B',
    distance: 2000,
    durationSeconds: 240,
    createdAt: new Date(),
    updatedAt: new Date()
  },
  {
    id: 'C:KCI-B->KCI-A',
    lineCode: 'C',
    fromStationId: 'KCI-B',
    toStationId: 'KCI-A',
    distance: 2000,
    durationSeconds: 240,
    createdAt: new Date(),
    updatedAt: new Date()
  }
]

const transfers: Transfer[] = [
  {
    id: 'KCI-B->MRTJ-C',
    dataType: 'INTERNAL',
    fromStationId: 'KCI-B',
    toStationId: 'MRTJ-C',
    toStationData: null,
    distance: 250,
    notes: null,
    // D1 stores an integer.
    noTap: 1,
    fromExitId: null,
    toExitId: null,
    createdAt: new Date(),
    updatedAt: new Date()
  }
]

describe('apps/api ↔ @commute/tsundere boundary', () => {
  it('accepts real DB rows as graph inputs without a cast', () => {
    // Stops compiling when Kysely rows no longer fit.
    const tsun = loadGraph({ edges, transfers })
    expect(tsun.stopCount).toBe(3)
  })

  it('routes across a transfer and preserves the D1 noTap integer as a boolean', () => {
    const legs = loadGraph({ edges, transfers }).findRoute('KCI-A', 'MRTJ-C')

    expect(legs).not.toBeNull()
    const transfer = legs!.find(leg => leg.type === 'TRANSFER')
    expect(transfer).toBeDefined()
    expect(transfer!.type === 'TRANSFER' && transfer!.noTap).toBe(true)
  })

  it('hands legs to the fare pipeline unchanged', () => {
    const legs = loadGraph({ edges, transfers }).findRoute('KCI-A', 'MRTJ-C')!
    const summary = summarizeFares(legs, {
      paymentMethod: 'STORED_VALUE',
      departureAt: new Date('2026-08-03T12:00:00+07:00')
    })

    // noTap keeps both rides in one fare segment.
    expect(summary.transferCount).toBe(1)
    expect(summary.totalDistanceM).toBe(2250)
  })
})
