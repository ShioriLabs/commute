import { describe, expect, it } from 'vitest'
import { dukuhAtas } from '../examples/dukuh-atas'
import { addStation, updateStation } from '../model/edit'
import { parseMap } from '../model/file'
import { emptyMap, type MapDoc } from '../model/types'
import { at, mapOf } from '../test-map'
import { buildScene } from './build-scene'
import { PLANNED } from './style'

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

  it('grows with a large map, and only then', () => {
    const size = (across: number) => {
      const doc = mapOf(['A', 'rail', [[0, 0], [across, 0]]], ['B', 'rail', [[0, 0], [0, across]]])
      const own = buildScene(shown(doc, 'Title')).shapes.slice(buildScene(doc).shapes.length)
      const sizes = own.flatMap(s => s.kind === 'text' && ['Title', 'Rail station'].includes(s.text) ? [s.size] : [])
      const dot = Math.max(...own.flatMap(s => s.kind === 'disc' ? [s.radius] : []))
      return [...sizes, dot]
    }
    const [small, large] = [size(100), size(440)]
    expect(size(90)[1]).toBeCloseTo(small[1])
    for (const i of small.keys()) expect(large[i] / small[i]).toBeCloseTo(4, 0)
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

it('shows a station that is not open yet through the running track, and explains it', () => {
  const { doc } = addStation(mapOf(['a', 'rail', [[0, 0], [10, 0], [10, 10]]]), { x: 250, y: 0 })
  const id = at(doc, 5, 0)
  const planned = updateStation({ ...doc, sheet: { ...doc.sheet, shown: true } }, id, { name: 'Later', planned: true, closed: true })
  const { shapes, markers } = buildScene(planned)
  expect(markers.filter(m => m.planned).map(m => m.node)).toEqual([id])
  const here = shapes.flatMap((s, i) => s.kind === 'disc' && s.at.x === 250 && s.at.y === 0 ? [{ i, color: s.color }] : [])
  expect(here).toHaveLength(2)
  for (const { i, color } of here) {
    expect(color).toHaveLength(9)
    expect(i).toBeGreaterThan(shapes.findIndex(s => s.kind === 'stroke' && s.color === '#EE2733'))
  }
  expect(shapes.find(s => s.kind === 'text' && s.text === 'Later')!.color).toBe(PLANNED.text)
  const texts = (d: MapDoc) => buildScene(d).shapes.flatMap(s => s.kind === 'text' ? [s.text] : [])
  expect(texts(planned)).toContain('Station not open yet')
  expect(texts(planned)).not.toContain('Closed station')
  expect(parseMap(JSON.parse(JSON.stringify(planned))).nodes[id].station!.planned).toBe(true)
  const open = updateStation(planned, id, { planned: false, closed: false })
  expect(open.nodes[id].station).not.toHaveProperty('planned')
  expect(texts(open)).not.toContain('Station not open yet')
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
