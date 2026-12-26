import { describe, expect, it } from 'vitest'
import skeleton from '../app/data/map-skeleton.json'
import manifest from '../public/maps/fdtj/manifest.json'
import {
  FDTJ_ANCHOR_X,
  FDTJ_ANCHOR_Y,
  FDTJ_MAP_H,
  FDTJ_MAP_W,
  previewCamera
} from './map-morph-camera'
import points from '../app/data/points.json'
import {
  FDTJ_SPAWNS,
  orderSkeleton,
  orderStations,
  parsePath,
  sameColour,
  type SkeletonStroke
} from './map-skeleton-order'

const SPAN = 280

function stroke(c: string, d: string, w = 15): SkeletonStroke {
  const points = parsePath(d)
  const xs = points.map(p => p[0])
  const ys = points.map(p => p[1])
  return { c, w, cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2, d }
}

function distance(point: number[], x: number, y: number): number {
  return Math.hypot(point[0] - x, point[1] - y)
}

describe('orderSkeleton', () => {
  it('orients every stroke so it draws away from the anchor', () => {
    // The second one runs the wrong way, so it is reversed.
    const result = orderSkeleton([
      stroke('#AAA', 'M10 0L200 0L400 0'),
      stroke('#BBB', 'M400 0L200 0L10 0')
    ], 0, 0, SPAN)

    for (const item of result) {
      const points = parsePath(item.d)
      expect(distance(points[0], 0, 0)).toBeLessThanOrEqual(distance(points[points.length - 1], 0, 0))
    }
  })

  it('splits a stroke that passes through the anchor so both halves grow outward', () => {
    // The middle point is closest, so it is split.
    const result = orderSkeleton([stroke('#AAA', 'M-300 0L0 0L300 0')], 0, 0, SPAN)

    expect(result).toHaveLength(2)
    for (const item of result) {
      const points = parsePath(item.d)
      expect(points[0]).toEqual([0, 0])
      expect(distance(points[points.length - 1], 0, 0)).toBe(300)
    }
  })

  it('leaves a stroke whole when the anchor is nearest one of its ends', () => {
    const result = orderSkeleton([stroke('#AAA', 'M10 0L200 0L400 0')], 0, 0, SPAN)
    expect(result).toHaveLength(1)
    expect(result[0].d).toBe('M10 0L200 0L400 0')
  })

  it('delays groups by distance, spanning the full range', () => {
    const result = orderSkeleton([
      stroke('#FAR', 'M9000 9000L9400 9000'),
      stroke('#NEAR', 'M10 10L400 10'),
      stroke('#MID', 'M3000 3000L3400 3000')
    ], 0, 0, SPAN)

    const delayOf = (c: string) => result.find(item => item.c === c)!.delayMs
    expect(delayOf('#NEAR')).toBe(0)
    expect(delayOf('#FAR')).toBe(SPAN)
    expect(delayOf('#MID')).toBeGreaterThan(0)
    expect(delayOf('#MID')).toBeLessThan(SPAN)
  })

  it('gives every piece of one corridor the same delay', () => {
    const result = orderSkeleton([
      stroke('#AAA', 'M10 10L400 10'),
      stroke('#AAA', 'M4000 4000L4400 4000'),
      stroke('#BBB', 'M2000 2000L2400 2000')
    ], 0, 0, SPAN)

    const aaa = result.filter(item => item.c === '#AAA').map(item => item.delayMs)
    expect(new Set(aaa).size).toBe(1)
  })

  it('separates strokes that share a colour but not a width', () => {
    const result = orderSkeleton([
      stroke('#AAA', 'M10 10L400 10', 15),
      stroke('#AAA', 'M4000 4000L4400 4000', 25)
    ], 0, 0, SPAN)

    expect(new Set(result.map(item => item.delayMs)).size).toBe(2)
  })

  it('does not divide by zero on a single group or empty input', () => {
    expect(orderSkeleton([], 0, 0, SPAN)).toEqual([])
    const single = orderSkeleton([stroke('#AAA', 'M10 10L400 10')], 0, 0, SPAN)
    expect(single).toHaveLength(1)
    expect(single[0].delayMs).toBe(0)
  })

  it('drops degenerate strokes rather than emitting an unanimatable path', () => {
    expect(orderSkeleton([stroke('#AAA', 'M10 10')], 0, 0, SPAN)).toEqual([])
  })
})

describe('map-skeleton.json stays in sync with the map', () => {
  it('describes the same coordinate space as the manifest', () => {
    expect(skeleton.viewBox).toEqual(manifest.viewBox)
    expect(skeleton.viewBox[2]).toBe(FDTJ_MAP_W)
    expect(skeleton.viewBox[3]).toBe(FDTJ_MAP_H)
    expect(skeleton.version).toBe(manifest.version)
  })

  it('keeps the tap targets on the edition they were authored against', () => {
    // Both must be the same edition.
    expect(points.version).toBe(manifest.version)
  })

  it('contains enough lines to be worth animating', () => {
    // Fail when an edition matches too little.
    expect(skeleton.strokes.length).toBeGreaterThanOrEqual(12)
  })

  it('is rail only', () => {
    // Never BRT.
    for (const item of skeleton.strokes) expect(item.w).toBe(25)
  })

  it('emits only absolute integer polylines inside the viewBox', () => {
    for (const item of skeleton.strokes) {
      expect(item.d).toMatch(/^M-?\d+ -?\d+(L-?\d+ -?\d+)+$/)
      expect(item.c).toMatch(/^#[0-9A-F]{6}$/)
      for (const [x, y] of parsePath(item.d)) {
        expect(x).toBeGreaterThanOrEqual(-50)
        expect(x).toBeLessThanOrEqual(FDTJ_MAP_W + 50)
        expect(y).toBeGreaterThanOrEqual(-50)
        expect(y).toBeLessThanOrEqual(FDTJ_MAP_H + 50)
      }
    }
  })

  it('orders the real map without leaving a stroke pointing inward', () => {
    const result = orderSkeleton(skeleton.strokes, FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y, SPAN)
    expect(result.length).toBeGreaterThanOrEqual(skeleton.strokes.length)

    for (const item of result) {
      const points = parsePath(item.d)
      const head = distance(points[0], FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y)
      const tail = distance(points[points.length - 1], FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y)
      expect(head).toBeLessThanOrEqual(tail)
      expect(item.delayMs).toBeGreaterThanOrEqual(0)
      expect(item.delayMs).toBeLessThanOrEqual(SPAN)
    }
  })
})

describe('per-line spawn points', () => {
  const spawnOf = (id: string) => {
    const p = points.points.find(x => x.id === id)!
    return { x: (p.ax + p.bx) / 2, y: (p.ay + p.by) / 2 }
  }
  const ordered = orderSkeleton(skeleton.strokes, FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y, SPAN)
  /** With the same tolerance as the app. Read the colours again when an edition moves them further. */
  const startsNear = (colour: string, at: { x: number, y: number }) =>
    ordered
      .filter(item => sameColour(item.c, colour))
      .map(item => parsePath(item.d)[0])
      .filter(head => distance(head, at.x, at.y) < 150)

  it('keeps the hardcoded coordinates in sync with points.json', () => {
    for (const [id, colour] of [
      ['MRTJ-BHI', '#CC1C4E'],
      ['LRTJBDB-DKA', '#20693B'],
      ['LRTJBDB-DKA', '#294CA5'],
      ['KCI-JNG', '#50C3F1']
    ] as const) {
      const spawn = FDTJ_SPAWNS.find(s => sameColour(s.c, colour))!
      const station = spawnOf(id)
      expect(spawn.x).toBeCloseTo(station.x, 9)
      expect(spawn.y).toBeCloseTo(station.y, 9)
    }
  })

  it('starts MRT Jakarta at Bundaran HI', () => {
    expect(startsNear('#CC1C4E', spawnOf('MRTJ-BHI'))).toHaveLength(1)
  })

  it('draws MRT Jakarta as one line, not one per source stroke', () => {
    /** The PDF has three strokes; they must become one. */
    const mrt = ordered.filter(item => sameColour(item.c, '#CC1C4E'))
    const istora = spawnOf('MRTJ-IST')
    const fatmawati = spawnOf('MRTJ-FTM')
    expect(startsNear('#CC1C4E', istora)).toHaveLength(0)
    expect(startsNear('#CC1C4E', fatmawati)).toHaveLength(0)

    /** From Bundaran HI to Lebak Bulus. */
    const line = mrt.find(item => distance(parsePath(item.d)[0], spawnOf('MRTJ-BHI').x, spawnOf('MRTJ-BHI').y) < 150)!
    const path = parsePath(line.d)
    const passesNear = (at: { x: number, y: number }) =>
      path.some(p => distance(p, at.x, at.y) < 150)
    expect(passesNear(istora)).toBe(true)
    expect(passesNear(fatmawati)).toBe(true)
    expect(distance(path[path.length - 1], spawnOf('MRTJ-LBB').x, spawnOf('MRTJ-LBB').y)).toBeLessThan(150)
  })

  it('starts both LRT Jabodebek branches at Dukuh Atas', () => {
    const dukuhAtas = spawnOf('LRTJBDB-DKA')
    expect(startsNear('#20693B', dukuhAtas)).toHaveLength(1)
    expect(startsNear('#294CA5', dukuhAtas)).toHaveLength(1)
  })

  it('starts the Cikarang loop Pasar Senen arc at Jatinegara, heading for Kampung Bandan', () => {
    const jatinegara = spawnOf('KCI-JNG')
    const heads = startsNear('#50C3F1', jatinegara)
    expect(heads).toHaveLength(1)

    /** Jatinegara, Pasar Senen, Kampung Bandan. */
    const arc = ordered.find(item => sameColour(item.c, '#50C3F1') && distance(parsePath(item.d)[0], jatinegara.x, jatinegara.y) < 150)!
    const nearestIndex = (at: { x: number, y: number }) => {
      const path = parsePath(arc.d)
      let best = Infinity
      let index = -1
      path.forEach((p, i) => {
        const d = distance(p, at.x, at.y)
        if (d >= best) return
        best = d
        index = i
      })
      return index
    }
    expect(nearestIndex(spawnOf('KCI-PSE'))).toBeLessThan(nearestIndex(spawnOf('KCI-KPB')))
  })

  it('does not leak a spawn onto other strokes of the same colour', () => {
    // Only one MRT stroke ends there, and the Cikarang line only passes Jatinegara.
    const jatinegara = spawnOf('KCI-JNG')
    const cikarang = ordered.filter(item => sameColour(item.c, '#50C3F1'))
    expect(cikarang.length).toBeGreaterThan(1)
    expect(cikarang.filter(item => distance(parsePath(item.d)[0], jatinegara.x, jatinegara.y) < 150)).toHaveLength(1)
  })

  it('leaves unmatched lines anchored on Manggarai', () => {
    const plain = orderSkeleton(skeleton.strokes, FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y, SPAN, [])
    const isSpawnLine = (c: string) => FDTJ_SPAWNS.some(s => sameColour(s.c, c))
    const key = (list: typeof plain) => list.filter(i => !isSpawnLine(i.c)).map(i => i.d).join('|')
    expect(key(ordered)).toBe(key(plain))
  })
})

describe('station markers', () => {
  const strokes = orderSkeleton(skeleton.strokes, FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y, SPAN)
  const STROKE_MS = 620
  const stations = orderStations(skeleton.stations, strokes, STROKE_MS)

  it('keeps every marker, each on a line that exists', () => {
    expect(skeleton.stations.length).toBeGreaterThanOrEqual(60)
    expect(stations).toHaveLength(skeleton.stations.length)
    const colours = new Set(skeleton.strokes.map(s => s.c))
    for (const station of skeleton.stations) expect(colours).toContain(station.c)
  })

  it('gives an interchange one marker per line it serves', () => {
    /** Three discs, in the middle of the screen. Found from the anchor. */
    const here = skeleton.stations
      .filter(s => distance([s.x, s.y], FDTJ_ANCHOR_X, FDTJ_ANCHOR_Y) < 80)
    expect(here).toHaveLength(3)
    expect(here.filter(s => sameColour(s.c, '#EE2634'))).toHaveLength(1) // Bogor
    expect(here.filter(s => sameColour(s.c, '#50C3F1'))).toHaveLength(1) // Cikarang
    expect(here.filter(s => sameColour(s.c, '#262B63'))).toHaveLength(1) // loop
  })

  it('finds every MRT Jakarta station', () => {
    /** 13 stations, and four from the legend at x=8805. */
    const discs = skeleton.stations.filter(s => sameColour(s.c, '#CC1C4E'))
    expect(discs.filter(s => s.x < 8000)).toHaveLength(13)
    expect(discs.filter(s => s.x >= 8000)).toHaveLength(4)
  })

  it('carries markers sized as the tiles draw them', () => {
    for (const station of skeleton.stations) {
      expect(station.r).toBeGreaterThanOrEqual(18)
      expect(station.r).toBeLessThanOrEqual(28)
      expect(station.c).toMatch(/^#[0-9A-F]{6}$/)
      expect(Number.isInteger(station.x)).toBe(true)
      expect(Number.isInteger(station.y)).toBe(true)
    }
  })

  it('pops each marker while its own line is being stroked, never before it starts', () => {
    for (const station of stations) {
      const line = strokes.find(s => s.c === station.c)!
      const earliest = Math.min(...strokes.filter(s => s.c === station.c).map(s => s.delayMs))
      const latest = Math.max(...strokes.filter(s => s.c === station.c).map(s => s.delayMs))
      expect(station.delayMs).toBeGreaterThanOrEqual(earliest)
      expect(station.delayMs).toBeLessThanOrEqual(latest + STROKE_MS)
      expect(Number.isFinite(line.delayMs)).toBe(true)
    }
  })

  it('places a marker later the further along its line it sits', () => {
    /** Both halves start at Manggarai. */
    const bogor = stations.filter(s => sameColour(s.c, '#EE2634')).sort((a, b) => a.delayMs - b.delayMs)
    expect(bogor.length).toBeGreaterThan(2)
    expect(bogor[0].delayMs).toBeLessThan(bogor[bogor.length - 1].delayMs)
  })

  it('drops a marker whose line is not in the skeleton', () => {
    const orphan = [{ x: 0, y: 0, r: 22, c: '#123456' }]
    expect(orderStations(orphan, strokes, STROKE_MS)).toEqual([])
  })
})

describe('the draw radiates from the middle of the screen at any size', () => {
  // The map is larger than any screen.
  it.each([
    ['phone', 390, 844],
    ['tablet', 820, 1180],
    ['laptop', 1440, 900],
    ['desktop', 1920, 1080],
    ['4K', 3840, 2160]
  ])('puts the anchor at the viewport center on %s', (_name, width, height) => {
    const { tx, ty, scale } = previewCamera(width, height)
    expect(tx + FDTJ_ANCHOR_X * scale).toBeCloseTo(width / 2, 6)
    expect(ty + FDTJ_ANCHOR_Y * scale).toBeCloseTo(height / 2, 6)
  })
})
