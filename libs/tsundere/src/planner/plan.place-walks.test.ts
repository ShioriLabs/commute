import { describe, expect, it } from 'vitest'
import { loadGraph } from '../tsundere'
import { buildGraph, type RouteLeg } from '../router'
import { plan } from './plan'

const oneWay = (lineCode: string, from: string, to: string, distance = 5000) =>
  ({ lineCode, fromStationId: from, toStationId: to, distance })
const edge = (lineCode: string, a: string, b: string, distance?: number) =>
  [oneWay(lineCode, a, b, distance), oneWay(lineCode, b, a, distance)]

/** Two lines that never meet, M through A and K through B. The place sits between A and B. */
const edges = [
  ...edge('M', 'MRTJ-SOUTH', 'MRTJ-A'),
  ...edge('M', 'MRTJ-A', 'MRTJ-NORTH'),
  ...edge('K', 'KCI-WEST', 'KCI-B'),
  ...edge('K', 'KCI-B', 'KCI-EAST')
]
const graph = buildGraph(edges, [])
const walks = [{ stationId: 'MRTJ-A', distanceM: 400 }, { stationId: 'KCI-B', distanceM: 700 }]

const shape = (legs: readonly RouteLeg[]) => legs.map(l => `${l.type} ${l.fromStationId}>${l.toStationId}`)

describe('plan with a place at one end', () => {
  it('opens with the walk from the place', () => {
    const [best] = plan(graph, 'POI-X', 'MRTJ-NORTH', { accessWalks: walks })
    expect(shape(best!.legs)).toEqual(['TRANSFER POI-X>MRTJ-A', 'RIDE MRTJ-A>MRTJ-NORTH'])
    expect(best!.legs[0]!.distanceM).toBe(400)
    expect(best!.criteria.walkDistanceM).toBe(400)
  })

  it('closes with the walk to the place', () => {
    const [best] = plan(graph, 'MRTJ-SOUTH', 'POI-X', { egressWalks: walks })
    expect(shape(best!.legs)).toEqual(['RIDE MRTJ-SOUTH>MRTJ-A', 'TRANSFER MRTJ-A>POI-X'])
    expect(best!.criteria.walkDistanceM).toBe(400)
  })

  it('picks the station that suits the other end', () => {
    expect(plan(graph, 'KCI-WEST', 'POI-X', { egressWalks: walks })[0]!.legs.at(-1)!.fromStationId).toBe('KCI-B')
    expect(plan(graph, 'POI-X', 'KCI-EAST', { accessWalks: walks })[0]!.legs[0]!.toStationId).toBe('KCI-B')
  })

  // As at Gambir: buses arrive at one halte and leave from the other.
  it('uses each side of a one-way pair', () => {
    const loop = buildGraph([oneWay('2', 'TJ-J', 'TJ-IN'), oneWay('2', 'TJ-IN', 'TJ-FAR'), oneWay('2', 'TJ-FAR', 'TJ-OUT'), oneWay('2', 'TJ-OUT', 'TJ-J')], [])
    const pair = [{ stationId: 'TJ-IN', distanceM: 250 }, { stationId: 'TJ-OUT', distanceM: 250 }]
    expect(shape(plan(loop, 'TJ-J', 'POI-X', { egressWalks: pair })[0]!.legs)).toEqual(['RIDE TJ-J>TJ-IN', 'TRANSFER TJ-IN>POI-X'])
    expect(shape(plan(loop, 'POI-X', 'TJ-J', { accessWalks: pair })[0]!.legs)).toEqual(['TRANSFER POI-X>TJ-OUT', 'RIDE TJ-OUT>TJ-J'])
  })

  it('walks from a station to a place beside it', () => {
    const [best] = plan(graph, 'MRTJ-A', 'POI-X', { egressWalks: walks })
    expect(shape(best!.legs)).toEqual(['TRANSFER MRTJ-A>POI-X'])
  })

  // The two lines meet only at the place, so passing through it would open a way across.
  it('never passes through a place', () => {
    const visits = (id: string, legs: readonly RouteLeg[]) => legs.filter(l => l.fromStationId === id || l.toStationId === id)
    const journeys = [
      ...plan(graph, 'POI-X', 'KCI-EAST', { accessWalks: walks }),
      ...plan(graph, 'MRTJ-SOUTH', 'POI-X', { egressWalks: walks })
    ]
    expect(journeys).toHaveLength(2)
    for (const { legs } of journeys) expect(visits('POI-X', legs)).toHaveLength(1)

    // Y is one more place on the M line only. The way to it from the K line is through X.
    expect(plan(graph, 'POI-X', 'POI-Y', {
      accessWalks: [walks[1]!],
      egressWalks: [walks[0]!]
    })).toEqual([])
  })

  it('finds nothing when the stations are not in the graph', () => {
    const lost = [{ stationId: 'KCI-NOPE', distanceM: 100 }]
    expect(plan(graph, 'POI-X', 'KCI-EAST', { accessWalks: lost })).toEqual([])
    expect(plan(graph, 'KCI-EAST', 'POI-X', { egressWalks: lost })).toEqual([])
    expect(plan(graph, 'POI-X', 'KCI-EAST', { accessWalks: [] })).toEqual([])
  })

  it('rejects a place with the id of a station', () => {
    expect(() => plan(graph, 'KCI-B', 'KCI-EAST', { accessWalks: walks })).toThrow('KCI-B')
    expect(() => plan(graph, 'KCI-EAST', 'MRTJ-A', { egressWalks: walks })).toThrow('MRTJ-A')
  })
})

describe('plan between two places', () => {
  // Riding out a stop and straight back is no answer either.
  it('never answers with only a walk', () => {
    const shared = [{ stationId: 'MRTJ-A', distanceM: 100 }]
    expect(plan(graph, 'POI-X', 'POI-Y', { accessWalks: shared, egressWalks: shared })).toEqual([])
  })

  // A finished walk would cap the search at one boarding.
  it('still finds a ride with a change when the two share a station', () => {
    const changing = buildGraph([...edge('P', 'KCI-S', 'KCI-HUB'), ...edge('Q', 'KCI-HUB', 'KCI-T')], [])
    const journeys = plan(changing, 'POI-X', 'POI-Y', {
      accessWalks: [{ stationId: 'KCI-S', distanceM: 100 }],
      egressWalks: [{ stationId: 'KCI-S', distanceM: 2000 }, { stationId: 'KCI-T', distanceM: 100 }]
    })
    expect(journeys[0]!.criteria.boardings).toBe(2)
    expect(shape(journeys[0]!.legs)).toEqual([
      'TRANSFER POI-X>KCI-S', 'RIDE KCI-S>KCI-HUB', 'RIDE KCI-HUB>KCI-T', 'TRANSFER KCI-T>POI-Y'
    ])
  })
})

describe('a place trip on a loaded network', () => {
  it('leaves the network as it was', () => {
    const tsun = loadGraph({ edges, transfers: [] })
    const before = tsun.findRoutes('MRTJ-SOUTH', 'MRTJ-NORTH')
    const stops = tsun.stopCount

    tsun.findRoutes('POI-X', 'KCI-EAST', { accessWalks: walks })
    tsun.findRoutes('MRTJ-SOUTH', 'POI-X', { egressWalks: walks })

    expect(tsun.stopCount).toBe(stops)
    expect(tsun.findRoutes('MRTJ-SOUTH', 'MRTJ-NORTH')).toEqual(before)
    // Neither end was left behind.
    expect(tsun.findRoutes('MRTJ-SOUTH', 'POI-X')).toEqual([])
    expect(tsun.findRoutes('POI-X', 'KCI-EAST')).toEqual([])
  })

  it('boards only after the walk from the place', () => {
    const HOUR = 3600
    const train = (id: string, departureS: number) => ({ id, dayMask: 1, departuresS: [departureS, departureS + 300] })
    const tsun = loadGraph({
      edges,
      transfers: [],
      trips: [{ lineCode: 'M', stationIds: ['MRTJ-A', 'MRTJ-NORTH'], trips: [train('early', 7 * HOUR + 60), train('late', 7 * HOUR + 1800)] }]
    })
    const [best] = tsun.findRoutes('POI-X', 'MRTJ-NORTH', { accessWalks: walks })
    const [walk, ride] = tsun.timeJourney(best!.legs, { departureS: 7 * HOUR, dayMask: 1 })
    expect(walk).toBeNull()
    expect(ride).toMatchObject({ departureS: 7 * HOUR + 1800 })
  })
})
