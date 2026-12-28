import { describe, expect, it } from 'vitest'
import { addStation, drawLine, setTrackOrder } from '../model/edit'
import type { Point } from '../model/types'
import { mapOf } from '../test-map'
import { buildCorridors } from './corridors'
import { layoutLines } from './offsets'
import { distanceToSegment } from './path'

/** Where a branch meets its line, which is level at y = 0. */
function ends(points: number[][], stations: number[][] = []) {
  let doc = mapOf(['a', 'brt', [[0, 0], [40, 0]]])
  doc = drawLine(doc, { id: 'b', code: 'a', name: '', color: '#EE2733', type: 'brt', badges: 'none', branchOf: 'a' }, points.map(([x, y]) => ({ x: x * 50, y: y * 50 })))
  for (const [x, y] of stations) doc = addStation(doc, { x: x * 50, y: y * 50 }).doc
  const { points: drawn } = layoutLines(doc, buildCorridors(doc)).find(l => l.id === 'b')!
  return { first: drawn[0], last: drawn[drawn.length - 1], drawn }
}

describe('a branch at a right angle', () => {
  it('curves outwards at both ends where it comes back', () => {
    const { first, last } = ends([[10, 0], [10, 10], [30, 10], [30, 0]])
    expect(first).toMatchObject({ x: 445, y: 0 })
    expect(last).toMatchObject({ x: 1555, y: 0 })
    const { first: back } = ends([[30, 0], [30, 10], [10, 10], [10, 0]])
    expect(back).toMatchObject({ x: 1555, y: 0 })
  })

  it('curves towards the side with more stations, or not at all', () => {
    expect(ends([[20, 0], [20, 10]], [[5, 0], [10, 0], [30, 0]]).first.x).toBeCloseTo(945)
    expect(ends([[20, 0], [20, 10]], [[10, 0], [30, 0], [35, 0]]).first.x).toBeCloseTo(1055)
    expect(ends([[20, 0], [20, 10]], [[10, 0], [30, 0]]).first.x).toBeCloseTo(1000)
  })

  it('never starts its curve past a station, and has none at one', () => {
    expect(ends([[20, 0], [20, 10]], [[10, 0], [19, 0]]).first.x).toBeCloseTo(966)
    expect(ends([[20, 0], [20, 10]], [[10, 0], [20, 0]]).first.x).toBeCloseTo(1000)
  })
})

it('draws a short piece between two tracks as one sweep', () => {
  let doc = mapOf(['a', 'brt', [[0, 20], [0, -3], [-3, -3], [-3, 0], [20, 0]]])
  doc = drawLine(doc, { id: 'b', code: 'a', name: '', color: '#EE2733', type: 'brt', badges: 'none', branchOf: 'a' }, [{ x: 100, y: 0 }, { x: 0, y: 100 }])
  const { points } = layoutLines(doc, buildCorridors(doc)).find(l => l.id === 'b')!
  const [first, last] = [points[0], points[points.length - 1]]
  expect(first.y).toBeCloseTo(0)
  expect(last.x).toBeCloseTo(0)
  expect(first.x).toBeCloseTo(last.y)
  expect(first.x).toBeGreaterThan(130)
})

it('carries straight on from the end of its line, whatever runs beside either', () => {
  const doc = mapOf(['5', 'brt', [[0, 0], [10, 0]]], ['11', 'brt', [[0, 0], [10, 0]]], ['7', 'brt', [[10, 0], [20, 0]]])
  for (const [id, path] of Object.entries({ on: [[10, 0], [20, 0]], back: [[20, 0], [10, 0]] })) {
    const both = drawLine(doc, { id, code: '5', name: '', color: '#EE2733', type: 'brt', badges: 'none', branchOf: '5' }, path.map(([x, y]) => ({ x: x * 50, y: y * 50 })))
    const lines = layoutLines(both, buildCorridors(both))
    const end = lines.find(l => l.id === '5')!.points.at(-1)!
    expect(lines.find(l => l.id === id)!.points.at(id === 'on' ? 0 : -1)).toEqual(end)
  }
})

describe('a branch from a bend in its line', () => {
  const at = (path: number[][]) => path.map(([x, y]) => ({ x: x * 50, y: y * 50 }))
  const branch = { id: 'b', code: 'a', name: '', color: '#EE2733', type: 'brt', badges: 'none', branchOf: 'a' } as const
  /** How far a point is from a drawn line. */
  const off = (p: Point, points: Point[]) => Math.min(...points.slice(1).map((q, i) => distanceToSegment(p, points[i], q).distance))

  it('carries straight on from one side of it, whatever runs beside either', () => {
    // c turns off with the line, d comes in beside the branch.
    const doc = mapOf(['c', 'brt', [[10, -10], [10, 0], [0, 0]]], ['a', 'brt', [[10, -10], [10, 0], [0, 0]]], ['d', 'brt', [[10, -10], [10, 10]]])
    for (const path of [[[10, 0], [10, 10]], [[10, 10], [10, 0]]]) {
      const both = drawLine(doc, branch, at(path))
      const lines = layoutLines(both, buildCorridors(both))
      const [host, own] = ['a', 'b'].map(id => lines.find(l => l.id === id)!.points)
      expect(own.every(p => Math.abs(p.x - host[0].x) < 0.01)).toBe(true)
      expect(off(path[0][1] ? own.at(-1)! : own[0], host)).toBeLessThan(0.01)
    }
  })

  it('curves out of the other side where a line in between keeps it from going straight', () => {
    let doc = mapOf(['a', 'brt', [[-20, 0], [0, 0], [0, 20]]], ['c', 'brt', [[0, -20], [0, 20]]])
    doc = drawLine(doc, branch, at([[0, 0], [0, -20]]))
    const [low, high] = [['c', 'a'], ['b', 'c']]
    doc = setTrackOrder(doc, doc.lines.find(l => l.id === 'c')!.path.slice(0, 2), { order: high, anchor: 'c' })
    doc = setTrackOrder(doc, doc.lines.find(l => l.id === 'c')!.path.slice(-2), { order: low, anchor: 'c' })
    const lines = layoutLines(doc, buildCorridors(doc))
    const [host, own] = ['a', 'b'].map(id => lines.find(l => l.id === id)!.points)
    expect(own[0].y).toBeCloseTo(host[0].y)
    expect(off(own[0], host)).toBeLessThan(0.01)
    // Leaves along the track, then turns.
    expect(own[1].x).toBeGreaterThan(own[0].x)
  })
})
