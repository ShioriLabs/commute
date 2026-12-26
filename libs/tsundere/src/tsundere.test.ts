import { describe, expect, it } from 'vitest'
import { loadGraph, Tsundere, weightsForWalking } from './index'
import { buildGraph, findRoute } from './router'

// Only what the handle adds; router.test.ts covers the algorithm.

const edge = (lineCode: string, from: string, to: string, distance = 1000) => ([
  { lineCode, fromStationId: from, toStationId: to, distance },
  { lineCode, fromStationId: to, toStationId: from, distance }
])

const edges = [
  ...edge('X', 'KCI-A', 'KCI-B'),
  ...edge('X', 'KCI-B', 'KCI-C'),
  ...edge('Y', 'MRTJ-P', 'MRTJ-Q')
]
const transfers = [{ fromStationId: 'KCI-C', toStationId: 'MRTJ-P', distance: 300 }]

describe('loadGraph', () => {
  it('returns an engine over the loaded network', () => {
    const tsun = loadGraph({ edges, transfers })
    expect(tsun).toBeInstanceOf(Tsundere)
    // A, B, C, P and Q have outgoing arcs.
    expect(tsun.stopCount).toBe(5)
  })

  it('routes across the network it was loaded with', () => {
    const tsun = loadGraph({ edges, transfers })
    const legs = tsun.findRoute('KCI-A', 'MRTJ-Q')

    expect(legs).not.toBeNull()
    expect(legs!.map(leg => leg.type)).toEqual(['RIDE', 'TRANSFER', 'RIDE'])
  })

  it('routes around excluded lines as if they were never loaded', () => {
    // A shortcut A-C, excluded.
    const withShortcut = [...edges, ...edge('Z', 'KCI-A', 'KCI-C', 100)]
    const excluded = loadGraph({ edges: withShortcut, transfers }).findRoute('KCI-A', 'MRTJ-Q', { excludeLines: new Set(['Z']) })
    expect(excluded).toEqual(loadGraph({ edges, transfers }).findRoute('KCI-A', 'MRTJ-Q'))
    expect(loadGraph({ edges: withShortcut, transfers }).findRoute('KCI-A', 'MRTJ-Q')![0]).toMatchObject({ lineCode: 'Z' })
  })

  it('returns null for an unreachable pair, like the free function', () => {
    const tsun = loadGraph({ edges: edge('X', 'KCI-A', 'KCI-B'), transfers: [] })
    expect(tsun.findRoute('KCI-A', 'KCI-ZZZ')).toBeNull()
  })

  // Must match findRoute exactly.
  it('produces identical output to calling findRoute directly', () => {
    const tsun = loadGraph({ edges, transfers })
    const graph = buildGraph(edges, transfers)

    for (const [from, to] of [['KCI-A', 'MRTJ-Q'], ['MRTJ-Q', 'KCI-A'], ['KCI-A', 'KCI-C']]) {
      expect(tsun.findRoute(from!, to!)).toEqual(findRoute(graph, from!, to!))
    }
  })
})

describe('findRoutes', () => {
  it('returns several journeys where alternatives exist', () => {
    const tsun = loadGraph({ edges, transfers })
    const journeys = tsun.findRoutes('KCI-A', 'MRTJ-Q')
    expect(journeys.length).toBeGreaterThan(0)
    expect(journeys[0]!.criteria.boardings).toBeGreaterThan(0)
  })

  it('agrees with findRoute on the primary route', () => {
    const tsun = loadGraph({ edges, transfers })
    expect(tsun.findRoutes('KCI-A', 'MRTJ-Q')[0]!.legs).toEqual(tsun.findRoute('KCI-A', 'MRTJ-Q'))
  })

  it('returns nothing for an unroutable pair, like findRoute', () => {
    const tsun = loadGraph({ edges, transfers })
    expect(tsun.findRoutes('KCI-A', 'KCI-NOPE')).toEqual([])
    expect(tsun.findRoute('KCI-A', 'KCI-NOPE')).toBeNull()
  })

  // A headway passed with the call still wins.
  it('uses headways supplied at load time', () => {
    const tsun = loadGraph({ edges, transfers, headwaysS: new Map([['X', 600]]) })
    expect(tsun.findRoutes('KCI-A', 'KCI-C')[0]!.criteria.waitS).toBe(300)
  })

  it('lets a per-call option override the loaded headways', () => {
    const tsun = loadGraph({ edges, transfers, headwaysS: new Map([['X', 600]]) })
    const journeys = tsun.findRoutes('KCI-A', 'KCI-C', { headwaysS: new Map([['X', 1200]]) })
    expect(journeys[0]!.criteria.waitS).toBe(600)
  })

  // `lineCode@stopId` beats the line's own headway, which stays the fallback elsewhere.
  it('prefers a per-stop headway over the line-level one', () => {
    const tsun = loadGraph({
      edges,
      transfers,
      headwaysS: new Map([['X', 600], ['X@KCI-A', 120]])
    })
    // Boards at KCI-A, which has its own headway: 120 / 2.
    expect(tsun.findRoutes('KCI-A', 'KCI-C')[0]!.criteria.waitS).toBe(60)
  })

  it('falls back to the line headway at a stop with no value of its own', () => {
    const tsun = loadGraph({
      edges,
      transfers,
      // A stop this journey never boards at.
      headwaysS: new Map([['X', 600], ['X@KCI-Z', 120]])
    })
    expect(tsun.findRoutes('KCI-A', 'KCI-C')[0]!.criteria.waitS).toBe(300)
  })

  it('honours a walking preference', () => {
    const tsun = loadGraph({ edges, transfers })
    // Both must find the journey; only the order may differ.
    expect(tsun.findRoutes('KCI-A', 'MRTJ-Q', { weights: weightsForWalking('SLOWEST') }).length)
      .toBeGreaterThan(0)
  })
})
