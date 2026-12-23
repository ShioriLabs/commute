import { describe, expect, it } from 'vitest'
import { dukuhAtas } from '../examples/dukuh-atas'
import { addStation, updateStation } from '../model/edit'
import { parseMap } from '../model/file'
import { emptyMap, type MapDoc } from '../model/types'
import { at, mapOf } from '../test-map'
import { buildScene } from './build-scene'

const shown = (doc: MapDoc, title = ''): MapDoc => ({ ...doc, sheet: { shown: true, title, subtitle: '' } })
/** What the sheet adds to the map. */
const sheetTexts = (doc: MapDoc) =>
  buildScene(shown(doc)).shapes.slice(buildScene(doc).shapes.length).flatMap(s => s.kind === 'text' ? [s.text] : [])

describe('title and legend', () => {
  it('stays off for new maps, older files and empty maps', () => {
    expect(parseMap({ ...dukuhAtas(), sheet: undefined }).sheet).toEqual({ shown: false, title: '', subtitle: '' })
    expect(buildScene(shown(emptyMap())).shapes).toEqual([])
  })

  it('survives saving', () => {
    const doc = shown(dukuhAtas(), 'Jakarta')
    expect(parseMap(JSON.parse(JSON.stringify(doc))).sheet).toEqual(doc.sheet)
  })

  it('explains only what the map uses', () => {
    const plain = sheetTexts(mapOf(['A', 'rail', [[0, 0], [10, 0]]]))
    expect(plain).toEqual(expect.arrayContaining(['Untitled map', 'Rail', 'A']))
    for (const absent of ['Bus', 'Legend', 'Planned', 'Interchange']) expect(plain).not.toContain(absent)
    expect(sheetTexts(dukuhAtas())).toEqual(expect.arrayContaining(['Bus', 'Planned', 'Express section', 'Interchange', 'Stops this way only', 'Park']))
  })

  it('lists a line drawn in two parts once', () => {
    const doc = mapOf(['A', 'rail', [[0, 0], [10, 0]]], ['B', 'rail', [[0, 5], [10, 5]]])
    const twins = { ...doc, lines: doc.lines.map(l => ({ ...l, code: 'A', name: 'Main' })) }
    expect(sheetTexts(twins).filter(t => t === 'Main')).toHaveLength(1)
  })

  it('keeps clear of the map and inside the page, however narrow', () => {
    for (const doc of [dukuhAtas(), mapOf(['1', 'brt', [[0, 0], [0, 4]]])]) {
      const map = buildScene(doc)
      const { page, shapes } = buildScene(shown(doc, 'A very long title for a very small map, just to see what gives'))
      expect(page!.minY).toBeLessThan(map.bounds!.minY)
      expect(page!.maxY).toBeGreaterThan(map.bounds!.maxY)
      const alone = buildScene({ ...shown(doc), nodes: doc.nodes }).page!
      expect(alone.maxX - alone.minX).toBeCloseTo(page!.maxX - page!.minX)
      for (const s of shapes.slice(map.shapes.length)) {
        if (s.kind === 'text') expect(s.at.x).toBeGreaterThan(page!.minX)
      }
    }
  })
})

it('crosses out a closed station, and explains it', () => {
  const { doc } = addStation(mapOf(['a', 'rail', [[0, 0], [10, 0], [10, 10]]]), { x: 500, y: 0 })
  const id = at(doc, 10, 0)
  const closed = updateStation({ ...doc, sheet: { ...doc.sheet, shown: true } }, id, { closed: true })
  const texts = (d: MapDoc) => buildScene(d).shapes.flatMap(s => s.kind === 'text' ? [s.text] : [])
  expect(buildScene(closed).markers.filter(m => m.closed).map(m => m.node)).toEqual([id])
  expect(texts(closed)).toContain('Closed station')
  const open = updateStation(closed, id, { closed: false })
  expect(texts(open)).not.toContain('Closed station')
  expect(open.nodes[id].station).not.toHaveProperty('closed')
  expect(updateStation(closed, id, { name: 'X' }).nodes[id].station!.closed).toBe(true)
  expect(parseMap(JSON.parse(JSON.stringify(closed))).nodes[id].station!.closed).toBe(true)
})
