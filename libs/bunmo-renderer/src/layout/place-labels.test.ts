import { describe, expect, it } from 'vitest'
import { dukuhAtas, stressMap } from '../examples/dukuh-atas'
import { addStation, moveNode, setNumber, unpinLabels, updateStation } from '../model/edit'
import type { LabelSide, MapDoc } from '../model/types'
import { buildScene } from '../scene/build-scene'
import { addTrack } from '../scene/geometry'
import { at, mapOf } from '../test-map'
import { createObstacles } from './obstacles'
import { placeLabels } from './place-labels'

/** How many names sit on track, markers or each other. */
function clashes(doc: MapDoc): number {
  const scene = buildScene(doc)
  const obstacles = createObstacles()
  addTrack(obstacles, scene, doc)
  for (const { node, rect } of scene.labels) obstacles.rect(rect, `name:${node}`)
  return scene.labels.filter(({ node, rect }) => obstacles.cost(rect, new Set([`name:${node}`, `station:${node}`])) > 0).length
}

const side = (doc: MapDoc, id: string) => doc.nodes[id].station!.label

function row(names: string[], gap: number): MapDoc {
  let doc = mapOf(['a', 'rail', [[0, 0], [names.length * gap, 0]]])
  names.forEach((name, i) => {
    const added = addStation(doc, { x: i * gap * 50, y: 0 })
    doc = added.doc
    doc.nodes[added.id].station!.name = name
  })
  return doc
}

describe('automatic labels', () => {
  it('keeps names beside upright track and off level track', () => {
    const down = placeLabels(addStation(mapOf(['a', 'brt', [[0, 0], [0, 20]]]), { x: 0, y: 500 }).doc)
    expect(side(down, at(down, 0, 10))).toBe('e')
    const across = placeLabels(row(['One', 'Two', 'Three'], 10))
    expect(Object.values(across.nodes).filter(n => n.station).map(n => n.station!.label)).toEqual(['n', 'n', 'n'])
  })

  it('slants a tight row, all the same way', () => {
    const doc = placeLabels(row(['Kranji', 'Bekasi', 'Bekasi Timur', 'Tambun', 'Cibitung', 'Metland Telagamurni', 'Cikarang'], 2))
    expect(clashes(doc)).toBe(0)
    expect(new Set(Object.values(doc.nodes).filter(n => n.station).map(n => n.station!.label))).toEqual(new Set(['slant-n']))
  })

  it('finds the free corner where two lines cross', () => {
    let doc = mapOf(['a', 'rail', [[0, 10], [20, 10]]], ['b', 'rail', [[10, 0], [10, 20]]])
    for (const p of [[500, 500], [100, 500], [900, 500], [500, 100], [500, 900]]) doc = addStation(doc, { x: p[0], y: p[1] }).doc
    expect(['ne', 'se', 'nw', 'sw']).toContain(side(placeLabels(doc), at(doc, 10, 10)))
  })

  it('clears lines that pass without stopping', () => {
    const ids = ['a', 'b', 'c', 'd']
    const drawn = mapOf(...ids.map((id): [string, 'brt', [number, number][]] => [id, 'brt', [[0, 0], [10, 0], [20, 0]]]))
    const { doc: stop, id } = addStation(drawn, { x: 500, y: 0 })
    for (const side of ['n', 's', 'slant-n', 'slant-s'] as const) {
      const named = updateStation(stop, id, { name: 'Halte', label: side })
      const rect = (doc: MapDoc) => buildScene(doc).labels.find(l => l.node === id)!.rect.at
      for (const only of ids) {
        const doc = { ...named, lines: named.lines.map(l => l.id === only ? l : { ...l, skips: [id] }) }
        expect(rect(doc).y).toBeCloseTo(rect(named).y)
      }
    }
  })

  describe('where every plain side is taken', () => {
    /** A halte on a level line, with an upright line either side and a level one below. */
    const boxed = (west: number, east: number, name: string, number?: string) => {
      const added = addStation(mapOf(
        ['2', 'brt', [[-20, 0], [20, 0]]],
        ['a', 'brt', [[west, -20], [west, 20]]],
        ['b', 'brt', [[east, -20], [east, 20]]],
        ['c', 'brt', [[-20, 2], [20, 2]]]
      ), { x: 0, y: 0 })
      const doc = updateStation(added.doc, added.id, { name })
      return { id: added.id, doc: number ? setNumber(doc, '2', added.id, number) : doc }
    }

    it('lines the name up with an edge, until there is room again', () => {
      const { doc, id } = boxed(-6, 1, 'Balai Kota')
      const placed = placeLabels(doc)
      expect(placed.nodes[id].station).toMatchObject({ align: 'right', pinned: false })
      expect(clashes(placed)).toBe(0)
      const roomy = placeLabels({ ...placed, lines: placed.lines.slice(0, 1) }).nodes[id].station!
      expect(roomy.align).toBeUndefined()
    })

    it('gives a number its own row', () => {
      const { doc, id } = boxed(-4, 2, 'Balai Kota', '22')
      const placed = placeLabels(doc)
      expect(placed.nodes[id].station!.numberAbove).toBe(true)
      expect(clashes(placed)).toBe(0)
    })

    it('leaves names set by hand alone', () => {
      const { doc, id } = boxed(-4, 2, 'Balai Kota', '22')
      const byHand = updateStation(doc, id, { align: 'left' })
      expect(placeLabels(byHand)).toBe(byHand)
    })
  })

  it('asks a neighbour to move when that frees the only clear spot', () => {
    // Track all round the long name but for the east, where the other name starts out.
    let doc = mapOf(
      ['a', 'brt', [[0, -20], [0, 20]]],
      ['b', 'brt', [[-3, -20], [-3, 20]]],
      ['c', 'brt', [[0.5, -0.5], [6, -0.5]]],
      ['d', 'brt', [[0.5, 0.5], [6, 0.5]]],
      ['e', 'brt', [[7, -20], [7, 20]]]
    )
    const add = (x: number, y: number, name: string, label: LabelSide) => {
      const added = addStation(doc, { x: x * 50, y: y * 50 })
      doc = added.doc
      Object.assign(doc.nodes[added.id].station!, { name, label })
      return added.id
    }
    const [left, right] = [add(0, 0, 'Harmoni Baru', 'w'), add(7, 0, 'Kota Tua Raya', 'w')]
    const placed = placeLabels(doc)
    expect(clashes(placed)).toBe(0)
    expect(placeLabels(placed)).toBe(placed)
    expect(side(placed, left)).toBe('e')
    expect(side(placed, right)).not.toBe('w')
  })

  it('moves whole columns over rather than letting names zigzag', () => {
    // The last column has a wall to its east. Each gap fits one long name, or a long and a short one.
    let doc = mapOf(['a', 'brt', [[0, 0], [0, 20]]], ['b', 'brt', [[6, 0], [6, 20]]], ['c', 'brt', [[12, 0], [12, 20]]], ['wall', 'rail', [[13, 0], [13, 20]]])
    const column = (x: number, long: string, short: string, every: number) => Array.from({ length: 12 }, (_, i) => {
      const added = addStation(doc, { x: x * 50, y: (i + 4) * 50 })
      doc = added.doc
      Object.assign(doc.nodes[added.id].station!, { name: i % every ? long : short, label: 'e' })
      return added.id
    })
    const columns = [column(0, 'Zhongqing Road', 'Daya', 3), column(6, 'Chongde Market', 'Shanxi', 2), column(12, 'Beitun Junction', 'Wayao', 3)]
    const placed = placeLabels(doc)
    expect(clashes(placed)).toBe(0)
    for (const ids of columns) expect(new Set(ids.map(id => side(placed, id)))).toEqual(new Set(['w']))
  })

  it('never moves a pinned label', () => {
    const doc = row(['One', 'Two'], 10)
    const id = at(doc, 0, 0)
    const pinned = updateStation(doc, id, { label: 'e' })
    expect(side(placeLabels(pinned), id)).toBe('e')
    expect(side(placeLabels(unpinLabels(pinned, [id])), id)).not.toBe('e')
    const example = dukuhAtas()
    expect(placeLabels(example)).toBe(example)
  })

  it('settles: a second run changes nothing', () => {
    for (const doc of [row(['Kranji', 'Bekasi', 'Bekasi Timur', 'Tambun'], 2), unpinLabels(dukuhAtas()), stressMap(8, 12)]) {
      const once = placeLabels(doc)
      expect(placeLabels(once)).toBe(once)
      expect(placeLabels(structuredClone(doc))).toEqual(once)
    }
  })

  it('leaves far away names alone when something moves', () => {
    const doc = placeLabels(row(['One', 'Two', 'Three', 'Four'], 10))
    const moved = placeLabels(moveNode(doc, at(doc, 0, 0), { x: 0, y: 400 }))
    for (const x of [20, 30]) expect(side(moved, at(moved, x, 0))).toBe(side(doc, at(doc, x, 0)))
  })

  it('beats every fixed side on a crowded map', () => {
    const doc = stressMap(8, 12)
    const placed = clashes(placeLabels(doc))
    const fixed = (label: LabelSide) => clashes({
      ...doc,
      nodes: Object.fromEntries(Object.entries(doc.nodes).map(([id, n]) => [id, n.station ? { ...n, station: { ...n.station, label } } : n]))
    })
    const best = Math.min(...(['n', 'ne', 'e', 'se', 's', 'slant-n'] as const).map(fixed))
    console.log('clashes', placed, 'best fixed', best, 'of', Object.values(doc.nodes).filter(n => n.station).length)
    expect(placed).toBeLessThan(best / 1.5)
  })
})
