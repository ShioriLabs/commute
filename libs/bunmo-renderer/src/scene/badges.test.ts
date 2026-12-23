import { describe, expect, it } from 'vitest'
import { addLink, addStation, drawLine, setBadgesAt, setSection, setSkips, updateStation } from '../model/edit'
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

  it('replaces the badge at a terminus with the codes given there', () => {
    const doc = terminus('brt', ['2'], 'e')
    const codes = (d: MapDoc) => placeBadges(d, layoutMap(d), createObstacles()).map(b => b.code)
    expect(codes(doc)).toEqual(['2'])
    const both = setBadgesAt(doc, 'l2', at(doc, 20, 0), '2 2A')
    expect(codes(both)).toEqual(['2', '2A'])
    expect(codes(setBadgesAt(both, 'l2', at(doc, 20, 0), ' '))).toEqual(['2'])
  })

  it('goes with the name of a station along the way, clear of the track', () => {
    for (const label of ['n', 'e'] as const) {
      const start = addStation(terminus('brt', ['3'], 'e'), { x: 500, y: 0 })
      const doc = setBadgesAt(updateStation(start.doc, start.id, { name: 'Halfway', label }), 'l3', start.id, '3F 3H')
      const scene = buildScene(doc)
      const { rect } = scene.labels.find(l => l.node === start.id)!
      const spots = ['3F', '3H'].map(code => scene.shapes.find(s => s.kind === 'text' && !s.halo && s.text === code)).flatMap(s => s?.kind === 'text' ? [s.at] : [])
      expect(spots).toHaveLength(2)
      for (const spot of spots) {
        expect(Math.abs(spot.y)).toBeGreaterThan(20)
        expect(Math.hypot(spot.x - rect.at.x, spot.y - rect.at.y)).toBeLessThan(150)
      }
      const skipped = setSkips(doc, 'l3', start.id, true)
      expect(placeBadges(skipped, layoutMap(skipped), createObstacles()).map(b => b.code)).toEqual(['3'])
    }
  })

  it('goes to the far end of a slanted name when the station has no room', () => {
    for (const [label, way] of [['slant-n', -1], ['slant-s', 1]] as const) {
      const start = addStation(terminus('brt', ['3'], 'e'), { x: 500, y: 0 })
      let doc = setBadgesAt(updateStation(start.doc, start.id, { name: 'Halfway', label }), 'l3', start.id, '3H')
      doc = drawLine(doc, { id: 'x', code: '', name: '', color: '#2A4FA5', type: 'brt', badges: 'none' }, [{ x: 0, y: -50 * way }, { x: 1000, y: -50 * way }])
      const { rect } = buildScene(doc).labels.find(l => l.node === start.id)!
      const badge = buildScene(doc).shapes.find(s => s.kind === 'text' && !s.halo && s.text === '3H')
      const at = badge?.kind === 'text' ? badge.at : { x: 0, y: 0 }
      expect((at.y - rect.at.y) * way).toBeGreaterThan(0)
      expect(Math.hypot(at.x - rect.at.x, at.y - rect.at.y)).toBeLessThan(rect.width / 2 + 90)
    }
  })

  it('sits on planned track rather than leave its name, but never on other track', () => {
    const spot = (doc: MapDoc) => {
      const badge = buildScene(doc).shapes.findLast(s => s.kind === 'text' && !s.halo && s.text === '2')
      return badge?.kind === 'text' ? badge.at : null
    }
    const doc = terminus('brt', ['2'], 'n')
    let solid = doc
    let planned = doc
    for (const y of [50, -50, -100, -150]) {
      solid = drawLine(solid, { id: `p${y}`, code: '', name: '', color: '#2A4FA5', type: 'brt', badges: 'none' }, [{ x: 0, y }, { x: 2000, y }])
      planned = drawLine(planned, { id: `p${y}`, code: '', name: '', color: '#2A4FA5', type: 'brt', badges: 'none' }, [{ x: 0, y }, { x: 2000, y }])
      planned = setSection(planned, `p${y}`, planned.lines.at(-1)!.path, 'planned')
    }
    expect(spot(planned)).toEqual(spot(doc))
    expect(spot(solid)).not.toEqual(spot(doc))
  })

  it('looks for another spot when something is there', () => {
    const doc = terminus('rail', ['A'], 'e')
    const { spots: [badge] } = look(doc, ['A'])
    const blocked = { ...doc, icons: [{ id: 'i', x: badge.x, y: badge.y, icon: 'bus' as const }] }
    const { spots: [moved] } = look(blocked, ['A'])
    expect(Math.hypot(moved.x - badge.x, moved.y - badge.y)).toBeGreaterThan(60)
  })

  it('goes over track by its station rather than far past the name', () => {
    // Track on every side of the end, too close together for a badge.
    let doc = terminus('rail', ['A'], 'e')
    for (let i = 1; i <= 40; i++) {
      const y = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 50
      doc = drawLine(doc, { id: `x${i}`, code: '', name: '', color: '#2E9E57', type: 'rail', badges: 'none' }, [{ x: 0, y }, { x: 2000, y }])
    }
    const { spots: [badge] } = look(doc, ['A'])
    expect(Math.abs(badge.x - 1000)).toBeLessThan(60)
    expect(Math.abs(badge.y)).toBeGreaterThan(40)
    expect(Math.abs(badge.y)).toBeLessThan(120)
  })

  it('sets two lines side by side over the dots when the name has no room around it', () => {
    let doc = terminus('rail', ['A'], 'e')
    doc = drawLine(doc, { id: 'lB', code: 'B', name: 'B', color: '#2E9E57', type: 'rail', badges: 'end' }, [{ x: 0, y: 50 }, { x: 1000, y: 50 }])
    doc = addStation(doc, { x: 1000, y: 50 }).doc
    doc = addLink(updateStation(doc, at(doc, 20, 1), { name: '' }), at(doc, 20, 0), at(doc, 20, 1))
    for (const [i, y] of [-50, 100].entries()) {
      doc = drawLine(doc, { id: `x${i}`, code: '', name: '', color: '#999999', type: 'rail', badges: 'none' }, [{ x: 1100, y }, { x: 3000, y }])
    }
    const { spots: [a, b] } = look(doc, ['A', 'B'])
    expect(a.y).toBe(b.y)
    expect(a.y < -40 || a.y > 90).toBe(true)
    expect(Math.max(a.x, b.x)).toBeLessThan(1030)
  })
})
