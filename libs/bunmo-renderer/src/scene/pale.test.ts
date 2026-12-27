import { describe, expect, it } from 'vitest'
import { addStation, setSection, updateLine } from '../model/edit'
import { LINE_TYPES, type LineType } from '../model/types'
import { mapOf } from '../test-map'
import { buildScene } from './build-scene'
import { edgeOf } from './pale'
import { LINE, PALETTE } from './style'

const colored = (color: string, type: LineType = 'rail') => {
  const doc = updateLine(mapOf(['a', type, [[0, 0], [40, 0]]]), 'a', { color })
  return { ...Object.keys(doc.nodes).reduce((d, id) => addStation(d, doc.nodes[id]).doc, doc), sheet: { shown: true, title: '', subtitle: '' } }
}

it('only edges colours too pale to see on white', () => {
  for (const color of [...PALETTE, '#FDCB1C', '#000000']) expect(edgeOf(color)).toBeNull()
  expect(edgeOf('#FFFFFF')).toBe('#939393')
  expect(edgeOf('#ffff33')).toMatch(/^#[0-9A-F]{6}$/)
})

describe.each(LINE_TYPES)('a white %s line', (type) => {
  const edge = edgeOf('#FFFFFF')!
  const doc = colored('#FFFFFF', type)

  it('is as wide as any other line, with its colour inside', () => {
    const track = buildScene(doc).shapes.filter(s => s.kind === 'stroke' && s.points.length > 1 && s.points.some(p => p.x > 900)).slice(0, 3)
    expect(track.map(s => s.color)).toEqual(['#FFFFFF', edge, '#FFFFFF'])
    expect(track[1]).toMatchObject({ width: LINE[type].width })
  })

  it('still shows where it is express, planned or labelled beside the track', () => {
    const count = (d: typeof doc) => buildScene({ ...d, sheet: { ...d.sheet, shown: false } }).shapes.filter(s => s.color === edge).length
    expect(count(setSection(doc, 'a', doc.lines[0].path, 'express'))).toBeGreaterThan(count(doc))
    expect(count(updateLine(doc, 'a', { beside: true }))).toBeGreaterThan(count(updateLine(doc, 'a', { beside: false })))
    const planned = buildScene(setSection(doc, 'a', doc.lines[0].path, 'planned')).shapes
    expect(planned.some(s => s.kind === 'stroke' && s.color.toLowerCase() === '#ececec')).toBe(true)
  })
})

it('edges a line and its branches in one go', () => {
  const base = mapOf(['a', 'rail', [[0, 0], [10, 0], [20, 0]]], ['b', 'rail', [[10, 0], [10, 10]]])
  const doc = { ...base, lines: base.lines.map(l => ({ ...l, code: 'a', color: '#FFFF33', ...l.id === 'b' && { branchOf: 'a' } })) }
  const colors = buildScene(doc).shapes.filter(s => s.kind === 'stroke').map(s => s.color)
  expect(colors.lastIndexOf(edgeOf('#FFFF33')!)).toBeLessThan(colors.indexOf('#FFFF33'))
})
