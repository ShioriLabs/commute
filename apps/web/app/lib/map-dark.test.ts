import { describe, expect, it } from 'vitest'
import lines from '../data/map-lines.json'
import roundels from '../data/map-roundels.json'
import skeleton from '../data/map-skeleton.json'
import { MAP_LOOKS, mapInk, mapInkHex } from './map-dark'
import { BAR_LABEL_MASK, BAR_MARKER_MASK, BAR_MASK, ROUNDEL_CLIP } from './map-roundels'

const luma = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255, 0)

describe('mapInk', () => {
  it('leaves the light map alone', () => {
    expect(mapInkHex('#262262', null)).toBe('#262262')
  })

  it.each(['dark', 'black'] as const)('turns white into the paper and black into the ink on %s', (name) => {
    const look = MAP_LOOKS[name]!
    mapInk([1, 1, 1], look).forEach((v, i) => expect(v).toBeCloseTo(look.paper[i]))
    mapInk([0, 0, 0], look).forEach((v, i) => expect(v).toBeCloseTo(look.ink[i]))
  })

  it('keeps bright line colours as they are', () => {
    for (const color of ['#EE3D43', '#25B8EB', '#96C83E', '#FDCB1C', '#F26324']) {
      const out = mapInkHex(color, MAP_LOOKS.dark)
      for (const i of [1, 3, 5]) expect(Math.abs(parseInt(out.slice(i, i + 2), 16) - parseInt(color.slice(i, i + 2), 16))).toBeLessThanOrEqual(4)
    }
  })

  it('keeps the soft line colours of the artwork, which look part paper', () => {
    for (const color of ['#50C3F1', '#4DA599', '#6CC774']) {
      expect(mapInkHex(color, MAP_LOOKS.dark)).toBe(color.toLowerCase())
    }
  })

  it('leaves no line too dark to see', () => {
    for (const line of lines.lines) expect(luma(mapInkHex(line.color, MAP_LOOKS.dark)), line.key).toBeGreaterThan(0.28)
  })
})

describe('map-roundels.json', () => {
  it('matches the map edition and covers every rail station', () => {
    expect(roundels.version).toBe(skeleton.version)
    const missing = skeleton.stations.filter(s => !roundels.roundels.some(([x, y]) => Math.hypot(x - s.x, y - s.y) < 4))
    expect(missing).toEqual([])
  })

  it('has finite shapes for the bars and what sits on them', () => {
    for (const shape of [...BAR_MASK, ...BAR_LABEL_MASK, ...BAR_MARKER_MASK]) {
      expect(Object.values(shape).every(Number.isFinite)).toBe(true)
      expect(shape.r).toBeGreaterThan(0)
      expect(shape.cr).toBeGreaterThanOrEqual(0)
    }
    expect(ROUNDEL_CLIP).not.toMatch(/NaN|undefined/)
  })
})
