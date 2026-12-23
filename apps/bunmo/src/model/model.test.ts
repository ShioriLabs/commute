import { describe, expect, it } from 'vitest'
import { at, mapOf } from '../test-map'
import { addLink, addStation, deleteLine, deleteNode, drawLine, isOctilinear, moveNode, numberStations, setTrackOrder, stationsAlong } from './edit'
import { parseMap } from './file'
import { begin, commit, redo, undo } from './history'
import { emptyMap, type MapDoc } from './types'

function expectSound(doc: MapDoc) {
  for (const l of doc.lines) {
    for (let i = 1; i < l.path.length; i++) {
      expect(l.path[i]).not.toBe(l.path[i - 1])
      expect(isOctilinear(doc.nodes[l.path[i - 1]], doc.nodes[l.path[i]])).toBe(true)
    }
  }
  expect(parseMap(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
}

describe('drawing', () => {
  it('bends an off-angle segment to 45/90', () => {
    const doc = mapOf(['a', 'rail', [[0, 0], [10, 4]]])
    expect(doc.lines[0].path).toHaveLength(3)
    expectSound(doc)
  })

  it('shares track when one line is drawn along part of another', () => {
    const doc = mapOf(['a', 'rail', [[0, 0], [20, 0]]], ['b', 'rail', [[5, 5], [5, 0], [15, 0], [15, 5]]])
    expect(doc.lines[0].path).toEqual([at(doc, 0, 0), at(doc, 5, 0), at(doc, 15, 0), at(doc, 20, 0)])
    expectSound(doc)
  })

  it('drops the joints again when the other line goes', () => {
    const doc = mapOf(['a', 'rail', [[0, 0], [20, 0]]], ['b', 'rail', [[5, 5], [5, 0], [15, 0], [15, 5]]])
    expect(deleteLine(doc, 'b').lines[0].path).toHaveLength(2)
  })
})

describe('stations', () => {
  it('goes on every line sharing the track', () => {
    const base = mapOf(['a', 'rail', [[0, 0], [20, 0]]], ['b', 'rail', [[0, 0], [20, 0]]])
    const { doc, id } = addStation(base, { x: 500, y: 0 })
    expect(doc.lines.every(l => l.path.includes(id))).toBe(true)
    expect(numberStations(doc, 'a').lines[0].numbers).toEqual({ [id]: '01' })
    const gone = deleteNode(doc, id)
    expect(gone.lines.every(l => l.path.length === 2)).toBe(true)
  })

  it('takes its links with it', () => {
    const one = addStation(mapOf(['a', 'rail', [[0, 0], [20, 0]]]), { x: 100, y: 0 })
    const two = addStation(one.doc, { x: 500, y: 0 })
    const linked = addLink(two.doc, one.id, two.id)
    expect(addLink(linked, two.id, one.id).links).toHaveLength(1)
    expect(deleteNode(linked, one.id).links).toHaveLength(0)
  })
})

describe('stations before lines', () => {
  const loose = [[0, 0], [250, 0], [500, 0], [500, 500]].reduce((doc, [x, y]) => addStation(doc, { x, y }).doc, emptyMap())
  const line = { id: 'a', code: 'A', name: 'A', color: '#EE2733', type: 'rail', badges: 'both' } as const

  it('keeps stations no line reaches', () => {
    expect(Object.keys(loose.nodes)).toHaveLength(4)
    expectSound(loose)
    expect(deleteNode(loose, at(loose, 5, 0)).nodes).not.toHaveProperty(at(loose, 5, 0))
  })

  it('connects every station the line runs over, and only those', () => {
    const doc = drawLine(loose, line, [{ x: 0, y: 0, station: true }, { x: 500, y: 0, station: true }])
    expect(doc.lines[0].path).toEqual([at(doc, 0, 0), at(doc, 5, 0), at(doc, 10, 0)])
    expect(stationsAlong(loose, [{ x: 0, y: 0 }, { x: 500, y: 0 }])).toEqual(doc.lines[0].path)
    expect(doc.nodes[at(doc, 10, 10)].station).toBeTruthy()
    expectSound(doc)
  })

  it('leaves the stations when their line is deleted', () => {
    const doc = drawLine(loose, line, [{ x: 0, y: 0 }, { x: 500, y: 0 }])
    expect(Object.keys(deleteLine(doc, 'a').nodes)).toHaveLength(4)
  })

  it('moves labels off the track, but only as a station is connected', () => {
    const across = drawLine(loose, line, [{ x: 0, y: 0 }, { x: 500, y: 0 }])
    expect(across.nodes[at(across, 5, 0)].station!.label).toBe('n')
    const down = drawLine(loose, line, [{ x: 500, y: 0 }, { x: 500, y: 500 }])
    expect(down.nodes[at(down, 10, 0)].station!.label).toBe('e')
    const slope = drawLine(emptyMap(), line, [{ x: 0, y: 500 }, { x: 250, y: 250, station: true }, { x: 500, y: 0 }])
    expect(slope.nodes[at(slope, 5, 5)].station!.label).toBe('se')
    const again = drawLine(across, { ...line, id: 'b' }, [{ x: 250, y: -500 }, { x: 250, y: 500 }])
    expect(again.nodes[at(again, 5, 0)].station!.label).toBe('n')
  })
})

describe('moving', () => {
  it('slides the neighbouring bends and keeps the shape', () => {
    const doc = mapOf(['a', 'rail', [[0, 0], [10, 0], [16, 6]]])
    const moved = moveNode(doc, at(doc, 16, 6), { x: 900, y: 300 })
    expect(moved.lines[0].path).toHaveLength(3)
    expect(at(moved, 12, 0)).toBeTruthy()
    expectSound(moved)
  })

  it('stays 45/90 wherever a shared station goes', () => {
    const base = mapOf(['a', 'rail', [[0, 0], [10, 0], [10, 10]]], ['b', 'brt', [[0, 5], [5, 0], [10, 0], [10, 10]]])
    const { doc, id } = addStation(base, { x: 500, y: 250 })
    for (const [x, y] of [[700, 300], [500, 0], [-200, 850], [0, 0], [250, 0]]) expectSound(moveNode(doc, id, { x, y }))
  })
})

it('keeps a hand-set track order when a station splits the track', () => {
  const doc = mapOf(['a', 'brt', [[0, 0], [20, 0]]], ['b', 'brt', [[0, 0], [20, 0]]])
  const ordered = setTrackOrder(doc, doc.lines[0].path, { order: ['b', 'a'], anchor: 'b' })
  const { doc: split, id } = addStation(ordered, { x: 500, y: 0 })
  expect(Object.keys(split.trackOrders)).toHaveLength(2)
  expect(Object.keys(deleteNode(split, id).trackOrders)).toHaveLength(1)
})

it('rejects files that are not maps', () => {
  const doc = mapOf(['a', 'rail', [[0, 0], [20, 0]]])
  for (const bad of [null, [], {}, { ...doc, version: 9 }, { ...doc, nodes: {} }, { ...doc, lines: [{ ...doc.lines[0], color: 'red' }] }]) {
    expect(() => parseMap(bad)).toThrow()
  }
})

it('undoes and redoes', () => {
  let h = commit(commit(begin(1), 2), 3)
  h = undo(undo(h))
  expect(h.present).toBe(1)
  expect(redo(h).present).toBe(2)
  expect(commit(redo(h), 9).future).toEqual([])
})
