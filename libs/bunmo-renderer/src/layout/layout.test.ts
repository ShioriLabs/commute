import { describe, expect, it } from 'vitest'
import { clearTrackOrder, setTrackOrder } from '../model/edit'
import { segmentKey, type MapDoc, type Point } from '../model/types'
import { at, mapOf, type Spec } from '../test-map'
import { buildCorridors } from './corridors'
import { layoutLines } from './offsets'
import { cross, distanceToSegment, dot, sub, unit } from './path'

function draw(doc: MapDoc) {
  const lines = layoutLines(doc, buildCorridors(doc))
  return Object.fromEntries(lines.map(l => [l.id, l]))
}

/** Smallest and largest distance from the points of one line to another. */
function gap(a: Point[], b: Point[]): [number, number] {
  const distances = a.map(p => Math.min(...b.slice(1).map((q, i) => distanceToSegment(p, b[i], q).distance)))
  return [Math.min(...distances), Math.max(...distances)]
}

function sharpestTurn(points: Point[]): number {
  let worst = 0
  for (let i = 2; i < points.length; i++) {
    const [d1, d2] = [unit(sub(points[i - 1], points[i - 2])), unit(sub(points[i], points[i - 1]))]
    worst = Math.max(worst, Math.abs(Math.atan2(cross(d1, d2), dot(d1, d2))))
  }
  return worst * 180 / Math.PI
}

const BENDS: Record<string, [number, number][]> = {
  '90 right': [[0, 0], [10, 0], [10, 10]],
  '90 left': [[0, 10], [10, 10], [10, 0]],
  '45 right': [[0, 0], [10, 0], [18, 8]],
  '45 left': [[0, 10], [10, 10], [18, 2]],
  's-bend': [[0, 0], [8, 0], [14, 6], [24, 6]]
}

describe('lines sharing track', () => {
  for (const [name, points] of Object.entries(BENDS)) {
    it(`keeps an even gap through ${name}`, () => {
      const brt = draw(mapOf(['a', 'brt', points], ['b', 'brt', points], ['c', 'brt', points]))
      for (const [p, q, wanted] of [['a', 'b', 22.5], ['b', 'c', 22.5], ['a', 'c', 45]] as const) {
        const [min, max] = gap(brt[p].points, brt[q].points)
        expect(min).toBeGreaterThan(wanted - 0.3)
        expect(max).toBeLessThan(wanted + 0.3)
      }
      const mixed = draw(mapOf(['a', 'rail', points], ['b', 'brt', points]))
      const [min, max] = gap(mixed.a.points, mixed.b.points)
      expect(min).toBeGreaterThan(31)
      expect(max).toBeLessThan(31.5)
    })

    it(`rounds ${name} without corners`, () => {
      const lines = draw(mapOf(['a', 'rail', points], ['b', 'rail', points], ['c', 'brt', points], ['d', 'rail', points]))
      for (const l of Object.values(lines)) expect(sharpestTurn(l.points)).toBeLessThan(16)
    })
  }

  it('gives the same picture whichever way each line was drawn', () => {
    const forward = draw(mapOf(['a', 'brt', BENDS['s-bend']], ['b', 'brt', BENDS['s-bend']]))
    const mixed = draw(mapOf(['a', 'brt', BENDS['s-bend']], ['b', 'brt', BENDS['s-bend'].toReversed()]))
    expect(gap(forward.b.points, mixed.b.points)[1]).toBeLessThan(0.01)
    expect(gap(forward.a.points, mixed.a.points)[1]).toBeLessThan(0.01)
  })

  it('keeps the first line on the grid', () => {
    const { a } = draw(mapOf(['a', 'rail', BENDS['90 right']], ['b', 'rail', BENDS['90 right']]))
    expect(a.points[0]).toEqual({ x: 0, y: 0 })
    expect(a.points.at(-1)).toEqual({ x: 500, y: 500 })
  })

  it('follows a hand-set order and anchor', () => {
    const doc = mapOf(['a', 'brt', [[0, 0], [10, 0]]], ['b', 'brt', [[0, 0], [10, 0]]])
    const [c] = buildCorridors(doc).list
    const before = draw(doc)
    const swapped = draw(setTrackOrder(doc, c.nodes, { order: c.order.toReversed(), anchor: 'a' }))
    expect(swapped.a.points[0].y).toBe(0)
    expect(swapped.b.points[0].y).toBeCloseTo(-before.b.points[0].y)
    const reversedNodes = draw(setTrackOrder(doc, c.nodes.toReversed(), { order: c.order, anchor: 'a' }))
    expect(reversedNodes.b.points[0].y).toBeCloseTo(swapped.b.points[0].y)
  })
})

describe('untangling', () => {
  /** How often two lines swap sides or cross, counted on the drawn lines. */
  const crossings = (doc: MapDoc, a: string, b: string) => {
    const lines = draw(doc)
    const [p, q] = [lines[a].points, lines[b].points]
    let count = 0
    for (let i = 1; i < p.length; i++) {
      for (let j = 1; j < q.length; j++) {
        const [d, e, f] = [sub(p[i], p[i - 1]), sub(q[j], q[j - 1]), sub(q[j - 1], p[i - 1])]
        const det = cross(d, e)
        if (Math.abs(det) < 1e-9) continue
        const [t, u] = [cross(f, e) / det, cross(f, d) / det]
        if (t >= 0 && t < 1 && u >= 0 && u < 1) count++
      }
    }
    return count
  }
  const trunk: Spec[] = [
    ['west', 'brt', [[-10, 0], [0, 0], [0, 20], [-10, 20]]],
    ['through', 'brt', [[0, -10], [0, 30]]],
    ['east', 'brt', [[10, 4], [0, 4], [0, 16], [10, 16]]]
  ]
  const orders = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]

  it('puts each line on the side it comes from, whatever was drawn first', () => {
    for (const o of orders) {
      const doc = mapOf(...o.map(i => trunk[i]))
      for (const [a, b] of [['west', 'through'], ['through', 'east'], ['west', 'east']]) expect(crossings(doc, a, b), `${o} ${a} ${b}`).toBe(0)
    }
  })

  it('crosses once, not twice, when a line changes sides', () => {
    const swap: Spec[] = [
      ['a', 'brt', [[-10, 0], [0, 0], [0, 20], [10, 20]]],
      ['b', 'brt', [[0, -10], [0, 30]]],
      ['c', 'brt', [[10, 8], [0, 8], [0, 12], [10, 12]]]
    ]
    for (const o of orders) {
      const doc = mapOf(...o.map(i => swap[i]))
      expect(crossings(doc, 'a', 'b'), `${o}`).toBe(1)
      expect(crossings(doc, 'b', 'c'), `${o}`).toBe(0)
    }
  })

  it('leaves a hand-set order alone until told otherwise', () => {
    const doc = mapOf(...trunk)
    const c = buildCorridors(doc).list.find(l => l.order.length === 3)!
    const set = setTrackOrder(doc, c.nodes, { order: c.order.toReversed(), anchor: 'through' })
    const find = (d: MapDoc) => buildCorridors(d).list.find(l => l.order.length === 3)!
    expect(find(set).order).toEqual(c.order.toReversed())
    expect(find(clearTrackOrder(set, c.nodes)).order).toEqual(c.order)
  })
})

describe('joining and leaving', () => {
  const cases: Record<string, Spec[]> = {
    'leaves at a bend': [['a', 'brt', [[0, 0], [20, 0]]], ['b', 'brt', [[0, 0], [10, 0], [16, 6]]]],
    'leaves on a straight': [['b', 'brt', [[0, 0], [10, 0], [10, 8]]], ['a', 'brt', [[0, 0], [20, 0]]]],
    'joins at a bend': [['a', 'brt', [[0, 0], [20, 0]]], ['b', 'brt', [[4, 6], [10, 0], [20, 0]]]],
    'shares the middle': [['a', 'rail', [[0, 0], [30, 0]]], ['b', 'rail', [[4, 6], [10, 0], [20, 0], [26, 6]]]]
  }
  for (const [name, specs] of Object.entries(cases)) {
    it(`draws smooth lines when one ${name}`, () => {
      for (const l of Object.values(draw(mapOf(...specs)))) {
        expect(sharpestTurn(l.points)).toBeLessThan(16)
        expect(l.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
      }
    })
  }

  it('runs straight past a line that leaves', () => {
    const { a } = draw(mapOf(...cases['leaves on a straight']))
    expect(new Set(a.points.map(p => p.y.toFixed(3))).size).toBe(1)
  })

  it('leaves a gap instead of stepping sideways, and closes it at the next bend', () => {
    const doc = mapOf(
      ['a', 'brt', [[0, 0], [30, 0], [30, 20]]],
      ['b', 'brt', [[0, 0], [10, 0], [16, 6]]],
      ['c', 'brt', [[0, 0], [30, 0], [30, 20]]]
    )
    const order = { order: ['a', 'b', 'c'], anchor: 'a' }
    const { list } = buildCorridors({ ...doc, trackOrders: { [segmentKey(doc.lines[1].path[0], doc.lines[1].path[1])]: order } })
    const shared = list.find(c => c.order.length === 2)!
    const apart = shared.offsets.map(o => Math.abs(o.a - o.c)).sort((x, y) => x - y)
    expect(apart).toEqual([22.5, 45])
  })

  it('never leaves room for more than one line inside a bundle', () => {
    const through = (id: string): Spec => [id, 'brt', [[0, 0], [60, 0]]]
    const leaves = (id: string, x: number): Spec => [id, 'brt', [[0, 0], [x, 0], [x + 6, 6]]]
    const doc = mapOf(through('a'), leaves('b', 20), leaves('c', 21), leaves('d', 22), through('e'))
    const [from, to] = doc.lines[0].path
    const order = ['a', 'b', 'c', 'd', 'e']
    const hand = { ...doc, trackOrders: { [segmentKey(from, to)]: { order, anchor: 'a' } } }
    for (const map of [doc, hand]) {
      for (const { offsets, order } of buildCorridors(map).list) {
        for (const o of offsets) for (let i = 1; i < order.length; i++) expect(o[order[i]] - o[order[i - 1]]).toBeLessThanOrEqual(45.001)
      }
    }
  })

  it('orders lines so those that stay are together, and all run straight', () => {
    const doc = mapOf(
      ['a', 'brt', [[0, 0], [60, 0]]],
      ['b', 'brt', [[0, 0], [20, 0], [26, 6]]],
      ['c', 'brt', [[0, 0], [22, 0], [28, 6]]],
      ['d', 'brt', [[6, -6], [12, 0], [24, 0], [30, 6]]],
      ['e', 'brt', [[0, -8], [8, 0], [60, 0]]]
    )
    const lines = draw(doc)
    expect(new Set(lines.a.points.map(p => p.y.toFixed(3))).size).toBe(1)
    expect(Math.abs(lines.a.points.at(-1)!.y - lines.e.points.at(-1)!.y)).toBeLessThanOrEqual(45.001)
  })

  it('finishes a bend before the next shared station, however far out the lane is', () => {
    const others = ['a', 'b', 'c', 'd', 'e', 'f']
    const doc = mapOf(['stop', 'rail', [[4, -30], [4, 0]]], ['g', 'brt', [[-8, -20], [-8, -10], [2, 0], [30, 0]]], ...others.map((id): Spec => [id, 'brt', [[0, 0], [30, 0]]]))
    const [station, end] = [at(doc, 4, 0), at(doc, 30, 0)]
    const nodes = { ...doc.nodes, [station]: { ...doc.nodes[station], station: { name: '', label: 'n' as const, pinned: true } } }
    // Saved along the key's own direction, with g always furthest down the page.
    const order = [...others, 'g']
    const lines = draw({ ...doc, nodes, trackOrders: { [segmentKey(station, end)]: { order: station < end ? order : order.toReversed(), anchor: 'a' } } })
    const row = order.map(id => lines[id].stops.find(s => s.node === station)!.at)
    row.forEach((p, i) => {
      expect(p.x).toBeCloseTo(200)
      expect(p.y).toBeCloseTo(i * 22.5)
    })
  })

  it('curves lines leaving from opposite sides of a bundle on their own', () => {
    const through = Array.from({ length: 10 }, (_, i): Spec => [`m${i}`, 'brt', [[-20, 0], [40, 0]]])
    const doc = mapOf(['up', 'brt', [[-20, 0], [0, 0], [0, 20]]], ...through, ['low', 'brt', [[-20, 0], [0, 0], [0, 20]]])
    const [start, corner, end] = [at(doc, -20, 0), at(doc, 0, 0), at(doc, 40, 0)]
    const order = ['up', ...through.map(([id]) => id), 'low']
    const key = segmentKey(start, corner)
    const lines = draw({ ...doc, trackOrders: { [key]: { order: start < corner ? order : order.toReversed(), anchor: 'm4' }, [segmentKey(corner, end)]: { order: corner < end ? order.slice(1, -1) : order.slice(1, -1).toReversed(), anchor: 'm4' } } })
    // The outer line leaves the row close to its corner, not a whole bundle's width before it.
    const { points } = lines.up
    const leaves = points.findLast(p => Math.abs(p.y - points[0].y) < 0.5)!.x
    expect(points.at(-1)!.x - leaves).toBeLessThan(80)
  })

  it('keeps two lines apart while both ease across', () => {
    const lines = draw(mapOf(
      ['a', 'brt', [[0, 0], [10, 0], [10, -8]]],
      ['b', 'brt', [[0, 0], [30, 0]]],
      ['c', 'brt', [[0, 0], [30, 0]]]
    ))
    expect(gap(lines.b.points, lines.c.points)[0]).toBeGreaterThan(22)
  })

  it('keeps each line on its side where a third one joins', () => {
    const doc = mapOf(
      ['a', 'brt', [[0, 0], [30, 0]]],
      ['b', 'brt', [[30, 0], [0, 0]]],
      ['c', 'brt', [[10, 6], [10, 0], [30, 0]]]
    )
    const { b } = draw(doc)
    expect(Math.sign(b.points[0].y)).toBe(Math.sign(b.points.at(-1)!.y))
  })
})

describe('odd shapes', () => {
  it('closes a shared loop evenly', () => {
    const ring: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    const { a, b } = draw(mapOf(['a', 'rail', ring], ['b', 'rail', ring]))
    expect(a.points[0]).toEqual(a.points.at(-1))
    const [min, max] = gap(b.points, a.points)
    expect(min).toBeGreaterThan(39.5)
    expect(max).toBeLessThan(40.5)
    expect(sharpestTurn([...a.points, a.points[1]])).toBeLessThan(16)
  })

  it('survives a line crossing itself, doubling back, and very short segments', () => {
    const lines = draw(mapOf(
      ['a', 'rail', [[0, 0], [10, 0], [10, 5], [5, 5], [5, -5]]],
      ['b', 'rail', [[0, 0], [10, 0], [0, 0]]],
      ['c', 'brt', [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]]],
      ['d', 'brt', [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2]]]
    ))
    for (const l of Object.values(lines)) {
      expect(l.points.length).toBeGreaterThan(1)
      expect(l.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true)
    }
  })
})

describe('wide bundles with short track between splits', () => {
  /** How far a line ever runs back along the way it has just come, whatever its corners. */
  function backwards(points: Point[]): number {
    let [heading, worst] = [0, 0]
    for (let i = 2; i < points.length; i++) {
      const [d1, d2] = [sub(points[i - 1], points[i - 2]), sub(points[i], points[i - 1])]
      if (Math.hypot(d1.x, d1.y) < 1e-6 || Math.hypot(d2.x, d2.y) < 1e-6) continue
      heading += Math.atan2(cross(d1, d2), dot(d1, d2)) * 180 / Math.PI
      worst = Math.max(worst, Math.abs(heading))
    }
    return worst
  }
  const trunk = (n: number, points: [number, number][]) => Array.from({ length: n }, (_, i): Spec => [`t${i}`, 'brt', points])
  const CASES: Record<string, Spec[]> = {
    'leaves one square before a bend': [...trunk(8, [[30, 0], [-3, 0], [-6, 3], [-20, 3]]), ['up', 'brt', [[30, 0], [-1, 0], [-11, -10], [-11, -20]]], ['down', 'brt', [[30, 0], [2, 0], [0, 2], [0, 8]]]],
    'leaves one square after another': [...trunk(6, [[30, 0], [-20, 0]]), ['up', 'brt', [[30, 0], [3, 0], [-7, -10]]], ['down', 'brt', [[30, 0], [2, 0], [-8, 10]]], ['up2', 'brt', [[30, 0], [1, 0], [-9, -10]]]],
    'bends just before a stop': [...trunk(7, [[20, 0], [3, 0], [0, 3], [-20, 3]]), ['over', 'brt', [[20, 0], [3, 0], [2, 1], [2, 12]]]],
    'joins one square from a crossing': [...trunk(4, [[20, 0], [-20, 0]]), ['in', 'brt', [[20, 0], [1, 0], [0, -1], [0, -12]]], ['out', 'brt', [[0, 8], [0, 1], [-1, 0], [-20, 0]]], ['over', 'brt', [[0, 8], [0, -12]]]]
  }
  for (const [name, specs] of Object.entries(CASES)) {
    it(`never folds a line that ${name}`, () => {
      const lines = draw(mapOf(...specs))
      for (const l of Object.values(lines)) expect(backwards(l.points), l.id).toBeLessThan(136)
    })

    it(`keeps every stop on a line that ${name}`, () => {
      const lines = draw(mapOf(...specs))
      for (const l of Object.values(lines)) {
        for (const { at } of l.stops) expect(gap([at], l.points)[0], l.id).toBeLessThan(1)
      }
    })
  }
})
