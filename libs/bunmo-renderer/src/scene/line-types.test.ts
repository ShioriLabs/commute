import { expect, it } from 'vitest'
import { setSection, updateLine } from '../model/edit'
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
