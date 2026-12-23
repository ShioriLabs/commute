import { describe, expect, it } from 'vitest'
import { dukuhAtas } from '../examples/dukuh-atas'
import { buildBuffers } from '../gl/buffers'
import { placeLabels } from '../layout/place-labels'
import { buildScene } from '../scene/build-scene'
import { hitTest } from '../scene/hit-test'
import { at, mapOf } from '../test-map'
import { addArea, addCorner, addIcon, addText, boxBetween, closeOutline, deleteCorner, deleteDecor, moveCorner, moveDecor, straighten } from './decor'
import { addStation, deleteLine, updateStation } from './edit'
import { parseMap } from './file'
import { emptyMap, type MapDoc } from './types'

const square = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }, { x: 0, y: 400 }]

describe('areas', () => {
  it('closes an outline on the 45 degree grid', () => {
    expect(closeOutline([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }])).toHaveLength(4)
    // Already straight back to the start: no bend, and the corner in the middle of a side goes.
    expect(closeOutline([{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }])).toEqual([{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }])
    expect(straighten([{ x: 0, y: 0 }, { x: 100, y: 0 }], false)).toHaveLength(2)
  })

  it('keeps a connection box a box, and never flattens it', () => {
    const { doc, id } = addArea(emptyMap(), { kind: 'connection', points: boxBetween({ x: 0, y: 0 }, { x: 200, y: 100 }) })
    expect(moveCorner(doc, id, 2, { x: 300, y: 250 }).areas[0].points).toEqual(boxBetween({ x: 0, y: 0 }, { x: 300, y: 250 }))
    expect(moveCorner(doc, id, 2, { x: 0, y: 250 })).toBe(doc)
  })

  it('adds and deletes corners, then the area when too few are left', () => {
    const { doc, id } = addArea(emptyMap(), { kind: 'water', points: square.slice(0, 3) })
    const more = addCorner(doc, id, 2, { x: 100, y: 300 })
    expect(more.areas[0].points).toHaveLength(4)
    expect(deleteCorner(more, id, 3)).toEqual(doc)
    expect(deleteCorner(doc, id, 0).areas).toHaveLength(0)
  })

  it('keeps a ring closed while its corners move and go', () => {
    const { doc, id } = addArea(emptyMap(), { kind: 'border', points: [...square, square[0]] })
    const points = (d: MapDoc) => d.areas[0].points
    const moved = points(moveCorner(doc, id, 0, { x: -50, y: 0 }))
    expect([moved[0], moved[4]]).toEqual([{ x: -50, y: 0 }, { x: -50, y: 0 }])
    const less = deleteCorner(doc, id, 4)
    expect(points(less)).toEqual([square[1], square[2], square[3], square[1]])
    expect(deleteCorner(less, id, 1).areas).toHaveLength(0)
    expect(parseMap(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    const scene = buildScene(doc)
    expect(hitTest(doc, scene, { x: 200, y: 5 }, 0)).toEqual({ kind: 'area', id })
    expect(hitTest(doc, scene, { x: 200, y: 200 }, 0)).toBeNull()
  })

  it('is hit inside only, below everything else', () => {
    const dent = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 600 }, { x: 300, y: 200 }, { x: 0, y: 600 }]
    const { doc, id } = addArea(mapOf(['a', 'rail', [[0, 2], [12, 2]]]), { kind: 'park', points: dent })
    const scene = buildScene(doc)
    expect(hitTest(doc, scene, { x: 300, y: 170 }, 0)).toEqual({ kind: 'area', id })
    expect(hitTest(doc, scene, { x: 300, y: 400 }, 0)).toBeNull()
    expect(hitTest(doc, scene, { x: 300, y: 100 }, 0)).toMatchObject({ kind: 'line' })
  })

  it('fills dented shapes with exactly their own surface', () => {
    const dent = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 600 }, { x: 300, y: 200 }, { x: 0, y: 600 }]
    const hole = [{ x: 50, y: 50 }, { x: 150, y: 50 }, { x: 150, y: 150 }, { x: 50, y: 150 }]
    const { shapes } = buildBuffers([{ kind: 'fill', points: dent, holes: [hole], radius: 0, color: '#000000' }])
    let surface = 0
    for (let i = 0; i < shapes.count; i++) {
      if (shapes.radii[i * 8] >= 0) continue
      const [ax, ay, bx, by, cx, cy] = shapes.quad.subarray(i * 8, i * 8 + 6)
      surface += Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2
    }
    expect(surface).toBeCloseTo(600 * 600 - 600 * 400 / 2 - 100 * 100)
  })
})

describe('text and icons', () => {
  it('can be moved, clicked and deleted', () => {
    const text = addText(emptyMap(), { x: 100, y: 100 }, 'district', 'Kota\nTua')
    const { doc, id } = addIcon(text.doc, { x: 100, y: 400 }, 'museum')
    const moved = moveDecor(moveDecor(doc, { kind: 'text', id: text.id }, { x: 50, y: 0 }), { kind: 'icon', id }, { x: 0, y: 25 })
    expect(moved.texts[0]).toMatchObject({ x: 150, y: 100, text: 'Kota\nTua' })
    const scene = buildScene(moved)
    expect(hitTest(moved, scene, { x: 125, y: 440 }, 0)).toEqual({ kind: 'icon', id })
    expect(hitTest(moved, scene, { x: 150, y: 70 }, 0)).toEqual({ kind: 'text', id: text.id })
    // Drawing tools reach through them.
    expect(hitTest(moved, scene, { x: 125, y: 440 }, 0, false)).toBeNull()
    expect(deleteDecor(moved, { kind: 'icon', id }).icons).toHaveLength(0)
  })

  it('makes names step aside', () => {
    const line = addStation(mapOf(['a', 'brt', [[0, 0], [0, 20]]]), { x: 0, y: 500 }).doc
    const id = at(line, 0, 10)
    const side = (doc: MapDoc) => placeLabels(doc).nodes[id].station!.label
    expect(side(line)).toBe('e')
    expect(side(addIcon(line, { x: 75, y: 500 }, 'bus').doc)).toBe('w')
  })
})

describe('files', () => {
  it('keeps areas, text and icons, and opens files without them', () => {
    const doc = dukuhAtas()
    expect(parseMap(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    const { areas, texts, icons, ...old } = doc
    expect([areas.length, texts.length, icons.length]).toEqual([4, 4, 2])
    expect(parseMap(old)).toMatchObject({ areas: [], texts: [], icons: [] })
    expect(() => parseMap({ ...doc, icons: [{ id: 'x', x: 0, y: 0, icon: 'ufo' }] })).toThrow('icon 1')
    expect(() => parseMap({ ...doc, areas: [{ id: 'x', kind: 'water', points: [{ x: 0, y: 0 }] }] })).toThrow('area 1')
  })

  it('leaves them alone when lines change', () => {
    const doc = dukuhAtas()
    const next = updateStation(deleteLine(doc, 'k1'), Object.keys(doc.nodes)[0], { name: 'x' })
    expect([next.areas, next.texts, next.icons]).toEqual([doc.areas, doc.texts, doc.icons])
  })
})
