import { describe, expect, it } from 'vitest'
import { dukuhAtas } from '../examples/dukuh-atas'
import { parseMap } from '../model/file'
import { emptyMap, type MapDoc } from '../model/types'
import { mapOf } from '../test-map'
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
    for (const absent of ['BRT', 'Legend', 'Planned', 'Interchange']) expect(plain).not.toContain(absent)
    expect(sheetTexts(dukuhAtas())).toEqual(expect.arrayContaining(['BRT', 'Planned', 'Express section', 'Interchange', 'Stops this way only', 'Park']))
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
