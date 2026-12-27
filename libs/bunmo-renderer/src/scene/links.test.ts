import { describe, expect, it } from 'vitest'
import { addLink, drawLine } from '../model/edit'
import { emptyMap, type LineType, type MapDoc } from '../model/types'
import { layoutMap } from './geometry'

const line = (doc: MapDoc, id: string, points: number[][], type: LineType = 'brt') =>
  drawLine(doc, { id, code: id, name: id, color: '#000000', type, badges: 'none' }, points.map(([x, y]) => ({ x: x * 50, y: y * 50, station: true })))
/** The one bar between the stations at two grid points, and which way it leaves each. */
function bar(doc: MapDoc, a: number[], b: number[]) {
  const at = ([x, y]: number[]) => Object.values(doc.nodes).find(n => n.x === x * 50 && n.y === y * 50)!.id
  const geometry = layoutMap(addLink(doc, at(a), at(b)))
  const { points } = geometry.links[0]
  const way = (i: number, j: number) => [points[j].x - points[i].x, points[j].y - points[i].y].map(v => Math.sign(Math.round(v * 100)))
  return { points, leaves: way(0, 1), arrives: way(points.length - 2, points.length - 1), a: geometry.byNode.get(at(a))!, b: geometry.byNode.get(at(b))! }
}
const down = (doc: MapDoc, id: string, x: number, type?: LineType) => line(doc, id, [[x, -4], [x, 0], [x, 6]], type)
const across = (doc: MapDoc, id: string, y: number) => line(doc, id, [[-6, y], [3, y], [9, y]])

describe('interchange bars', () => {
  it('leaves each stop across its track, around one square corner', () => {
    const { leaves, arrives } = bar(across(down(emptyMap(), 'S', 0, 'rail'), '4', 3), [0, 0], [3, 3])
    expect(leaves).toEqual([1, 0])
    expect(arrives).toEqual([0, 1])
  })

  it('runs through every dot of both haltes', () => {
    const doc = across(across(down(down(emptyMap(), '1', 0), '6', 0), '4', 3), '5', 3)
    const { points, a, b } = bar(doc, [0, 0], [3, 3])
    const [first, last] = [points[0], points[points.length - 1]]
    expect(a).toHaveLength(2)
    expect(b).toHaveLength(2)
    expect(first.x).toBeCloseTo(Math.min(...a.map(m => m.at.x)))
    expect(last.y).toBeCloseTo(Math.max(...b.map(m => m.at.y)))
  })

  it('stays straight between stops in a row or too close for a corner', () => {
    expect(bar(down(down(emptyMap(), '1', 0), '2', 4), [0, 0], [4, 0]).points).toHaveLength(2)
    expect(bar(line(down(emptyMap(), '1', 0), '2', [[-6, 1], [1, 1], [9, 1]]), [0, 0], [1, 1]).points).toHaveLength(2)
  })

  it('goes straight on from the end of a line', () => {
    const doc = line(line(emptyMap(), '1', [[-6, 0], [0, 0]], 'rail'), '2', [[3, 0], [9, 0]], 'local')
    expect(bar(doc, [0, 0], [3, 0]).points).toHaveLength(2)
    expect(bar(doc, [3, 0], [0, 0]).points).toHaveLength(2)
    // Out past the end first, then down onto the other line.
    expect(bar(across(doc, '3', 4), [3, 4], [0, 0]).arrives).toEqual([-1, 0])
    expect(bar(across(doc, '3', 4), [0, 0], [3, 4]).leaves).toEqual([1, 0])
  })
})
