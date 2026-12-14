import { describe, expect, it } from 'vitest'
import type { Disc } from './map-discs'
import type { PdfWord } from './map-pdf'
import { applyMoves, findNumber, refitPoints, type MapPoint } from './map-points-refit'

const disc = (cx: number, cy: number, w = 17.8, h = w): Disc => ({ cx, cy, w, h, area: w * h })
const inRect = (ds: Disc[]) => (r: [number, number, number, number]) => ds.filter(d => d.cx >= r[0] && d.cx <= r[2] && d.cy >= r[1] && d.cy <= r[3])
const word = (text: string, cx: number, cy: number): PdfWord => ({ text, cx, cy, size: 14, bbox: [cx - 4, cy - 6, cx + 4, cy + 6] })
const pt = (id: string, ax: number, ay: number, bx = ax, by = ay): MapPoint => ({ id, ax, ay, bx, by, r: 12 })

describe('findNumber', () => {
  const words = [word('B', 500, 100), word('24', 500, 114), word('b', 800, 100), word('24', 800, 114)]
  it('matches letters stacked over digits, case-sensitively', () => {
    expect(findNumber(words, 'B24', [500, 100], 600)).toEqual([[500, 107]])
    expect(findNumber(words, 'b24', [500, 100], 600)).toEqual([[800, 107]])
  })
  it('respects the search radius', () => {
    expect(findNumber(words, 'b24', [0, 0], 100)).toEqual([])
  })
})

describe('refitPoints', () => {
  it('leaves a point whose disc is still there untouched', async () => {
    const d = [disc(100.5, 100.5)]
    const [o] = await refitPoints({ points: [pt('A', 100, 100)], before: inRect(d), after: inRect(d), words: [], numbers: new Map() })
    expect(o.status).toBe('unchanged')
  })

  it('calls a point with no disc in either edition not checkable', async () => {
    const [o] = await refitPoints({ points: [pt('HUB', 100, 100)], before: inRect([]), after: inRect([]), words: [], numbers: new Map() })
    expect(o.status).toBe('not-checkable')
  })

  it('follows a station number to its new roundel, two numbers making a capsule', async () => {
    const after = [disc(5232.9, 6382.1, 35.8), disc(5280.1, 6381.1, 35.8)]
    const words = [word('AB', 5233, 6374), word('01', 5233, 6388), word('B', 5280, 6373), word('20', 5280, 6387)]
    const [o] = await refitPoints({
      points: [{ ...pt('KCI-DPB', 5280, 6401), r: 22 }],
      before: inRect([disc(5280, 6401, 35.8)]),
      after: inRect(after),
      words,
      numbers: new Map([['KCI-DPB', ['B20', 'AB01']]])
    })
    expect(o).toMatchObject({ status: 'moved', rule: 'number', to: [5232.9, 6382.1, 5280.1, 6381.1] })
  })

  it('finds a rigid shift of a stacked halte (triangles and discs move together)', async () => {
    const tri = (x: number, y: number) => disc(x, y, 20.8, 17)
    const before = [tri(3996.6, 3157.2), disc(3996.6, 3182.9), tri(3996.6, 3206.2), disc(3996.6, 3231.1)]
    const after = before.map(d => ({ ...d, cx: d.cx + 76.8 }))
    const [o] = await refitPoints({ points: [pt('TJ-H00006P', 3996.6, 3157.1, 3996.6, 3231)], before: inRect(before), after: inRect(after), words: [], numbers: new Map() })
    expect(o).toMatchObject({ status: 'moved', rule: 'shift', to: [4073.4, 3157.2, 4073.4, 3231.1] })
  })

  it('accepts a stacked pair redrawn as a pill', async () => {
    const before = [disc(7383.5, 3156.6), disc(7383.5, 3183.6)]
    const after = [disc(7402.9, 3183.9), disc(7429.4, 3183.9)]
    const [o] = await refitPoints({ points: [pt('TJ-H00184P', 7383.5, 3156.6, 7383.5, 3183.6)], before: inRect(before), after: inRect(after), words: [], numbers: new Map() })
    expect(o).toMatchObject({ status: 'moved', rule: 'set', to: [7402.9, 3183.9, 7429.4, 3183.9] })
  })

  it('never takes a disc another point already sits on', async () => {
    const before = [disc(100, 100)]
    const after = [disc(160, 100)]
    const out = await refitPoints({ points: [pt('A', 100, 100), pt('B', 160, 100)], before: inRect(before), after: inRect(after), words: [], numbers: new Map() })
    expect(out.map(o => o.status)).toEqual(['manual', 'unchanged'])
  })

  it('hands an ambiguous move to a human', async () => {
    const before = [disc(100, 100)]
    const after = [disc(160, 100), disc(40, 100)]
    const [o] = await refitPoints({ points: [pt('A', 100, 100)], before: inRect(before), after: inRect(after), words: [], numbers: new Map() })
    expect(o.status).toBe('manual')
  })

  it('applies only moves', () => {
    const points = [pt('A', 1, 1), pt('B', 2, 2)]
    applyMoves(points, [
      { id: 'A', status: 'moved', from: [1, 1, 1, 1], to: [5, 5, 6, 6] },
      { id: 'B', status: 'manual', from: [2, 2, 2, 2] }
    ])
    expect(points.map(p => [p.ax, p.by])).toEqual([[5, 6], [2, 2]])
  })
})
