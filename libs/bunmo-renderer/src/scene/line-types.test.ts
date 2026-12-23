import { describe, expect, it } from 'vitest'
import { addStation, setSection, updateLine } from '../model/edit'
import type { LineType, MapDoc } from '../model/types'
import { mapOf } from '../test-map'
import { buildScene } from './build-scene'
import { HIGHSPEED } from './style'

const core = (doc: Parameters<typeof buildScene>[0]) => buildScene(doc).shapes.filter(s => s.color === HIGHSPEED.color).length

it('draws dashes inside high-speed track, except where it is planned', () => {
  const doc = mapOf(['a', 'highspeed', [[0, 0], [20, 0]]])
  expect(core(doc)).toBeGreaterThan(10)
  expect(core(updateLine(doc, 'a', { type: 'local' }))).toBe(0)
  expect(core(setSection(doc, 'a', doc.lines[0].path, 'planned'))).toBe(0)
})

it('draws every train over BRT, in the order they are listed', () => {
  const doc = mapOf(['local', 'local', [[0, 0], [20, 0]]], ['bus', 'brt', [[10, -5], [10, 5]]], ['fast', 'highspeed', [[5, -5], [5, 5]]])
  const colored = { ...doc, lines: doc.lines.map((l, i) => ({ ...l, color: `#00000${i + 1}` })) }
  const order = buildScene(colored).shapes.flatMap(s => s.kind === 'stroke' && s.color.startsWith('#00000') ? [s.color] : [])
  expect([...new Set(order)]).toEqual(['#000002', '#000001', '#000003'])
})

describe('buses', () => {
  const texts = (doc: MapDoc) => buildScene({ ...doc, sheet: { shown: true, title: '', subtitle: '' } }).shapes.flatMap(s => s.kind === 'text' ? [s.text] : [])
  const network = (a: LineType, b: LineType) => {
    const doc = mapOf(['1', a, [[0, 0], [10, 0], [20, 0]]], ['1A', b, [[0, 0], [10, 0], [10, 10]]], ['R', 'rail', [[10, -10], [10, 0]]])
    return Object.keys(doc.nodes).reduce((d, id) => addStation(d, doc.nodes[id]).doc, doc)
  }

  it('are drawn just like BRT', () => {
    expect(buildScene(network('bus', 'bus')).shapes).toEqual(buildScene(network('brt', 'brt')).shapes)
    expect(buildScene(network('brt', 'bus')).shapes).toEqual(buildScene(network('brt', 'brt')).shapes)
  })

  it('share one part of the legend with BRT', () => {
    const both = texts(network('brt', 'bus'))
    expect(both).toEqual(expect.arrayContaining(['Bus', 'BRT station or bus stop']))
    expect(both.filter(t => t === 'Bus')).toHaveLength(1)
    const only = texts(network('bus', 'bus'))
    expect(only).toEqual(expect.arrayContaining(['Bus', 'Bus stop']))
    expect(texts(network('brt', 'brt'))).toEqual(expect.arrayContaining(['Bus', 'BRT station']))
  })
})
