import { describe, expect, it } from 'vitest'
import labelPoints from '../app/data/label-points.json'
import points from '../app/data/points.json'
import manifest from '../public/maps/fdtj/manifest.json'

// Nine labels were once joined to a neighbour, unseen. Run `pnpm map:update` to rebuild; see
// docs/map-update.md.

interface LabelPoint {
  id: string
  station: string
  text: string
  ax: number
  ay: number
  bx: number
  by: number
  r: number
  cr: number
  rot: boolean
  dist: number
  noRing: boolean
}

const labels = labelPoints.points as LabelPoint[]

/** Fine at the start. In the middle, two labels were joined. */
const BADGE = /^\d+[-–]\d+$/

function hitArea(o: LabelPoint): number {
  return (Math.hypot(o.bx - o.ax, o.by - o.ay) + 2 * o.r) * 2 * o.r
}

/** Between the two lines, less both radii. Never sample points; that misses overlaps. */
function gapBetween(a: LabelPoint, b: LabelPoint): number {
  const pointToSegment = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
    const vx = bx - ax
    const vy = by - ay
    const lenSq = vx * vx + vy * vy
    const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq))
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy))
  }
  const closest = Math.min(
    pointToSegment(a.ax, a.ay, b.ax, b.ay, b.bx, b.by),
    pointToSegment(a.bx, a.by, b.ax, b.ay, b.bx, b.by),
    pointToSegment(b.ax, b.ay, a.ax, a.ay, a.bx, a.by),
    pointToSegment(b.bx, b.by, a.ax, a.ay, a.bx, a.by)
  )
  return closest - (a.r + b.r)
}

describe('label tap-targets', () => {
  it('tracks the map edition the artwork was extracted from', () => {
    // Both must be the same edition.
    expect(labelPoints.version).toBe(manifest.version)
  })

  it('resolves every label to a point that exists', () => {
    const ids = new Set(points.points.map(p => p.id))
    for (const label of labels) {
      expect(ids.has(label.id.replace('LBL-', ''))).toBe(true)
    }
  })

  it('never glues two labels into one box', () => {
    /** A badge that isn't at the start. */
    const glued = labels.filter((label) => {
      const tokens = label.text.split(' ')
      let i = 0
      while (i < tokens.length && BADGE.test(tokens[i])) i++
      return tokens.slice(i).some(t => BADGE.test(t))
    })
    expect(glued.map(l => `${l.station} ${l.text}`)).toEqual([])
  })

  it('keeps every box within the area a real station name occupies', () => {
    /** The longest name is about 35,500. */
    const oversized = labels.filter(o => hitArea(o) > 40000)
    expect(oversized.map(l => `${l.station} ${Math.round(hitArea(l))}`)).toEqual([])
  })

  it('keeps every box big enough to tap', () => {
    /** Smaller than the text on purpose. A marker is about 450. */
    const tiny = labels.filter(o => hitArea(o) < 1200)
    expect(tiny.map(l => `${l.station} ${Math.round(hitArea(l))}`)).toEqual([])
  })

  it('holds overlaps between different labels at the measured floor', () => {
    // The same station or name doesn't count.
    let overlaps = 0
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i]
        const b = labels[j]
        if (a.station === b.station || a.text.trim() === b.text.trim()) continue
        if (gapBetween(a, b) < 0) overlaps++
      }
    }
    // The rest touch on the map itself.
    expect(overlaps).toBeLessThanOrEqual(4)
  })

  it('suppresses the selection halo on every label', () => {
    // A ring around a word looks like a box.
    expect(labels.every(o => o.noRing)).toBe(true)
  })
})
