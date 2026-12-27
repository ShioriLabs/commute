import { describe, expect, it } from 'vitest'
import { at, mapOf } from '../test-map'
import { addLink, addStation, deleteLine, deleteNode, drawLine, isOctilinear, moveNode, numberStations, setOneWay, setSection, setTrackOrder, stationsAlong, stretchAround, updateLine, updateStation } from './edit'
import { parseMap } from './file'
import { emptyMap, segmentKey, type MapDoc } from './types'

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

describe('track styles', () => {
  const styles = (doc: MapDoc, id = 'a') => {
    const l = doc.lines.find(m => m.id === id)!
    return l.path.slice(1).map((n, i) => l.sections[segmentKey(l.path[i], n)] ?? 'normal')
  }
  const base = mapOf(['a', 'brt', [[0, 0], [20, 0], [30, 10]]])
  const one = addStation(base, { x: 250, y: 0 })
  const two = addStation(one.doc, { x: 750, y: 0 })
  const express = setSection(two.doc, 'a', [one.id, two.id], 'express')

  it('covers the stretch between stops, bends included', () => {
    expect(styles(express)).toEqual(['normal', 'express', 'normal', 'normal'])
    expect(stretchAround(express, express.lines[0], [at(express, 20, 0), at(express, 30, 10)])).toEqual([two.id, at(express, 20, 0), at(express, 30, 10)])
    expectSound(express)
  })

  it('survives being split and joined again', () => {
    const split = addStation(express, { x: 500, y: 0 })
    expect(styles(split.doc)).toEqual(['normal', 'express', 'express', 'normal', 'normal'])
    expect(styles(deleteNode(split.doc, split.id))).toEqual(styles(express))
  })

  it('keeps a joint where the style changes, until it stops changing', () => {
    const joint = deleteNode(express, one.id)
    expect(styles(joint)).toEqual(styles(express))
    expect(joint.nodes[one.id].station).toBeUndefined()
    expect(styles(setSection(joint, 'a', joint.lines[0].path, null))).toEqual(['normal', 'normal', 'normal'])
  })

  it('follows dragged stations through new bends', () => {
    const moved = moveNode(express, two.id, { x: 700, y: 200 })
    expectSound(moved)
    const path = moved.lines[0].path
    const between = styles(moved).slice(path.indexOf(one.id), path.indexOf(two.id))
    expect(between.length).toBeGreaterThan(1)
    expect(new Set(between)).toEqual(new Set(['express']))
  })

  it('only changes its own line, and drops express when a line becomes rail', () => {
    const shared = drawLine(express, { id: 'b', code: 'B', name: 'B', color: '#EE2733', type: 'brt', badges: 'both' }, [{ x: 0, y: 0 }, { x: 1000, y: 0 }])
    expect(new Set(styles(shared, 'b'))).toEqual(new Set(['normal']))
    expect(styles(shared)).toEqual(styles(express))
    expect(updateLine(setOneWay(express, 'a', one.id, 'back'), 'a', { type: 'rail' }).lines[0]).toMatchObject({ sections: {}, oneWay: {} })
  })
})

it('opens maps from before the format was written down, without adding anything to the picture', () => {
  const now = mapOf(['a', 'brt', [[0, 0], [20, 0]]])
  const { id, code, name, color, type, path, numbers, skips, badges } = now.lines[0]
  const doc = parseMap({ ...now, version: 1, lines: [{ id, code, name, color, type, path, numbers, skips, badges }] })
  expect(doc).toMatchObject({ version: 0, lines: [{ sections: {}, oneWay: {}, beside: false, besideText: '' }] })
})

it('rejects files that are not maps', () => {
  const doc = mapOf(['a', 'rail', [[0, 0], [20, 0]]])
  for (const bad of [null, [], {}, { ...doc, version: 9 }, { ...doc, nodes: {} }, { ...doc, lines: [{ ...doc.lines[0], color: 'red' }] }]) {
    expect(() => parseMap(bad)).toThrow()
  }
})

describe('IDs in the app', () => {
  const base = mapOf(['a', 'rail', [[0, 0], [20, 0]]])
  const one = addStation(base, { x: 200, y: 0 })
  const two = addStation(one.doc, { x: 600, y: 0 })
  const refs = (doc: MapDoc) => Object.values(doc.nodes).flatMap(n => n.station?.ref ?? [])

  it('survive a move, a split and a saved file', () => {
    let doc = updateStation(two.doc, one.id, { ref: 'GR-SWAN' })
    doc = moveNode(doc, one.id, { x: 200, y: 100 })
    doc = addStation(doc, { x: 400, y: 0 }).doc
    expect(doc.nodes[one.id].station!.ref).toBe('GR-SWAN')
    expectSound(doc)
  })

  it('are dropped when emptied', () => {
    const doc = updateStation(updateStation(two.doc, one.id, { ref: 'x' }), one.id, { ref: '' })
    expect(doc).toEqual(two.doc)
    expect(doc.nodes[one.id].station).not.toHaveProperty('ref')
  })

  it('outlive a merge, whichever station had one', () => {
    for (const id of [one.id, two.id]) {
      expect(refs(moveNode(updateStation(two.doc, id, { ref: 'x' }), one.id, { x: 600, y: 0 }))).toEqual(['x'])
    }
    const both = updateStation(updateStation(two.doc, one.id, { ref: 'x' }), two.id, { ref: 'y' })
    expect(refs(moveNode(both, one.id, { x: 600, y: 0 }))).toHaveLength(1)
  })
})

describe('track a line runs back over', () => {
  const places = (doc: MapDoc) => doc.lines[0].path.map(id => [doc.nodes[id].x / 50, doc.nodes[id].y / 50])
  const row = (...stations: number[]) => stations.reduce((doc, x) => addStation(doc, { x: x * 50, y: 0 }).doc, mapOf(['a', 'rail', [[0, 0], [20, 0]]]))

  it('goes when a station is dragged past others', () => {
    const doc = row(4, 8, 12)
    expect(places(moveNode(doc, at(doc, 4, 0), { x: 500, y: 0 }))).toEqual([[0, 0], [8, 0], [10, 0], [12, 0], [20, 0]])
    expect(places(moveNode(doc, at(doc, 4, 0), { x: 800, y: 0 }))).toEqual([[0, 0], [8, 0], [12, 0], [16, 0], [20, 0]])
    expect(places(moveNode(doc, at(doc, 12, 0), { x: 100, y: 0 }))).toEqual([[0, 0], [2, 0], [4, 0], [8, 0], [20, 0]])
  })

  it('goes when a station is dragged past the end', () => {
    const doc = row(4, 8, 20)
    const moved = moveNode(doc, at(doc, 8, 0), { x: 1200, y: 0 })
    expect(places(moved)).toEqual([[0, 0], [4, 0], [20, 0], [24, 0]])
    expectSound(moved)
  })

  it('is mended in saved maps', () => {
    const doc = row(4, 8)
    const [a, b, c, d] = doc.lines[0].path
    const saved = { ...doc, lines: [{ ...doc.lines[0], path: [a, b, c, b, c, b, c, d] }] }
    expect(parseMap(saved).lines[0].path).toEqual([a, b, c, d])
  })

  it('goes when a loop runs on past where it closes', () => {
    const loop = mapOf(['a', 'rail', [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]])
    const [first, second] = loop.lines[0].path
    const saved = { ...loop, lines: [{ ...loop.lines[0], path: [...loop.lines[0].path, second] }] }
    expect(parseMap(saved).lines[0].path).toEqual(loop.lines[0].path)
    expect(loop.lines[0].path.at(-1)).toBe(first)
  })

  it('stays where the line reverses and goes on elsewhere, or ends in a loop', () => {
    const reversing = mapOf(['a', 'rail', [[0, 0], [10, 0], [10, 5], [10, 0], [20, 0]]])
    expect(places(reversing)).toEqual([[0, 0], [10, 0], [10, 5], [10, 0], [20, 0]])
    const lollipop = mapOf(['a', 'rail', [[0, 0], [10, 0], [15, 5], [20, 0], [15, -5], [10, 0], [0, 0]]])
    expect(places(lollipop)).toHaveLength(7)
  })
})
