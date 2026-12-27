import { describe, expect, it } from 'vitest'
import { at, mapOf } from '../test-map'
import { addStation, deleteNode, detachLine, isOctilinear, setSection, setTrackOrder } from './edit'
import { parseMap } from './file'
import type { MapDoc } from './types'

const path = (doc: MapDoc, id: string) => doc.lines.find(l => l.id === id)!.path.map(n => [doc.nodes[n].x / 50, doc.nodes[n].y / 50])
/** Its ends, turns and stations. Joints with other lines come and go. */
const shape = (doc: MapDoc, id: string) => {
  const line = doc.lines.find(l => l.id === id)!
  const places = path(doc, id)
  return places.filter(([x, y], i) => {
    const [before, after] = [places[i - 1], places[i + 1]]
    return !before || !after || doc.nodes[line.path[i]].station || (x - before[0]) * (after[1] - y) !== (y - before[1]) * (after[0] - x)
  })
}
const spot = (x: number, y: number) => ({ x: x * 50, y: y * 50 })

function expectSound(doc: MapDoc) {
  for (const l of doc.lines) {
    for (let i = 1; i < l.path.length; i++) {
      expect(l.path[i]).not.toBe(l.path[i - 1])
      expect(isOctilinear(doc.nodes[l.path[i - 1]], doc.nodes[l.path[i]])).toBe(true)
    }
  }
  expect(parseMap(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
}

// Both along 0,0 to 10,0 and up, with b coming from and leaving to somewhere else.
const base = mapOf(
  ['a', 'rail', [[0, 0], [10, 0], [16, -6], [16, -12]]],
  ['b', 'rail', [[0, 4], [4, 0], [10, 0], [16, -6], [22, -6]]]
)

describe('detaching a line', () => {
  it('moves its whole run and leaves the other line alone', () => {
    const doc = detachLine(base, 'b', at(base, 10, 0), spot(11, 1))
    expect(shape(doc, 'a')).toEqual([[0, 0], [10, 0], [16, -6], [16, -12]])
    expect(shape(doc, 'b')).toEqual([[0, 4], [3, 1], [11, 1], [18, -6], [22, -6]])
    expectSound(doc)
  })

  it('leaves the stations on the track with the other line', () => {
    const one = addStation(base, spot(7, 0))
    const two = addStation(one.doc, spot(13, -3))
    const doc = detachLine(two.doc, 'b', at(two.doc, 10, 0), spot(11, 1))
    expect(shape(doc, 'a')).toEqual(shape(two.doc, 'a'))
    expect(shape(doc, 'b')).toEqual([[0, 4], [3, 1], [11, 1], [18, -6], [22, -6]])
    expectSound(doc)
  })

  it('can be pulled by a station on straight track', () => {
    const { doc: one, id } = addStation(base, spot(7, 0))
    const doc = detachLine(one, 'b', id, spot(7, 1))
    expect(shape(doc, 'a')).toEqual(shape(one, 'a'))
    expect(shape(doc, 'b')).toEqual([[0, 4], [3, 1], [9, 1], [16, -6], [22, -6]])
    expect(doc.nodes[id].station).toBeTruthy()
    expectSound(doc)
  })

  it('keeps the stations only it stops at', () => {
    const { doc: one, id } = addStation(base, spot(2, 2))
    const doc = detachLine(one, 'b', at(one, 10, 0), spot(11, 1))
    expect(doc.lines[1].path).toContain(id)
    expectSound(doc)
  })

  it('keeps its own style, and the track order of those that stay', () => {
    const three = mapOf(...['a', 'b', 'c'].map((id): [string, 'brt', [number, number][]] => [id, 'brt', [[0, 0], [10, 0], [10, 10]]]))
    const nodes = three.lines[0].path
    const ordered = setTrackOrder(setSection(three, 'b', nodes, 'express'), nodes, { order: ['c', 'b', 'a'], anchor: 'c' })
    const doc = detachLine(ordered, 'b', at(ordered, 10, 0), spot(12, -2))
    expect(new Set(Object.values(doc.lines[1].sections))).toEqual(new Set(['express']))
    expect(doc.trackOrders).toEqual(ordered.trackOrders)
    expectSound(doc)
  })

  it('works on a loop, wherever it starts', () => {
    const loop = mapOf(['a', 'rail', [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]], ['b', 'rail', [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]])
    for (const [x, y, dx, dy] of [[0, 0, -1, -1], [10, 0, 1, -1], [0, 10, -1, 1]]) {
      const doc = detachLine(loop, 'b', at(loop, x, y), spot(x + dx, y + dy))
      const b = shape(doc, 'b')
      expect(b[0]).toEqual(b[b.length - 1])
      expect(b).toHaveLength(5)
      expect(shape(doc, 'a')).toEqual(shape(loop, 'a'))
      expectSound(doc)
    }
  })

  it('takes its branch along', () => {
    let doc = mapOf(['a', 'rail', [[0, 0], [20, 0]]], ['b', 'rail', [[0, 4], [4, 0], [16, 0], [20, 4]]], ['c', 'rail', [[10, 0], [14, -4], [18, -4]]])
    doc = { ...doc, lines: doc.lines.map(l => l.id === 'c' ? { ...l, branchOf: 'b' } : l) }
    const moved = detachLine(doc, 'b', at(doc, 10, 0), spot(10, 1))
    expect(moved.lines.find(l => l.id === 'c')).toMatchObject({ branchOf: 'b' })
    expect(shape(moved, 'c')[0]).toEqual([10, 1])
    expect(shape(moved, 'a').every(([, y]) => y === 0)).toBe(true)
    expectSound(moved)
  })

  it('stays sound wherever it goes, and joins again when put back', () => {
    const { doc: one } = addStation(base, spot(7, 0))
    for (const start of [[4, 0], [7, 0], [10, 0], [16, -6]]) {
      for (let x = -4; x <= 24; x += 2) {
        for (let y = -14; y <= 8; y += 2) {
          const doc = detachLine(one, 'b', at(one, start[0], start[1]), spot(x, y))
          expectSound(doc)
          expect(shape(doc, 'a')).toEqual(shape(one, 'a'))
        }
      }
    }
    const away = detachLine(base, 'b', at(base, 10, 0), spot(11, 1))
    expect(shape(detachLine(away, 'b', at(away, 11, 1), spot(10, 0)), 'b')).toEqual(shape(base, 'b'))
    expect(deleteNode(away, at(away, 11, 1)).lines).toHaveLength(2)
  })
})
