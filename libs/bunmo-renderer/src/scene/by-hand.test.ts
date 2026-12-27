import { expect, it } from 'vitest'
import { createObstacles } from '../layout/obstacles'
import { addStation, normalized, setNumber, updateLine, updateStation } from '../model/edit'
import { parseMap } from '../model/file'
import type { Line, MapDoc } from '../model/types'
import { mapOf } from '../test-map'
import { buildScene } from './build-scene'
import { areaOutline } from './decor'
import { layoutMap, placeBadges } from './geometry'

const base = addStation(mapOf(['2', 'brt', [[0, 0], [10, 0], [20, 10]]], ['3', 'brt', [[0, 0], [10, 0], [20, 10]]]), { x: 0, y: 0 })
const doc = updateStation(setNumber(setNumber(base.doc, '2', base.id, '1'), '3', base.id, '7'), base.id, { name: 'Senen', label: 's' })
const withLine = (change: Partial<Line>): MapDoc => ({ ...doc, lines: doc.lines.map(l => l.id === '2' ? { ...l, ...change } : l) })
const withStation = (change: object): MapDoc => ({ ...doc, nodes: { ...doc.nodes, [base.id]: { ...doc.nodes[base.id], station: { ...doc.nodes[base.id].station!, ...change } } } })
const texts = (d: MapDoc) => buildScene(d).shapes.flatMap(s => s.kind === 'text' ? [s] : [])

it('keeps everything placed by hand in the file', () => {
  const all: MapDoc = {
    ...withStation({ nudge: { x: 5, y: -3 }, numberAbove: false }),
    lines: withLine({ badgeSpots: { [base.id]: [{ x: -90, y: 20 }] }, codes: [{ x: 300, y: 40, text: '2 2A', turn: 30 }] }).lines,
    areas: [{ id: 'a', kind: 'park', points: [{ x: 0, y: 200 }, { x: 300, y: 200 }, { x: 300, y: 400 }], width: 40, radius: 12 }],
    texts: [{ id: 't', x: 0, y: 500, text: 'Monas', style: 'place', turn: 0, size: 31, color: '#573514', font: 'italic' }]
  }
  const bend = Object.values(all.nodes).find(n => n.x === 500)!
  all.nodes = { ...all.nodes, [bend.id]: { ...bend, curve: 200 } }
  expect(parseMap(JSON.parse(JSON.stringify(all)))).toEqual(all)
  expect(normalized(all)).toEqual(all)
})

it('moves a name by its nudge, until another side is chosen', () => {
  const at = (d: MapDoc) => texts(d).find(t => t.text === 'Senen')!.at
  const nudged = withStation({ nudge: { x: 12, y: 7 } })
  expect(at(nudged)).toEqual({ x: at(doc).x + 12, y: at(doc).y + 7 })
  expect(updateStation(nudged, base.id, { name: 'Senen' })).toEqual(nudged)
  expect(updateStation(nudged, base.id, { label: 'n' }).nodes[base.id].station).not.toHaveProperty('nudge')
})

it('can lead a name with several numbers', () => {
  expect(texts(doc).map(t => t.text)).toContain('2-1 3-7')
  const led = withStation({ numberAbove: false })
  expect(texts(led).map(t => t.text)).toContain('2-1 3-7 Senen')
  expect(updateStation(led, base.id, { closed: false })).toEqual(led)
})

it('puts badges and codes exactly where they were placed', () => {
  const placed = withLine({ badges: 'start', badgeSpots: { [base.id]: [{ x: -90, y: 20 }] }, codes: [{ x: 300, y: 40, text: '2 2A', turn: 0 }] })
  expect(placeBadges(placed, layoutMap(placed), createObstacles()).find(b => b.code === '2')!.at).toEqual({ x: -90, y: 20 })
  expect(texts(placed).filter(t => t.text === '2 2A')).toHaveLength(1)
  expect(texts(updateLine(withLine({ codes: [] }), '2', { beside: true })).some(t => t.text === '2' && t.halo)).toBe(false)
})

it('keeps badge spots at plain ends, and drops those off the line', () => {
  const end = doc.lines[0].path[doc.lines[0].path.length - 1]
  expect(doc.nodes[end].station).toBeUndefined()
  const kept = withLine({ badgeSpots: { [end]: [{ x: 90, y: 20 }] } })
  expect(normalized(kept)).toEqual(kept)
  const away = addStation(doc, { x: 0, y: 900 })
  const lines = away.doc.lines.map(l => ({ ...l, badgeSpots: { [away.id]: [{ x: 90, y: 20 }] } }))
  expect(normalized({ ...away.doc, lines }).lines[0]).not.toHaveProperty('badgeSpots')
})

it('bends track and corners by their own radius', () => {
  const bend = Object.values(doc.nodes).find(n => n.x === 500)!
  const reach = (curve?: number) => {
    const { points } = layoutMap({ ...doc, nodes: { ...doc.nodes, [bend.id]: { ...bend, ...curve && { curve } } } }).lines[0]
    return Math.min(...points.map(p => Math.hypot(p.x - bend.x, p.y - bend.y)))
  }
  expect(reach(300)).toBeGreaterThan(reach())
  const points = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 400 }]
  const gap = (radius: number) => Math.min(...areaOutline({ id: 'a', kind: 'park', points, width: 40, radius }).map(p => Math.hypot(p.x - 400, p.y)))
  expect(gap(100)).toBeGreaterThan(gap(10))
})

it('leaves a corner sharp where an outline doubles back', () => {
  const points = [{ x: 0, y: 0 }, { x: 0, y: 400 }, { x: 0, y: 300 }, { x: 400, y: 300 }]
  for (const p of [...areaOutline({ id: 'a', kind: 'water', points, width: 40 }), ...areaOutline({ id: 'r', kind: 'river', points, width: 40 })]) {
    expect(p.x).toBeGreaterThanOrEqual(-1e-6)
    expect(p.x).toBeLessThanOrEqual(400)
    expect(p.y).toBeGreaterThanOrEqual(-1e-6)
    expect(p.y).toBeLessThanOrEqual(400)
  }
})
