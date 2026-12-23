import { expect, it } from 'vitest'
import { addStation, setNumber } from '../model/edit'
import { buildScene } from '../scene/build-scene'
import { mapOf } from '../test-map'

it('sorts station numbers by line code, whichever line is drawn first', () => {
  const lines = ['14', '9A', '12', '9'].map((code): Parameters<typeof mapOf>[0] => [code, 'brt', [[0, 0], [10, 0], [20, 0]]])
  const base = mapOf(...lines)
  const { doc, id } = addStation(base, { x: 500, y: 0 })
  const numbered = [['14', '6'], ['9A', '2'], ['12', '11'], ['9', '10']].reduce((d, [line, n]) => setNumber(d, line, id, n), doc)
  const texts = buildScene(numbered).shapes.flatMap(s => s.kind === 'text' ? [s.text] : [])
  expect(texts).toContain('9-10 9A-2 12-11 14-6')
})
