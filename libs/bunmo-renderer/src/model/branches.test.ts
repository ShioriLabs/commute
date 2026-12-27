import { describe, expect, it } from 'vitest'
import { distanceToSegment } from '../layout/path'
import { buildScene } from '../scene/build-scene'
import { at, mapOf } from '../test-map'
import { joins } from './branches'
import kaohsiung from '../../fixtures/kaohsiung.json'
import newYork from '../../fixtures/new-york-ace.json'
import taichung from '../../fixtures/taichung.json'
import { branchHosts, addStation, deleteLine, deleteNode, drawLine, moveNode, numberStations, restackLine, setBranch, setTrackOrder, updateLine } from './edit'
import { parseMap } from './file'
import type { MapDoc, Point } from './types'

const p = ([x, y]: number[]) => ({ x: x * 50, y: y * 50, station: true })
const branch = (doc: MapDoc, id: string, of: string, points: number[][]) =>
  drawLine(doc, { id, code: 'zz', name: id, color: '#000000', type: 'rail', badges: 'both', branchOf: of }, points.map(p))
const line = (doc: MapDoc, id: string) => doc.lines.find(l => l.id === id)!

/** Citayam and Nambo: a line down to (0,20), and a branch leaving it at (0,10). */
function bogor() {
  let doc = mapOf(['b', 'rail', [[0, 0], [0, 20]]])
  for (const y of [0, 5, 10, 15, 20]) doc = addStation(doc, p([0, y])).doc
  return branch(doc, 'n', 'b', [[0, 10], [4, 14], [10, 14]])
}
const offTrack = (at: Point, points: Point[]) => Math.min(...points.slice(1).map((q, i) => distanceToSegment(at, points[i], q).distance))

describe('branches', () => {
  it('look like their line and share its dot', () => {
    const doc = bogor()
    expect(line(doc, 'n')).toMatchObject({ branchOf: 'b', code: 'b', color: '#EE2733' })
    const { byNode } = buildScene(doc)
    expect(byNode.get(at(doc, 0, 10))!.map(m => m.line.id)).toEqual(['b'])
    expect(byNode.get(at(doc, 10, 14))!.map(m => m.line.id)).toEqual(['n'])
  })

  it('take one row in the line list, and no badge where they split off', () => {
    const doc = bogor()
    const texts = (shown: boolean) => buildScene({ ...doc, sheet: { shown, title: '', subtitle: '' } }).shapes.filter(s => s.kind === 'text' && s.text === 'b').length
    const badges = texts(false)
    expect(texts(true) - badges).toBe(buildScene({ ...deleteLine(doc, 'n'), sheet: { shown: true, title: '', subtitle: '' } }).shapes.filter(s => s.kind === 'text' && s.text === 'b').length
      - buildScene(deleteLine(doc, 'n')).shapes.filter(s => s.kind === 'text' && s.text === 'b').length)
  })

  it('keep only their own track when drawn along the line', () => {
    const doc = branch(mapOf(['b', 'rail', [[0, 0], [0, 20]]]), 'n', 'b', [[0, 2], [0, 10], [4, 14], [10, 14]])
    expect(line(doc, 'n').path[0]).toBe(at(doc, 0, 10))
    expect(branch(doc, 'x', 'b', [[0, 2], [0, 8]]).lines.map(l => l.id)).toEqual(['b', 'n'])
  })

  it('change colour, code and type together', () => {
    const doc = updateLine(bogor(), 'n', { code: 'B', color: '#112233', type: 'brt', name: 'Nambo' })
    expect(line(doc, 'b')).toMatchObject({ code: 'B', color: '#112233', type: 'brt', name: 'b' })
  })

  it('hang off other branches, but stay one level deep', () => {
    const doc = branch(bogor(), 'm', 'n', [[6, 14], [8, 16], [8, 20]])
    expect(line(doc, 'm').branchOf).toBe('b')
    expect(joins(doc, line(doc, 'm'), at(doc, 6, 14))!.id).toBe('n')
  })

  it('carry on when their line goes', () => {
    const doc = deleteLine(branch(bogor(), 'm', 'b', [[6, 14], [8, 16], [8, 20]]), 'b')
    expect(doc.lines.map(l => [l.id, l.branchOf])).toEqual([['n', undefined], ['m', 'n']])
  })

  it('become their own line once they no longer touch', () => {
    expect(line(branch(mapOf(['b', 'rail', [[0, 0], [0, 20]]]), 'n', 'b', [[5, 0], [9, 0]]), 'n').branchOf).toBeUndefined()
  })

  it('stay attached when the junction moves or stops being a station', () => {
    const doc = bogor()
    const junction = at(doc, 0, 10)
    expect(line(moveNode(doc, junction, { x: 0, y: 600 }), 'n').branchOf).toBe('b')
    const plain = deleteNode(doc, junction)
    expect(line(plain, 'n')).toMatchObject({ branchOf: 'b', path: line(doc, 'n').path })
    const [b, n] = buildScene(plain).lines
    expect(offTrack(n.points[0], b.points)).toBeLessThan(0.5)
  })

  it('meet their line where it is drawn beside others', () => {
    let doc = branch(mapOf(['a', 'rail', [[0, 0], [0, 20]]], ['b', 'rail', [[0, 0], [0, 20]]]), 'n', 'b', [[0, 10], [4, 14], [10, 14]])
    doc = setTrackOrder(doc, line(doc, 'b').path, { order: ['b', 'a'], anchor: 'a' })
    const lines = Object.fromEntries(buildScene(doc).lines.map(l => [l.id, l.points]))
    expect(offTrack(lines.n[0], lines.b)).toBeLessThan(0.5)
    expect(Math.abs(lines.n[0].x)).toBeGreaterThan(30)
  })

  it('number only their own stations', () => {
    const doc = numberStations(bogor(), 'n')
    expect(Object.keys(line(doc, 'n').numbers)).toEqual([at(doc, 4, 14), at(doc, 10, 14)])
  })

  it('can be tied and untied by hand, bringing their own branches', () => {
    let doc = mapOf(['b', 'rail', [[0, 0], [0, 20]]], ['n', 'brt', [[0, 10], [4, 14], [10, 14]]])
    doc = branch(doc, 'm', 'n', [[6, 14], [8, 16], [8, 20]])
    doc = setBranch(doc, 'n', 'b')
    expect(doc.lines.map(l => [l.id, l.branchOf, l.type])).toEqual([['b', undefined, 'rail'], ['n', 'b', 'rail'], ['m', 'b', 'rail']])
    expect(line(setBranch(doc, 'm', null), 'm').branchOf).toBeUndefined()
  })

  it('survive saving, and stack with their line', () => {
    const doc = drawLine(bogor(), { id: 'c', code: 'c', name: 'c', color: '#00FF00', type: 'rail', badges: 'both' }, [[-5, 5], [5, 5]].map(p))
    expect(parseMap(JSON.parse(JSON.stringify(doc)))).toEqual(doc)
    expect(restackLine(doc, 'b', 1).lines.map(l => l.id)).toEqual(['c', 'n', 'b'])
    expect(parseMap({ ...doc, lines: doc.lines.map(l => ({ ...l, branchOf: 'gone' })) }).lines.some(l => l.branchOf)).toBe(false)
  })
})

it('offers the lines a line could really be a branch of', () => {
  let offered = 0
  for (const map of [kaohsiung, taichung, newYork].map(parseMap)) {
    for (const line of map.lines) {
      const hosts = map.lines.filter(l => !l.branchOf && l.id !== line.id && setBranch(map, line.id, l.id).lines.some(m => m.id === line.id && m.branchOf === l.id))
      expect(branchHosts(map, line).map(l => l.id)).toEqual(hosts.map(l => l.id))
      offered += hosts.length
    }
  }
  expect(offered).toBeGreaterThan(5)
})

describe('lines that merge', () => {
  /** An express that ends on the bend of a line in the same colour, like 7F and 7. */
  const merging = (color = '#EE2733', station = false) => {
    const doc = mapOf(['7', 'brt', [[-6, -6], [0, 0], [0, 6]]])
    const next = drawLine(doc, { id: '7F', code: '7F', name: '7F', color, type: 'brt', badges: 'none' }, [[0, -10], [0, 0]].map(([x, y]) => ({ x: x * 50, y: y * 50 })))
    return station ? addStation(next, p([0, 0])).doc : next
  }
  /** Whether a white outline covers the line below where the express ends. */
  const cut = (doc: MapDoc) => {
    const { shapes, lines } = buildScene(doc)
    const { points } = lines.find(l => l.id === '7F')!
    const end = points[points.length - 1]
    const near = shapes.filter(s => s.kind === 'stroke' && offTrack(end, s.points) < s.width / 2).map(s => s.color)
    return near.lastIndexOf('#FFFFFF') > near.indexOf('#EE2733')
  }

  it('run into each other without a gap, and stay two lines', () => {
    const doc = merging()
    expect(line(doc, '7F')).toMatchObject({ code: '7F' })
    expect(line(doc, '7F').branchOf).toBeUndefined()
    expect(joins(doc, line(doc, '7F'), at(doc, 0, 0))!.id).toBe('7')
    expect(cut(doc)).toBe(false)
    const [main, express] = ['7', '7F'].map(id => buildScene(doc).lines.find(l => l.id === id)!.points)
    expect(offTrack(express[express.length - 1], main)).toBeLessThan(0.5)
  })

  it('still cut each other where they only cross', () => {
    const doc = drawLine(merging(), { id: 'x', code: 'x', name: 'x', color: '#EE2733', type: 'brt', badges: 'none' }, [[-9, -4], [9, -4]].map(([x, y]) => ({ x: x * 50, y: y * 50 })))
    const whites = (d: MapDoc) => buildScene(d).shapes.filter(s => s.kind === 'stroke' && s.color === '#FFFFFF' && offTrack({ x: 0, y: -200 }, s.points) < 1)
    expect(whites(doc)).toHaveLength(2)
  })

  it('stay apart in another colour, or with a station there', () => {
    expect(cut(merging('#112233'))).toBe(true)
    const stop = merging('#EE2733', true)
    expect(joins(stop, line(stop, '7F'), at(stop, 0, 0))).toBeNull()
  })
  it('leaves loops alone, which have no ends', () => {
    const doc = mapOf(['a', 'brt', [[0, 0], [20, 0]]], ['o', 'brt', [[5, 0], [5, 5], [10, 5], [10, 0], [5, 0]]])
    expect(joins(doc, line(doc, 'o'), at(doc, 5, 0))).toBeNull()
    expect(() => buildScene(doc)).not.toThrow()
  })
})
