import { describe, expect, it } from 'vitest'
import { addLink, addStation, drawLine, updateStation } from '../model/edit'
import { emptyMap, type LabelSide, type LineType, type MapDoc } from '../model/types'
import { at } from '../test-map'
import { createObstacles } from '../layout/obstacles'
import { buildScene } from './build-scene'
import { layoutMap, placeBadges } from './geometry'

/** Lines ending together at a station named "Terminus", coming in from the left. */
function terminus(type: LineType, codes: string[], label: LabelSide): MapDoc {
  let doc = addStation(emptyMap(), { x: 1000, y: 0 }).doc
  for (const code of codes) doc = drawLine(doc, { id: `l${code}`, code, name: code, color: '#EE2733', type, badges: 'end' }, [{ x: 0, y: 0 }, { x: 1000, y: 0 }])
  return updateStation(doc, at(doc, 20, 0), { name: 'Terminus', label })
}

function look(doc: MapDoc, codes: string[]) {
  const scene = buildScene(doc)
  const { rect } = scene.labels.find(l => l.node === at(doc, 20, 0))!
  const names = scene.shapes.flatMap(s => s.kind === 'text' && !s.halo ? [s] : [])
  // The last one is the badge: markers are drawn before, and codes beside the track have a halo.
  const spots = codes.map(code => names.findLast(t => t.text === code)!.at)
  return { rect, spots, right: rect.at.x + rect.width / 2, left: rect.at.x - rect.width / 2, bottom: rect.at.y + rect.height / 2, top: rect.at.y - rect.height / 2 }
}

describe('badges', () => {
  it('gives a loop one badge, outside it at the first station', () => {
    const corners = [[0, 0], [1000, 0], [1000, 1000], [0, 1000], [0, 0]].map(([x, y]) => ({ x, y }))
    const draw = (points: typeof corners, badges: 'both' | 'none') => {
      const doc = addStation(drawLine(emptyMap(), { id: 'l', code: '7', name: '', color: '#EE2733', type: 'brt', badges }, points), { x: 500, y: 0 }).doc
      return placeBadges(doc, layoutMap(doc), createObstacles())
    }
    for (const points of [corners, corners.toReversed()]) {
      const all = draw(points, 'both')
      expect(all).toHaveLength(1)
      expect(all[0].at.x).toBeCloseTo(500)
      expect(all[0].at.y).toBeLessThan(0)
    }
    expect(draw(corners, 'none')).toEqual([])
  })

  it('puts a rail badge after the name', () => {
    const { spots: [badge], right, rect } = look(terminus('rail', ['A'], 'e'), ['A'])
    expect(badge.x).toBeGreaterThan(right)
    expect(badge.x).toBeLessThan(right + 100)
    expect(Math.abs(badge.y - rect.at.y)).toBeLessThan(30)
  })

  it('puts it over a name that stands above the station', () => {
    const { spots: [badge], top } = look(terminus('rail', ['A'], 'n'), ['A'])
    expect(badge.y).toBeLessThan(top)
  })

  it('sets BRT badges in a row under the name, in order, from its edge', () => {
    const { spots, bottom, left } = look(terminus('brt', ['10', '9', '2A'], 'e'), ['2A', '9', '10'])
    expect(spots[0].x).toBeLessThan(spots[1].x)
    expect(spots[1].x).toBeLessThan(spots[2].x)
    expect(new Set(spots.map(s => s.y)).size).toBe(1)
    expect(spots[0].y).toBeGreaterThan(bottom)
    expect(spots[0].x - left).toBeLessThan(43)
  })

  it('breaks four of them into two rows', () => {
    const { spots } = look(terminus('brt', ['1', '2', '3', '4'], 'e'), ['1', '2', '3', '4'])
    expect(new Set(spots.map(s => s.y)).size).toBe(2)
  })

  it('starts another row past the end of the track after four', () => {
    let doc = emptyMap()
    const codes = ['1', '2', '3', '4', '5', '6']
    for (const code of codes) doc = drawLine(doc, { id: `l${code}`, code, name: code, color: '#EE2733', type: 'brt', badges: 'end' }, [{ x: 0, y: 0 }, { x: 0, y: 1000 }])
    const names = buildScene(doc).shapes.flatMap(s => s.kind === 'text' && !s.halo && codes.includes(s.text) ? [s.at] : [])
    const rows = Map.groupBy(names, p => Math.round(p.y))
    expect([...rows.values()].map(r => r.length).sort()).toEqual([2, 4])
    expect(Math.min(...rows.keys())).toBeGreaterThan(1000)
  })

  it('goes to the name of a linked station when its own has none', () => {
    let doc = terminus('brt', ['1'], 'e')
    const end = at(doc, 20, 0)
    const other = addStation(updateStation(doc, end, { name: '' }), { x: 1000, y: 100 })
    doc = addLink(updateStation(other.doc, other.id, { name: 'Terminus', label: 'e' }), end, other.id)
    const { rect } = buildScene(doc).labels.find(l => l.node === other.id)!
    const badge = buildScene(doc).shapes.findLast(s => s.kind === 'text' && !s.halo && s.text === '1')
    expect(badge?.kind === 'text' && Math.abs(badge.at.y - rect.at.y)).toBeLessThan(80)
  })

  it('looks for another spot when something is there', () => {
    const doc = terminus('rail', ['A'], 'e')
    const { spots: [badge] } = look(doc, ['A'])
    const blocked = { ...doc, icons: [{ id: 'i', x: badge.x, y: badge.y, icon: 'bus' as const }] }
    const { spots: [moved] } = look(blocked, ['A'])
    expect(Math.hypot(moved.x - badge.x, moved.y - badge.y)).toBeGreaterThan(60)
  })
})
