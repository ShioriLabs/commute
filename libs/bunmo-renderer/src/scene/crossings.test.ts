import { describe, expect, it } from 'vitest'
import { addLink, addStation, drawLine, setSkips } from '../model/edit'
import type { MapDoc } from '../model/types'
import { at, mapOf } from '../test-map'
import { findCrossings } from './crossings'
import { layoutMap } from './geometry'

const crossings = (doc: MapDoc) => findCrossings(doc, layoutMap(doc)).map(c => [c.line, c.node])
const CROSS = mapOf(['1', 'brt', [[0, 0], [20, 0]]], ['2', 'brt', [[10, -10], [10, 10]]])

describe('lines crossing dots', () => {
  it('finds a line that passes a station without stopping', () => {
    const { doc, id } = addStation(CROSS, { x: 500, y: 0 })
    expect(crossings(setSkips(doc, '2', id, true))).toEqual([['2', id]])
  })

  it('is fine with lines that share one dot', () => {
    const { doc, id } = addStation(CROSS, { x: 500, y: 0 })
    expect(layoutMap(doc).markers.filter(m => m.node === id)).toHaveLength(1)
    expect(crossings(doc)).toEqual([])
  })

  it('is fine with a line that crosses between stations', () => {
    expect(crossings(addStation(CROSS, { x: 400, y: 0 }).doc)).toEqual([])
  })

  it('is fine with a line that passes in its own lane', () => {
    const doc = addStation(mapOf(['1', 'brt', [[0, 0], [20, 0]]], ['2', 'brt', [[0, 0], [20, 0]]], ['A', 'rail', [[0, 0], [20, 0]]]), { x: 500, y: 0 })
    expect(crossings(setSkips(doc.doc, '2', doc.id, true))).toEqual([])
    expect(crossings(setSkips(doc.doc, 'A', doc.id, true))).toEqual([])
  })

  it('counts linked stations as one place', () => {
    const one = addStation(CROSS, { x: 500, y: 0 })
    const two = addStation(one.doc, { x: 500, y: 100 })
    const doc = setSkips(two.doc, '2', one.id, true)
    expect(crossings(doc)).toEqual([['2', one.id]])
    expect(crossings(addLink(doc, one.id, two.id))).toEqual([])
  })

  it('leaves a branch and its own line alone', () => {
    const { doc } = addStation(CROSS, { x: 250, y: 0 })
    const branched = drawLine(doc, { id: '1b', code: '1', name: 'Branch', color: '#EE2733', type: 'brt', badges: 'both', branchOf: '1' }, [{ x: 250, y: 0 }, { x: 250, y: 500 }])
    expect(crossings(setSkips(branched, '1b', at(branched, 5, 0), true))).toEqual([])
  })
})
