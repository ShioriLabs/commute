import { describe, expect, it } from 'vitest'
import { addStation, setBadgesAt, setNumber, updateLine, updateStation } from '../model/edit'
import { parseMap } from '../model/file'
import type { MapDoc } from '../model/types'
import { buildScene } from '../scene/build-scene'
import { BRT_BADGE, BRT_MARKER, LABEL } from '../scene/style'
import { textWidth } from '../scene/text'
import { mapOf } from '../test-map'

it('sorts station numbers by line code, whichever line is drawn first', () => {
  const lines = ['14', '9A', '12', '9'].map((code): Parameters<typeof mapOf>[0] => [code, 'brt', [[0, 0], [10, 0], [20, 0]]])
  const base = mapOf(...lines)
  const { doc, id } = addStation(base, { x: 500, y: 0 })
  const numbered = [['14', '6'], ['9A', '2'], ['12', '11'], ['9', '10']].reduce((d, [line, n]) => setNumber(d, line, id, n), doc)
  const texts = buildScene(numbered).shapes.flatMap(s => s.kind === 'text' ? [s.text] : [])
  expect(texts).toContain('9-10 9A-2 12-11 14-6')
})

describe('lining up', () => {
  const base = addStation(mapOf(['2', 'brt', [[0, 0], [10, 0], [20, 0]]]), { x: 500, y: 0 })
  const named = updateStation(setNumber(base.doc, '2', base.id, '22'), base.id, { name: 'Balai Kota', label: 's' })
  const rows = (doc: MapDoc) => buildScene(doc).shapes.flatMap(s => s.kind === 'text' && s.size === LABEL.brt.size ? [{ text: s.text, from: s.at.x, to: s.at.x + textWidth(s.text, 'narrow', s.size) }] : [])
  const edge = BRT_MARKER.outer

  it('gives a single number its own row only when asked', () => {
    expect(rows(named).map(r => r.text)).toEqual(['2-22 Balai Kota'])
    expect(rows(updateStation(named, base.id, { numberAbove: true })).map(r => r.text)).toEqual(['2-22', 'Balai Kota'])
  })

  it('lines rows up with an edge of the dots above and below', () => {
    const doc = updateStation(named, base.id, { numberAbove: true })
    for (const label of ['n', 's'] as const) {
      for (const r of rows(updateStation(doc, base.id, { label, align: 'right' }))) expect(r.to).toBeCloseTo(500 + edge)
      for (const r of rows(updateStation(doc, base.id, { label, align: 'left' }))) expect(r.from).toBeCloseTo(500 - edge)
      for (const r of rows(updateStation(doc, base.id, { label }))) expect((r.from + r.to) / 2).toBeCloseTo(500)
    }
  })

  it('only moves the shorter rows beside a station', () => {
    const doc = updateStation(named, base.id, { numberAbove: true, label: 'e' })
    const [plain, right] = [rows(doc), rows(updateStation(doc, base.id, { align: 'right' }))]
    expect(right[1]).toEqual(plain[1])
    expect(right[0].to).toBeCloseTo(right[1].to)
  })

  it('keeps badges under the same edge', () => {
    const doc = setBadgesAt(updateLine(updateStation(named, base.id, { numberAbove: true, align: 'right' }), '2', { badges: 'none' }), '2', base.id, '6A 6B')
    const pills = buildScene(doc).shapes.flatMap(s => s.kind === 'stroke' && s.width === BRT_BADGE.height ? s.points.map(p => p.x + s.width / 2) : [])
    expect(Math.max(...pills)).toBeCloseTo(500 + edge)
  })

  it('survives saving, and goes back to automatic', () => {
    const doc = updateStation(named, base.id, { numberAbove: true, align: 'right' })
    expect(parseMap(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    expect(updateStation(doc, base.id, { numberAbove: false, align: null }).nodes[base.id].station).toEqual(named.nodes[base.id].station)
  })
})
