import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FareResult, FareResultRideLeg, FareResultTransferLeg } from '@commute/schemas'
import type { Point } from './map-renderer'
import { ROUTE_LINE_HALF_WIDTH_WORLD, ROUTE_PIN_RADIUS_WORLD, ROUTE_STOP_RADIUS_WORLD } from './map-renderer'
import type { Corridor } from './map-corridors'
import type { LinesManifest } from './map-line-isolate'
import { prepareLinePaths } from './map-line-path'
import { buildRouteOverlayModel } from './map-route-overlay'

// A missing station is normal; the map doesn't draw them all.

/** Centred at (x, y). */
function pt(id: string, x: number, y: number, station?: string): Point {
  return { id, station, ax: x - 10, ay: y, bx: x + 10, by: y, r: 5 }
}

/** Each test picks a colour, read through `resolveLine`. */
const lineColors = new Map<string, string>()

function rideLeg(stopIds: string[], lineColor = '#FF0000'): FareResultRideLeg {
  const line = `KCI:L${lineColors.size}`
  lineColors.set(line, lineColor)
  return {
    type: 'RIDE',
    line,
    operator: 'KCI',
    from: { id: stopIds[0], name: stopIds[0] },
    to: { id: stopIds[stopIds.length - 1], name: stopIds[stopIds.length - 1] },
    stationCount: stopIds.length,
    stops: stopIds.map(id => ({ id, name: id })),
    headsign: null,
    distanceM: 1000
  }
}

const resolveLine = (key: string | undefined) => {
  const colorCode = key ? lineColors.get(key) : undefined
  return colorCode ? { colorCode } : undefined
}

function transferLeg(fromId: string, toId: string): FareResultTransferLeg {
  return {
    type: 'TRANSFER',
    from: { id: fromId, name: fromId },
    to: { id: toId, name: toId },
    distanceM: 100
  }
}

function fareResult(legs: FareResult['legs'], fromId: string, toId: string): FareResult {
  return {
    from: { id: fromId, name: fromId },
    to: { id: toId, name: toId },
    legs,
    segments: [],
    totalFare: 5000,
    totalDistanceM: 1000,
    transferCount: 0
  }
}

const pair = (fromId: string | null, toId: string | null) => ({ fromId, toId })

afterEach(() => {
  vi.restoreAllMocks()
})

describe('buildRouteOverlayModel', () => {
  it('returns null when nothing resolves against the points', () => {
    expect(buildRouteOverlayModel(null, pair('KCI-XXX', 'KCI-YYY'), [pt('KCI-AAA', 0, 0)], resolveLine)).toBeNull()
  })

  it('builds a pins-only overlay from the pair while fare is unresolved', () => {
    const points = [pt('KCI-AAA', 100, 200), pt('KCI-BBB', 300, 400)]
    const model = buildRouteOverlayModel(null, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    expect(model).not.toBeNull()
    expect(model!.overlay.segments).toEqual([])
    expect(model!.overlay.pins).toEqual([
      { x: 100, y: 200, kind: 'origin' },
      { x: 300, y: 400, kind: 'destination' }
    ])
  })

  it('builds a single pin when only one endpoint is set', () => {
    const model = buildRouteOverlayModel(null, pair('KCI-AAA', null), [pt('KCI-AAA', 100, 200)], resolveLine)
    expect(model!.overlay.pins).toEqual([{ x: 100, y: 200, kind: 'origin' }])
    expect(model!.overlay.segments).toEqual([])
  })

  it('pads the bbox by the pin radius', () => {
    const model = buildRouteOverlayModel(null, pair('KCI-AAA', 'KCI-BBB'), [
      pt('KCI-AAA', 100, 200),
      pt('KCI-BBB', 300, 400)
    ], resolveLine)
    expect(model!.bbox).toEqual({
      minX: 100 - ROUTE_PIN_RADIUS_WORLD,
      minY: 200 - ROUTE_PIN_RADIUS_WORLD,
      maxX: 300 + ROUTE_PIN_RADIUS_WORLD,
      maxY: 400 + ROUTE_PIN_RADIUS_WORLD
    })
  })

  // A journey has only `legs`, without `from` and `to`.
  it('draws a selected journey, not only a whole fare response', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-MID', 100, 0), pt('KCI-BBB', 200, 0)]
    const journey = { legs: [rideLeg(['KCI-AAA', 'KCI-MID', 'KCI-BBB'], '#FF0000')] }
    const model = buildRouteOverlayModel(journey, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    expect(model!.overlay.segments).toHaveLength(2)
  })

  // Another journey must be drawn differently.
  it('draws different geometry for a different journey of the same pair', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-MID', 100, 0), pt('KCI-BBB', 200, 0)]
    const viaMid = { legs: [rideLeg(['KCI-AAA', 'KCI-MID', 'KCI-BBB'], '#FF0000')] }
    const direct = { legs: [rideLeg(['KCI-AAA', 'KCI-BBB'], '#FF0000')] }
    const a = buildRouteOverlayModel(viaMid, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    const b = buildRouteOverlayModel(direct, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    expect(a!.overlay.segments).toHaveLength(2)
    expect(b!.overlay.segments).toHaveLength(1)
  })

  // Pin where the rider gets off, not the station they typed.
  it('pins the journey’s real ends, not the pair it was asked for', () => {
    const points = [pt('TJ-AAA', 0, 0), pt('TJ-RAS', 100, 0), pt('LRT-RAS', 100, 40)]
    const journey = { legs: [rideLeg(['TJ-AAA', 'TJ-RAS'], '#FF0000')] }
    const model = buildRouteOverlayModel(journey, pair('TJ-AAA', 'LRT-RAS'), points, resolveLine)
    const ends = model!.overlay.pins.filter(p => p.kind !== 'stop')
    expect(ends.find(p => p.kind === 'destination')).toMatchObject({ x: 100, y: 0 })
  })

  it('turns a ride leg into solid segments through stop centroids', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-MID', 100, 0), pt('KCI-BBB', 200, 0)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-MID', 'KCI-BBB'], '#FF0000')], 'KCI-AAA', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    const segments = model!.overlay.segments
    expect(segments).toHaveLength(2)
    expect(segments[0]).toMatchObject({ ax: 0, ay: 0, bx: 100, by: 0, kind: 'ride', color: [1, 0, 0] })
    expect(segments[1]).toMatchObject({ ax: 100, ay: 0, bx: 200, by: 0, kind: 'ride' })
  })

  it('chords across stops missing from points and warns once per build', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 0)]
    const fare = fareResult(
      [rideLeg(['KCI-AAA', 'TJ-GONE1', 'TJ-GONE2', 'KCI-BBB'])],
      'KCI-AAA',
      'KCI-BBB'
    )
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    expect(model!.overlay.segments).toHaveLength(1)
    expect(model!.overlay.segments[0]).toMatchObject({ ax: 0, ay: 0, bx: 200, by: 0 })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0].join(' ')).toContain('TJ-GONE1')
    expect(warn.mock.calls[0].join(' ')).toContain('TJ-GONE2')
  })

  it('degrades to pins only when fewer than two polyline vertices resolve', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 0)]
    // The path is unknown but the ends aren't, so show the pins.
    const fare = fareResult([rideLeg(['TJ-GONE1', 'TJ-GONE2'])], 'KCI-AAA', 'KCI-BBB')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    expect(model!.overlay.segments).toEqual([])
    expect(model!.overlay.pins).toHaveLength(2)
  })

  it('renders transfers as dots', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 100, 0), pt('MRT-CCC', 200, 0), pt('MRT-DDD', 300, 0)]
    const fare = fareResult(
      [
        rideLeg(['KCI-AAA', 'KCI-BBB']),
        transferLeg('KCI-BBB', 'MRT-CCC'),
        rideLeg(['MRT-CCC', 'MRT-DDD'], '#0000FF')
      ],
      'KCI-AAA',
      'MRT-DDD'
    )
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'MRT-DDD'), points, resolveLine)
    const transfers = model!.overlay.segments.filter(s => s.kind === 'transfer')
    expect(transfers.length).toBeGreaterThan(2) // 100 units, so several dots
    for (const dot of transfers) {
      expect(dot.bx).toBe(dot.ax)
      expect(dot.by).toBe(dot.ay)
    }
    expect(transfers[0].ax).toBe(100)
    expect(transfers[transfers.length - 1].ax).toBeCloseTo(200)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    expect(rides).toHaveLength(2)
  })

  it('bridges abutting ride legs whose endpoints resolve to different centroids', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 100, 0), pt('MRT-CCC', 200, 0), pt('MRT-DDD', 300, 0)]
    const fare = fareResult(
      [rideLeg(['KCI-AAA', 'KCI-BBB']), rideLeg(['MRT-CCC', 'MRT-DDD'])],
      'KCI-AAA',
      'MRT-DDD'
    )
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'MRT-DDD'), points, resolveLine)
    const transfers = model!.overlay.segments.filter(s => s.kind === 'transfer')
    expect(transfers.length).toBeGreaterThan(0)
    expect(transfers[0].ax).toBeGreaterThanOrEqual(100)
    expect(transfers[transfers.length - 1].bx).toBeLessThanOrEqual(200)
  })

  it('walks an offset transfer diagonally, then straight into the next stop', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 100, 0), pt('MRT-CCC', 300, 60), pt('MRT-DDD', 400, 60)]
    const fare = fareResult(
      [rideLeg(['KCI-AAA', 'KCI-BBB']), transferLeg('KCI-BBB', 'MRT-CCC'), rideLeg(['MRT-CCC', 'MRT-DDD'])],
      'KCI-AAA',
      'MRT-DDD'
    )
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'MRT-DDD'), points, resolveLine)
    const dots = model!.overlay.segments.filter(s => s.kind === 'transfer')
    expect(dots.length).toBeGreaterThan(2)
    // The corner is at (160, 60): 45° before it, flat after.
    for (const dot of dots) {
      if (dot.ax < 140) expect(dot.ay).toBeCloseTo(dot.ax - 100)
      else if (dot.ax > 185) expect(dot.ay).toBeCloseTo(60)
      else expect(dot.ay).toBeGreaterThan(38)
      expect(dot.ay).toBeLessThanOrEqual(60 + 1e-6)
    }
    expect(dots.some(d => d.ay > 0 && d.ay < 60)).toBe(true)
    expect(dots.some(d => d.ax > 160 && d.ax < 300)).toBe(true)
  })

  it('keeps a near-aligned walk straight when nothing crowds it', () => {
    // Like Sudirman: the next ride leaves sideways.
    const points = [pt('KCI-AAA', -300, 0), pt('KCI-BBB', 0, 0), pt('MRT-CCC', 0, 270), pt('MRT-DDD', 300, 270)]
    const legs = [rideLeg(['KCI-AAA', 'KCI-BBB']), transferLeg('KCI-BBB', 'MRT-CCC'), rideLeg(['MRT-CCC', 'MRT-DDD'])]
    const model = buildRouteOverlayModel(fareResult(legs, 'KCI-AAA', 'MRT-DDD'), pair('KCI-AAA', 'MRT-DDD'), points, resolveLine)
    const dots = model!.overlay.segments.filter(s => s.kind === 'transfer')
    for (const dot of dots) expect(dot.ax).toBeCloseTo(0)
  })

  it('bulges a near-aligned walk to the side clear of the rides', () => {
    // Like Manggarai: the next line runs beside the walk, so go around to the left.
    const points = [pt('KCI-AAA', -300, 0), pt('KCI-BBB', 0, 0), pt('MRT-CCC', 5, 200), pt('MRT-DDD', 35, 0)]
    const legs = [rideLeg(['KCI-AAA', 'KCI-BBB']), transferLeg('KCI-BBB', 'MRT-CCC'), rideLeg(['MRT-CCC', 'MRT-DDD'])]
    const model = buildRouteOverlayModel(fareResult(legs, 'KCI-AAA', 'MRT-DDD'), pair('KCI-AAA', 'MRT-DDD'), points, resolveLine)
    const dots = model!.overlay.segments.filter(s => s.kind === 'transfer')
    expect(Math.min(...dots.map(d => d.ax))).toBeLessThan(-30)
    expect(Math.max(...dots.map(d => d.ax))).toBeLessThanOrEqual(5 + 1e-6)
  })

  it('bulges a walk the same way in both directions', () => {
    const points = [pt('KCI-AAA', -300, 0), pt('KCI-BBB', 0, 0), pt('MRT-CCC', 5, 200), pt('MRT-DDD', 35, 0)]
    const dotsOf = (legs: FareResult['legs'], from: string, to: string) =>
      buildRouteOverlayModel(fareResult(legs, from, to), pair(from, to), points, resolveLine)!
        .overlay.segments.filter(s => s.kind === 'transfer').map(d => [d.ax, d.ay])
    const forward = dotsOf([rideLeg(['KCI-AAA', 'KCI-BBB']), transferLeg('KCI-BBB', 'MRT-CCC'), rideLeg(['MRT-CCC', 'MRT-DDD'])], 'KCI-AAA', 'MRT-DDD')
    const backward = dotsOf([rideLeg(['MRT-DDD', 'MRT-CCC']), transferLeg('MRT-CCC', 'KCI-BBB'), rideLeg(['KCI-BBB', 'KCI-AAA'])], 'MRT-DDD', 'KCI-AAA')
    expect(backward.length).toBe(forward.length)
    backward.reverse().forEach(([x, y], i) => {
      expect(x).toBeCloseTo(forward[i][0])
      expect(y).toBeCloseTo(forward[i][1])
    })
  })

  describe('interchange connectors', () => {
    // The connector goes out to x = -60, and past C to y = 240.
    const points = [pt('KCI-AAA', -300, 0), pt('KCI-BBB', 0, 0), pt('MRT-CCC', 0, 200), pt('MRT-DDD', 300, 200)]
    const connector: Array<[number, number]> = [[0, 15], [-60, 75], [-60, 125], [0, 185], [0, 240]]
    const walkDots = (legs: FareResult['legs'], from: string, to: string, connectors: Array<Array<[number, number]>>) =>
      buildRouteOverlayModel(fareResult(legs, from, to), pair(from, to), points, resolveLine, null, null, connectors)!
        .overlay.segments.filter(s => s.kind === 'transfer')
    const legs = () => [rideLeg(['KCI-AAA', 'KCI-BBB']), transferLeg('KCI-BBB', 'MRT-CCC'), rideLeg(['MRT-CCC', 'MRT-DDD'])]

    it('walks along the connector drawn between the two stations', () => {
      const dots = walkDots(legs(), 'KCI-AAA', 'MRT-DDD', [connector])
      // To its far side, but never past it.
      expect(Math.min(...dots.map(d => d.ax))).toBeLessThan(-45)
      expect(Math.min(...dots.map(d => d.ax))).toBeGreaterThanOrEqual(-60 - 1e-6)
    })

    it('stops where the walk ends instead of running to the connector tip', () => {
      const dots = walkDots(legs(), 'KCI-AAA', 'MRT-DDD', [connector])
      expect(Math.max(...dots.map(d => d.ay))).toBeLessThanOrEqual(200 + 1e-6)
      expect(dots[dots.length - 1].ay).toBeCloseTo(200)
    })

    it('is the same line in both directions', () => {
      const back = [rideLeg(['MRT-DDD', 'MRT-CCC']), transferLeg('MRT-CCC', 'KCI-BBB'), rideLeg(['KCI-BBB', 'KCI-AAA'])]
      const forward = walkDots(legs(), 'KCI-AAA', 'MRT-DDD', [connector]).map(d => [d.ax, d.ay])
      const backward = walkDots(back, 'MRT-DDD', 'KCI-AAA', [connector]).map(d => [d.ax, d.ay]).reverse()
      expect(backward.length).toBe(forward.length)
      backward.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(forward[i][0])
        expect(y).toBeCloseTo(forward[i][1])
      })
    })

    it('ignores a connector that does not join both stations', () => {
      const elsewhere: Array<[number, number]> = [[0, 15], [-60, 75], [-500, 75]]
      const dots = walkDots(legs(), 'KCI-AAA', 'MRT-DDD', [elsewhere])
      for (const dot of dots) expect(dot.ax).toBeCloseTo(0)
    })
  })

  it('prefers an exact point id over a station alias', () => {
    // The shape with the exact id wins.
    const alias = pt('TJ-H00037C-b', 500, 500, 'TJ-H00037C')
    const exact = pt('TJ-H00037C', 100, 100)
    const model = buildRouteOverlayModel(null, pair('TJ-H00037C', null), [alias, exact], resolveLine)
    expect(model!.overlay.pins).toEqual([{ x: 100, y: 100, kind: 'origin' }])
  })
})

// In the colour of the line ridden.
describe('buildRouteOverlayModel stop dots', () => {
  it('marks each intermediate stop in the ridden line’s colour', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-MID', 100, 0), pt('KCI-BBB', 200, 0)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-MID', 'KCI-BBB'], '#FF0000')], 'KCI-AAA', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    const stops = model!.overlay.pins.filter(p => p.kind === 'stop')
    expect(stops).toEqual([{ x: 100, y: 0, kind: 'stop', color: [1, 0, 0], r: ROUTE_STOP_RADIUS_WORLD }])
  })

  it('leaves the journey’s own ends to their pins', () => {
    // A pin covers it.
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 0)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-BBB'])], 'KCI-AAA', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    expect(model!.overlay.pins.filter(p => p.kind === 'stop')).toEqual([])
    expect(model!.overlay.pins.map(p => p.kind)).toEqual(['origin', 'destination'])
  })

  it('draws one dot at an interchange, not one per leg', () => {
    // Only one, never two.
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-XCH', 100, 0), pt('MRT-BBB', 200, 0)]
    const fare = fareResult(
      [rideLeg(['KCI-AAA', 'KCI-XCH'], '#FF0000'), rideLeg(['KCI-XCH', 'MRT-BBB'], '#0000FF')],
      'KCI-AAA',
      'MRT-BBB'
    )
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'MRT-BBB'), points, resolveLine)
    const stops = model!.overlay.pins.filter(p => p.kind === 'stop')
    expect(stops).toHaveLength(1)
    // The arriving line's.
    expect(stops[0].color).toEqual([1, 0, 0])
  })

  it('pads the bbox by the dot radius, not the pin radius', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-MID', 100, 500), pt('KCI-BBB', 200, 0)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-MID', 'KCI-BBB'])], 'KCI-AAA', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    // A dot is smaller than a pin, so add less room.
    expect(model!.bbox.maxY).toBe(500 + ROUTE_STOP_RADIUS_WORLD)
    expect(ROUTE_STOP_RADIUS_WORLD).toBeLessThan(ROUTE_PIN_RADIUS_WORLD)
  })
})

// Optional, so everything above must work without them.
// Koridor 3 was drawn on the blue stub beside it.
// A straight pair must stay on its stroke, not on the stations' centres.
describe('route overlay chord snapping', () => {
  const stroke: Corridor = { w: 15, c: '#F9C535', pts: [[0, 0], [400, 0], [520, 90], [640, 90]] }
  // Two on the line, two with their centre 11 above.
  const points: Point[] = [
    { id: 'TJ-A', ax: 0, ay: 0, bx: 0, by: 0, r: 12 },
    { id: 'TJ-B', ax: 130, ay: -22, bx: 130, by: 0, r: 12 },
    { id: 'TJ-C', ax: 260, ay: -22, bx: 260, by: 0, r: 12 },
    { id: 'TJ-D', ax: 400, ay: 0, bx: 400, by: 0, r: 12 },
    // Past the bend, so the leg isn't straightened.
    { id: 'TJ-E', ax: 640, ay: 90, bx: 640, by: 90, r: 12 }
  ]
  const fare = {
    legs: [{
      type: 'RIDE' as const,
      line: 'TJ:3',
      operator: 'TJ',
      stops: [{ id: 'TJ-A' }, { id: 'TJ-B' }, { id: 'TJ-C' }, { id: 'TJ-D' }, { id: 'TJ-E' }]
    }]
  }
  const resolveLine = () => ({ colorCode: '#FDCB1C' })

  it('draws a straight line even where the tap targets sit off the stroke', () => {
    const model = buildRouteOverlayModel(
      fare as never, { fromId: 'TJ-A', toId: 'TJ-E' }, points, resolveLine, [stroke]
    )
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    expect(rides.length).toBeGreaterThan(0)
    /** At y=0, not at -11. The bend goes to 90. */
    const beforeBend = rides.filter(s => s.ax < 400 && s.bx <= 400)
    expect(beforeBend.length).toBeGreaterThan(0)
    for (const segment of beforeBend) {
      expect(Math.abs(segment.ay)).toBeLessThan(3)
      expect(Math.abs(segment.by)).toBeLessThan(3)
    }
  })

  it('puts the stop dots on the line as well', () => {
    // The dots follow the line.
    const model = buildRouteOverlayModel(
      fare as never, { fromId: 'TJ-A', toId: 'TJ-E' }, points, resolveLine, [stroke]
    )
    const beforeBend = model!.overlay.pins.filter(p => p.kind === 'stop' && p.x < 400)
    expect(beforeBend.length).toBeGreaterThan(0)
    for (const pin of beforeBend) {
      expect(Math.abs(pin.y)).toBeLessThan(3)
    }
  })
})

describe('route overlay colour gate', () => {
  const YELLOW = '#F9C535'
  const BLUE = '#2455A3'
  // The wrong colour is slightly closer.
  const yellowStroke: Corridor = { w: 15, c: YELLOW, pts: [[0, 0], [200, 0]] }
  const blueStub: Corridor = { w: 15, c: BLUE, pts: [[0, 8], [200, 8]] }

  const points: Point[] = [
    { id: 'TJ-A', ax: 0, ay: 6, bx: 0, by: 6, r: 12 },
    { id: 'TJ-B', ax: 200, ay: 6, bx: 200, by: 6, r: 12 }
  ]
  const fare = {
    legs: [{
      type: 'RIDE' as const,
      line: 'TJ:3',
      operator: 'TJ',
      stops: [{ id: 'TJ-A' }, { id: 'TJ-B' }]
    }]
  }
  /** 25 from its stroke, 217 from the blue. */
  const resolveLine = () => ({ colorCode: '#FDCB1C' })

  it('rides its own stroke, not the nearer one of another colour', () => {
    const model = buildRouteOverlayModel(
      fare as never, { fromId: 'TJ-A', toId: 'TJ-B' }, points, resolveLine, [blueStub, yellowStroke]
    )
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    expect(rides.length).toBeGreaterThan(0)
    // Yellow is at y=0, blue at y=8.
    for (const segment of rides) expect(Math.abs(segment.ay)).toBeLessThan(4)
  })

  it('still draws when no stroke matches the line colour', () => {
    // An unknown colour falls back to any.
    const model = buildRouteOverlayModel(
      fare as never, { fromId: 'TJ-A', toId: 'TJ-B' }, points, resolveLine, [blueStub]
    )
    expect(model!.overlay.segments.filter(s => s.kind === 'ride').length).toBeGreaterThan(0)
  })
})

describe('buildRouteOverlayModel with corridors', () => {
  // An L, with a corner between the stations.
  const lCorridor: Corridor[] = [{ w: 25, c: '#00BDEE', pts: [[0, 0], [200, 0], [200, 200]] }]
  const endPoints = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 200)]

  it('draws the same chords as before when no corridors are supplied', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-MID', 100, 0), pt('KCI-BBB', 200, 0)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-MID', 'KCI-BBB'])], 'KCI-AAA', 'KCI-BBB')
    const withUndefined = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine)
    const withEmpty = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine, [])
    expect(withEmpty!.overlay.segments).toEqual(withUndefined!.overlay.segments)
    expect(withEmpty!.overlay.segments).toHaveLength(2)
  })

  it('follows the corridor around a corner instead of chording across it', () => {
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-BBB'], '#FF0000')], 'KCI-AAA', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), endPoints, resolveLine, lCorridor)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // Two parts, with the corner.
    expect(rides).toHaveLength(2)
    expect(rides[0]).toMatchObject({ ax: 0, ay: 0, bx: 200, by: 0 })
    expect(rides[1]).toMatchObject({ ax: 200, ay: 0, bx: 200, by: 200 })
    // The leg's own colour and width.
    for (const segment of rides) {
      expect(segment.color).toEqual([1, 0, 0])
      expect(segment.r).toBe(ROUTE_LINE_HALF_WIDTH_WORLD)
    }
  })

  it('grows the bbox to cover a corridor that bulges past the chord', () => {
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-BBB'])], 'KCI-AAA', 'KCI-BBB')
    const chorded = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), endPoints, resolveLine)
    const followed = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), endPoints, resolveLine, lCorridor)
    // The corner is outside the straight line.
    expect(followed!.bbox.maxX).toBeGreaterThanOrEqual(chorded!.bbox.maxX)
    expect(followed!.bbox.minY).toBeLessThanOrEqual(chorded!.bbox.minY)
  })

  it('draws transfers the same with or without corridors', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 100, 0), pt('MRT-CCC', 200, 0), pt('MRT-DDD', 300, 0)]
    const fare = fareResult(
      [rideLeg(['KCI-AAA', 'KCI-BBB']), transferLeg('KCI-BBB', 'MRT-CCC'), rideLeg(['MRT-CCC', 'MRT-DDD'])],
      'KCI-AAA',
      'MRT-DDD'
    )
    const corridors: Corridor[] = [{ w: 25, c: '#00BDEE', pts: [[0, 0], [300, 0]] }]
    const without = buildRouteOverlayModel(fare, pair('KCI-AAA', 'MRT-DDD'), points, resolveLine)
    const with_ = buildRouteOverlayModel(fare, pair('KCI-AAA', 'MRT-DDD'), points, resolveLine, corridors)
    expect(with_!.overlay.segments.filter(s => s.kind === 'transfer'))
      .toEqual(without!.overlay.segments.filter(s => s.kind === 'transfer'))
  })

  // Manggarai's shape spans three lines, so put the marker on the ridden one.
  it('snaps markers onto the ridden corridor, not the interchange centroid', () => {
    // 40 from its line, as at Manggarai.
    const bar = pt('KCI-XCH', 100, 40)
    const points = [pt('KCI-AAA', 0, 0), bar, pt('KCI-BBB', 200, 0)]
    const corridors: Corridor[] = [{ w: 25, c: '#00BDEE', pts: [[0, 0], [200, 0]] }]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-XCH', 'KCI-BBB'], '#FF0000')], 'KCI-AAA', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine, corridors)
    const stops = model!.overlay.pins.filter(p => p.kind === 'stop')
    expect(stops).toHaveLength(1)
    // At y = 0, not 40.
    expect(stops[0].y).toBe(0)
    expect(stops[0].x).toBeCloseTo(100, 0)
  })

  it('snaps the end pins too, so an arrow lands on its own line', () => {
    // Now the origin is off the line.
    const points = [pt('KCI-XCH', 0, 40), pt('KCI-BBB', 200, 0)]
    const corridors: Corridor[] = [{ w: 25, c: '#00BDEE', pts: [[0, 0], [200, 0]] }]
    const fare = fareResult([rideLeg(['KCI-XCH', 'KCI-BBB'])], 'KCI-XCH', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-XCH', 'KCI-BBB'), points, resolveLine, corridors)
    const origin = model!.overlay.pins.find(p => p.kind === 'origin')!
    expect(origin.y).toBe(0)
    // With the line's colour.
    expect(origin.color).toEqual([1, 0, 0])
  })

  // Two strokes 22 apart with the stops between. Draw one straight line (Koridor 3, Kalideres to Roxy).
  it('renders a straight interlined run as one line through the stops', () => {
    const corridors: Corridor[] = [
      { w: 25, c: '#00BDEE', pts: [[0, 0], [600, 0]] },
      { w: 25, c: '#00BDEE', pts: [[0, 22], [1000, 22]] }
    ]
    // The first stroke ends partway.
    const points = [pt('KCI-AAA', 100, 12), pt('KCI-BBB', 400, 12), pt('KCI-CCC', 700, 12), pt('KCI-DDD', 900, 12)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-BBB', 'KCI-CCC', 'KCI-DDD'])], 'KCI-AAA', 'KCI-DDD')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-DDD'), points, resolveLine, corridors)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // Flat, on the one stroke that serves all four, dots too.
    for (const s of rides) {
      expect(s.ay).toBe(22)
      expect(s.by).toBe(22)
    }
    for (const p of model!.overlay.pins) expect(p.y).toBeCloseTo(22, 9)
  })

  // An almost straight leg must be a single segment.
  it('draws a nearly-collinear leg as a single straight shot through its dots', () => {
    const corridors: Corridor[] = [
      { w: 25, c: '#00BDEE', pts: [[0, 12], [1400, 12]] }, // the leg's own stroke, ends partway
      { w: 25, c: '#00BDEE', pts: [[380, -10], [1900, -10]] } // the neighbour, carries on
    ]
    // Three on the first, the rest 11 below.
    const points = [
      pt('KCI-AAA', 0, 12), pt('KCI-BBB', 120, 12), pt('KCI-CCC', 250, 12),
      pt('KCI-DDD', 380, 1), pt('KCI-EEE', 900, 1), pt('KCI-FFF', 1600, 1), pt('KCI-GGG', 1835, 1)
    ]
    const fare = fareResult(
      [rideLeg(['KCI-AAA', 'KCI-BBB', 'KCI-CCC', 'KCI-DDD', 'KCI-EEE', 'KCI-FFF', 'KCI-GGG'])],
      'KCI-AAA',
      'KCI-GGG'
    )
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-GGG'), points, resolveLine, corridors)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // At y=12, extended to the last stop. Never through the centres.
    expect(rides).toHaveLength(1)
    expect(rides[0]).toMatchObject({ ax: 0, ay: 12, bx: 1835, by: 12 })
    // Every pin is on it.
    for (const p of model!.overlay.pins) expect(p.y).toBeCloseTo(12, 9)
  })

  // A leg may change strokes, but must stay in one piece.
  it('bridges the seam where a leg hands off between corridors', () => {
    const corridors: Corridor[] = [
      { w: 25, c: '#00BDEE', pts: [[0, 0], [400, 0]] },
      { w: 25, c: '#00BDEE', pts: [[400, 50], [800, 50]] }
    ]
    // 32 from both, so neither side becomes straight.
    const points = [pt('KCI-AAA', 100, 0), pt('KCI-BAR', 400, 32), pt('KCI-BBB', 700, 64)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-BAR', 'KCI-BBB'])], 'KCI-AAA', 'KCI-BBB')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine, corridors)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // In order, each starting where the last ended.
    for (let i = 1; i < rides.length; i++) {
      expect({ x: rides[i].ax, y: rides[i].ay }).toEqual({ x: rides[i - 1].bx, y: rides[i - 1].by })
    }
    // With the jump of 50 drawn.
    expect(rides.some(s => s.ax === s.bx && s.ay !== s.by)).toBe(true)
  })

  it('chords the pairs that do not match and follows the ones that do', () => {
    // Only the first pair has a corridor.
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 200), pt('KCI-CCC', 5000, 5000)]
    const fare = fareResult([rideLeg(['KCI-AAA', 'KCI-BBB', 'KCI-CCC'])], 'KCI-AAA', 'KCI-CCC')
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-CCC'), points, resolveLine, lCorridor)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // 2 around the corner, 1 straight.
    expect(rides).toHaveLength(3)
    expect(rides[2]).toMatchObject({ ax: 200, ay: 200, bx: 5000, by: 5000 })
  })
})

// The MRT and Koridor 1 are both red, so go by width: rail is 25, BRT 15.
describe('mode gate', () => {
  const points = [pt('MRTJ-STB', 3595, 4052), pt('MRTJ-DKA', 3632, 3596), pt('MRTJ-BHI', 3635, 3494)]
  const fare = {
    legs: [{
      type: 'RIDE' as const,
      line: 'MRTJ:M',
      operator: 'MRTJ',
      stops: [{ id: 'MRTJ-STB' }, { id: 'MRTJ-DKA' }, { id: 'MRTJ-BHI' }]
    }]
  }
  const resolveLine = () => ({ colorCode: '#ca2a51' })
  // Bends east below Setiabudi, where the MRT doesn't.
  const brtStroke: Corridor = { w: 15, c: '#DC0D11', pts: [[3696, 1620], [3660, 3500], [3640, 4100], [3700, 4600], [3264, 5039]] }

  it('chords rather than riding a BRT stroke when no rail stroke is drawn', () => {
    const model = buildRouteOverlayModel(
      fare as never, { fromId: 'MRTJ-STB', toId: 'MRTJ-BHI' }, points, resolveLine, [brtStroke]
    )
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // Nothing south of Setiabudi or east of the stations.
    for (const s of rides) {
      expect(Math.max(s.ay, s.by)).toBeLessThanOrEqual(4053)
      expect(Math.max(s.ax, s.bx)).toBeLessThanOrEqual(3640)
    }
  })

  it('still rides the rail stroke when one is drawn', () => {
    const railStroke: Corridor = { w: 25, c: '#CF0E33', pts: [[3306, 4348], [3595, 4052], [3632, 3596], [3636, 3492]] }
    const model = buildRouteOverlayModel(
      fare as never, { fromId: 'MRTJ-STB', toId: 'MRTJ-BHI' }, points, resolveLine, [brtStroke, railStroke]
    )
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    expect(rides.length).toBeGreaterThan(0)
    for (const s of rides) {
      expect(Math.max(s.ax, s.bx)).toBeLessThanOrEqual(3640)
    }
  })
})

// A traced line beats a corridor, which covers what is missing.
describe('buildRouteOverlayModel with traced lines', () => {
  /** The same L, traced. */
  const traced = (key: string, pts: Array<[number, number]>, markers: string[]): LinesManifest => ({
    version: 'test',
    pointsVersion: 'test',
    lines: [{
      key,
      operator: key.split(':')[0],
      code: key.split(':')[1],
      name: key,
      color: '#FF0000',
      r: 5,
      segments: [{
        kind: 'TRUNK',
        edges: pts.slice(1).map((p, i) => [pts[i][0], pts[i][1], p[0], p[1]]),
        markers
      }],
      bbox: [0, 0, 0, 0],
      matchedPairs: 0,
      totalPairs: 0
    }]
  })

  /** A line the manifest has. */
  function tracedFare(stopIds: string[]) {
    const leg = rideLeg(stopIds, '#FF0000')
    return { fare: fareResult([leg], stopIds[0], stopIds[stopIds.length - 1]), key: leg.line }
  }

  it('follows the traced stroke around a corner', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 200)]
    const { fare, key } = tracedFare(['KCI-AAA', 'KCI-BBB'])
    const paths = prepareLinePaths(traced(key, [[0, 0], [200, 0], [200, 200]], ['KCI-AAA', 'KCI-BBB']), points)
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine, null, paths)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    expect(rides).toHaveLength(2)
    expect(rides[0]).toMatchObject({ ax: 0, ay: 0, bx: 200, by: 0 })
    expect(rides[1]).toMatchObject({ ax: 200, ay: 0, bx: 200, by: 200 })
  })

  // The only corridor goes elsewhere, so the traced line must win.
  it('rides its own traced stroke rather than the corridor underneath', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 0)]
    const { fare, key } = tracedFare(['KCI-AAA', 'KCI-BBB'])
    // The corridor goes north, the traced line straight.
    const corridors: Corridor[] = [{ w: 25, c: '#FF0000', pts: [[0, 0], [100, -100], [200, 0]] }]
    const paths = prepareLinePaths(traced(key, [[0, 0], [200, 0]], ['KCI-AAA', 'KCI-BBB']), points)
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine, corridors, paths)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // Nothing north of the line.
    for (const s of rides) expect(Math.min(s.ay, s.by)).toBeGreaterThanOrEqual(0)
  })

  it('falls back to the corridor for a line the manifest does not carry', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 200, 200)]
    const { fare } = tracedFare(['KCI-AAA', 'KCI-BBB'])
    const corridors: Corridor[] = [{ w: 25, c: '#FF0000', pts: [[0, 0], [200, 0], [200, 200]] }]
    // Only another line.
    const paths = prepareLinePaths(traced('TJ:99', [[0, 0], [1, 1]], []), points)
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine, corridors, paths)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    // Turns the corner, so it used the corridor.
    expect(rides).toHaveLength(2)
    expect(rides[1]).toMatchObject({ ax: 200, ay: 0, bx: 200, by: 200 })
  })

  // The gap comes from the corridor, in one piece.
  it('mixes traced and matched pairs within one leg, without a gap', () => {
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-BBB', 100, 0), pt('KCI-CCC', 500, 0), pt('KCI-DDD', 600, 0)]
    const { fare, key } = tracedFare(['KCI-AAA', 'KCI-BBB', 'KCI-CCC', 'KCI-DDD'])
    const manifest = traced(key, [[0, 0], [100, 0]], ['KCI-AAA', 'KCI-BBB'])
    // A second part, past the gap.
    manifest.lines[0].segments.push({
      kind: 'TRUNK',
      edges: [[500, 0, 600, 0]],
      markers: ['KCI-CCC', 'KCI-DDD']
    })
    const corridors: Corridor[] = [{ w: 25, c: '#FF0000', pts: [[0, 0], [600, 0]] }]
    const paths = prepareLinePaths(manifest, points)
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-DDD'), points, resolveLine, corridors, paths)
    const rides = model!.overlay.segments.filter(s => s.kind === 'ride')
    /** Every stop is reached, without a break. */
    const xs = rides.flatMap(s => [s.ax, s.bx])
    expect(Math.min(...xs)).toBe(0)
    expect(Math.max(...xs)).toBe(600)
    for (let i = 1; i < rides.length; i++) {
      expect(rides[i].ax).toBeCloseTo(rides[i - 1].bx, 5)
    }
  })

  it('puts the stop dots on the traced stroke, not the tap target', () => {
    // 40 from the line, as at Manggarai.
    const points = [pt('KCI-AAA', 0, 0), pt('KCI-XCH', 100, 40), pt('KCI-BBB', 200, 0)]
    const { fare, key } = tracedFare(['KCI-AAA', 'KCI-XCH', 'KCI-BBB'])
    const paths = prepareLinePaths(
      traced(key, [[0, 0], [200, 0]], ['KCI-AAA', 'KCI-XCH', 'KCI-BBB']),
      points
    )
    const model = buildRouteOverlayModel(fare, pair('KCI-AAA', 'KCI-BBB'), points, resolveLine, null, paths)
    const stops = model!.overlay.pins.filter(p => p.kind === 'stop')
    expect(stops).toHaveLength(1)
    expect(stops[0].y).toBe(0)
    expect(stops[0].x).toBeCloseTo(100, 0)
  })
})
