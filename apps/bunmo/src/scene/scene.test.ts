import { describe, expect, it } from 'vitest'
import { buildBuffers } from '../gl/buffers'
import { addLink, addStation, setNumber, setSkips } from '../model/edit'
import { emptyMap } from '../model/types'
import { mapOf } from '../test-map'
import { buildScene } from './build-scene'
import { hitTest } from './hit-test'
import { INK, LINE } from './style'
import { layoutText, textWidth } from './text'

const CROSS = mapOf(['A', 'rail', [[0, 0], [20, 0]]], ['1', 'brt', [[10, -10], [10, 10]]], ['B', 'rail', [[5, -10], [5, 10]]])

describe('drawing order', () => {
  it('puts BRT under rail and each outline right under its own line', () => {
    const strokes = buildScene(CROSS).shapes.filter(s => s.kind === 'stroke').slice(0, 6)
    expect(strokes.map(s => s.width)).toEqual([LINE.brt.outline, LINE.brt.width, LINE.rail.outline, LINE.rail.width, LINE.rail.outline, LINE.rail.width])
  })

  it('keeps the order in the draw batches', () => {
    const { shapes } = buildScene(CROSS)
    const { batches, text } = buildBuffers(shapes)
    expect(batches.filter(b => b.kind === 'text').reduce((n, b) => n + b.count, 0)).toBe(text.count)
    for (let i = 1; i < batches.length; i++) expect(batches[i].kind).not.toBe(batches[i - 1].kind)
  })
})

describe('markers', () => {
  it('shows both numbers where two rail lines cross at a station', () => {
    const { doc, id } = addStation(CROSS, { x: 250, y: 0 })
    const numbered = setNumber(setNumber(doc, 'A', id, '01'), 'B', id, '07')
    const { markers, shapes } = buildScene(numbered)
    expect(markers).toHaveLength(2)
    expect(Math.hypot(markers[0].at.x - markers[1].at.x, markers[0].at.y - markers[1].at.y)).toBeGreaterThan(34)
    expect(shapes.filter(s => s.kind === 'text').map(s => s.text)).toEqual(expect.arrayContaining(['01', '07']))
  })

  it('leaves out lines that skip the station', () => {
    const { doc, id } = addStation(CROSS, { x: 250, y: 0 })
    expect(buildScene(setSkips(doc, 'B', id, true)).markers.map(m => m.line.id)).toEqual(['A'])
  })

  it('leads a BRT label with its number', () => {
    const { doc, id } = addStation(CROSS, { x: 500, y: 250 })
    const texts = buildScene(setNumber(doc, '1', id, '9')).shapes.filter(s => s.kind === 'text').map(s => s.text)
    expect(texts).toContain('1-9 Station 1')
  })

  it('draws a black bar for a link', () => {
    const one = addStation(CROSS, { x: 250, y: 250 })
    const two = addStation(one.doc, { x: 500, y: 250 })
    const scene = buildScene(addLink(two.doc, one.id, two.id))
    expect(scene.links).toHaveLength(1)
    expect(scene.shapes.some(s => s.kind === 'stroke' && s.color === INK)).toBe(true)
  })
})

it('shows a station without a line as one dot, with its name, and finds it', () => {
  const { doc, id } = addStation(emptyMap(), { x: 100, y: 100 })
  const scene = buildScene(doc)
  expect(scene.shapes.map(s => s.kind)).toEqual(['disc', 'text'])
  expect(hitTest(doc, scene, { x: 104, y: 100 }, 0)).toEqual({ kind: 'node', id })
})

describe('hit testing', () => {
  const { doc, id } = addStation(CROSS, { x: 250, y: 250 })
  const scene = buildScene(doc)
  it('prefers stations, then the line on top, then nothing', () => {
    expect(hitTest(doc, scene, { x: 252, y: 251 }, 4)).toEqual({ kind: 'node', id })
    expect(hitTest(doc, scene, { x: 250, y: 0 }, 4)).toMatchObject({ kind: 'line', id: 'B' })
    expect(hitTest(doc, scene, { x: 500, y: 0 }, 4)).toMatchObject({ kind: 'line', id: 'A' })
    expect(hitTest(doc, scene, { x: 900, y: 400 }, 4)).toBeNull()
  })
})

it('shows characters the font lacks as [] instead of dropping them', () => {
  expect(textWidth('漢', 'narrow', 40)).toBe(textWidth('[]', 'narrow', 40))
  expect(layoutText('Šć é', 'narrow', 40).glyphs).toHaveLength(3)
})

it('draws an empty map without complaint', () => {
  const scene = buildScene(mapOf())
  expect(scene.shapes).toEqual([])
  expect(scene.bounds).toBeNull()
})
