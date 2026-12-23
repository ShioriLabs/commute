import { describe, expect, it } from 'vitest'
import { buildBuffers } from '../gl/buffers'
import { cutAtNodes, dashes } from '../layout/sections'
import { addLink, addStation, drawLine, moveNode, setBesideAt, setNumber, setOneWay, setSection, setSkips, updateLine, updateStation } from '../model/edit'
import { emptyMap } from '../model/types'
import { createObstacles } from '../layout/obstacles'
import { mapOf, type Spec } from '../test-map'
import { buildScene } from './build-scene'
import { labelRows } from '../layout/labels'
import { layoutMap, placeBadges } from './geometry'
import { hitTest } from './hit-test'
import { ARROW_MARKER, INK, LINE, LINK_WIDTH, PLANNED } from './style'
import { layoutText, textWidth } from './text'

const CROSS = mapOf(['A', 'rail', [[0, 0], [20, 0]]], ['1', 'brt', [[10, -10], [10, 10]]], ['B', 'rail', [[5, -10], [5, 10]]])

describe('drawing order', () => {
  it('puts BRT under rail and each outline right under its own line', () => {
    const strokes = buildScene(CROSS).shapes.filter(s => s.kind === 'stroke').slice(0, 6)
    expect(strokes.map(s => s.width)).toEqual([LINE.brt.outline, LINE.brt.width, LINE.rail.outline, LINE.rail.width, LINE.rail.outline, LINE.rail.width])
  })

  it('keeps the order in the draw batches', () => {
    const { shapes } = buildScene(CROSS)
    const { batches, text } = buildBuffers(shapes)
    expect(batches.filter(b => b.kind === 'text').reduce((n, b) => n + b.count, 0)).toBe(text.count)
    for (let i = 1; i < batches.length; i++) expect(batches[i].kind).not.toBe(batches[i - 1].kind)
  })
})

describe('markers', () => {
  it('keeps a working station on the crossing and moves the planned one aside', () => {
    const { doc, id } = addStation(CROSS, { x: 250, y: 0 })
    const planned = setSection(doc, 'B', doc.lines.find(l => l.id === 'B')!.path, 'planned')
    const at = Object.fromEntries(buildScene(planned).markers.filter(m => m.node === id).map(m => [m.line.id, m.at]))
    expect(at.A).toEqual({ x: 250, y: 0 })
    expect([at.B.x, Math.abs(at.B.y)]).toEqual([250, 40])
  })

  it('shrinks long numbers to stay inside the ring', () => {
    const { doc, id } = addStation(CROSS, { x: 500, y: 0 })
    const text = buildScene(setNumber(doc, 'A', id, '3300')).shapes.find(s => s.kind === 'text' && s.text === '3300')
    expect(text?.kind === 'text' && textWidth(text.text, text.font, text.size)).toBeCloseTo(28)
  })

  it('shows both numbers where two rail lines cross at a station', () => {
    const { doc, id } = addStation(CROSS, { x: 250, y: 0 })
    const numbered = setNumber(setNumber(doc, 'A', id, '01'), 'B', id, '07')
    const { markers, shapes } = buildScene(numbered)
    expect(markers).toHaveLength(2)
    expect(Math.hypot(markers[0].at.x - markers[1].at.x, markers[0].at.y - markers[1].at.y)).toBeGreaterThan(34)
    expect(shapes.filter(s => s.kind === 'text').map(s => s.text)).toEqual(expect.arrayContaining(['01', '07']))
  })

  it('leaves out lines that skip the station', () => {
    const { doc, id } = addStation(CROSS, { x: 250, y: 0 })
    expect(buildScene(setSkips(doc, 'B', id, true)).markers.map(m => m.line.id)).toEqual(['A'])
  })

  it('leads a BRT label with its number', () => {
    const { doc, id } = addStation(CROSS, { x: 500, y: 250 })
    const texts = buildScene(setNumber(doc, '1', id, '9')).shapes.filter(s => s.kind === 'text').map(s => s.text)
    expect(texts).toContain('1-9 Station 1')
  })

  it('draws a black bar for a link', () => {
    const one = addStation(CROSS, { x: 250, y: 250 })
    const two = addStation(one.doc, { x: 500, y: 250 })
    const scene = buildScene(addLink(two.doc, one.id, two.id))
    expect(scene.links).toHaveLength(1)
    expect(scene.shapes.some(s => s.kind === 'stroke' && s.color === INK)).toBe(true)
  })
})

it('shows a station without a line as one dot, with its name, and finds it', () => {
  const { doc, id } = addStation(emptyMap(), { x: 100, y: 100 })
  const scene = buildScene(doc)
  expect(scene.shapes.map(s => s.kind)).toEqual(['disc', 'text'])
  expect(hitTest(doc, scene, { x: 104, y: 100 }, 0)).toEqual({ kind: 'node', id })
})

describe('hit testing', () => {
  const { doc, id } = addStation(CROSS, { x: 250, y: 250 })
  const scene = buildScene(doc)
  it('prefers stations, then the line on top, then nothing', () => {
    expect(hitTest(doc, scene, { x: 252, y: 251 }, 4)).toEqual({ kind: 'node', id })
    expect(hitTest(doc, scene, { x: 250, y: 0 }, 4)).toMatchObject({ kind: 'line', id: 'B' })
    expect(hitTest(doc, scene, { x: 500, y: 0 }, 4)).toMatchObject({ kind: 'line', id: 'A' })
    expect(hitTest(doc, scene, { x: 900, y: 400 }, 4)).toBeNull()
  })
})

it('shows characters the font lacks as [] instead of dropping them', () => {
  expect(textWidth('漢', 'narrow', 40)).toBe(textWidth('[]', 'narrow', 40))
  expect(layoutText('Šć é', 'narrow', 40).glyphs).toHaveLength(3)
})

it('draws an empty map without complaint', () => {
  const scene = buildScene(mapOf())
  expect(scene.shapes).toEqual([])
  expect(scene.bounds).toBeNull()
})

describe('track styles', () => {
  const doc = mapOf(['A', 'rail', [[0, 0], [20, 0]]], ['1', 'brt', [[0, 5], [10, 5], [20, 15]]])

  it('cuts a line at its nodes without losing any of it', () => {
    const length = (p: { x: number, y: number }[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - p[i].x, q.y - p[i].y), 0)
    const loop = mapOf(['L', 'brt', [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]], ['M', 'brt', [[-5, 0], [15, 0]]])
    for (const d of [doc, loop, addStation(loop, { x: 250, y: 0 }).doc]) {
      for (const layout of buildScene(d).lines) {
        const line = d.lines.find(l => l.id === layout.id)!
        const pieces = cutAtNodes(line, layout)
        expect(pieces).toHaveLength(line.path.length - 1)
        expect(pieces.reduce((s, p) => s + length(p), 0)).toBeCloseTo(length(layout.points), 3)
        for (const p of pieces) expect(length(p)).toBeGreaterThan(100)
        for (let i = 1; i < pieces.length; i++) expect(Math.hypot(pieces[i][0].x - pieces[i - 1].at(-1)!.x, pieces[i][0].y - pieces[i - 1].at(-1)!.y)).toBeLessThan(0.01)
      }
    }
  })

  it('starts and ends dashes on the line, evenly spaced', () => {
    const cut = dashes([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 230 }], 40, 10)
    expect(cut[0][0]).toEqual({ x: 0, y: 0 })
    expect(cut.at(-1)!.at(-1)!.y).toBeCloseTo(230)
    expect(cut.length).toBe(7)
  })

  it('draws planned track first, pale and without an outline', () => {
    const planned = setSection(doc, 'A', doc.lines[0].path, 'planned')
    const strokes = buildScene(planned).shapes.filter(s => s.kind === 'stroke')
    const pale = strokes.findIndex(s => !s.flat)
    expect(pale).toBeGreaterThan(10)
    expect(strokes.slice(0, pale).every(s => s.color === '#fcd8da')).toBe(true)
    expect(strokes.some(s => s.width === LINE.rail.outline)).toBe(false)
  })

  it('draws an interchange with an unopened station pale and under its marker', () => {
    const map = mapOf(['A', 'rail', [[0, 0], [20, 0]]], ['B', 'rail', [[0, 5], [20, 5]]])
    const [a, b] = [{ x: 500, y: 0 }, { x: 500, y: 250 }]
    const one = addStation(map, a)
    const two = addStation(one.doc, b)
    const open = addLink(two.doc, one.id, two.id)
    const future = setSection(open, 'B', open.lines.find(l => l.id === 'B')!.path, 'planned')
    const bar = (doc: typeof open) => {
      const { shapes } = buildScene(doc)
      const at = shapes.findIndex(s => s.kind === 'stroke' && s.width === LINK_WIDTH)
      const shape = shapes[at]
      const marker = shapes.findIndex(s => s.kind === 'disc' && s.at.y === b.y)
      return { color: shape.color, under: at < marker }
    }
    expect(bar(open)).toEqual({ color: INK, under: true })
    expect(bar(future)).toEqual({ color: PLANNED.ring, under: true })
  })

  it('prints the numbers of every line sharing a dot', () => {
    const map = mapOf(['5', 'brt', [[0, 0], [10, 0]]], ['7', 'brt', [[10, 0], [20, 0]]], ['9', 'brt', [[10, 0], [10, 10]]])
    const { doc, id } = addStation(map, { x: 500, y: 0 })
    const numbered = [['5', '18'], ['7', '14'], ['9', '1']].reduce((d, [line, value]) => setNumber(d, line, id, value), doc)
    const markers = layoutMap(numbered).byNode.get(id)!
    expect(markers).toHaveLength(1)
    expect(labelRows({ ...numbered.nodes[id].station!, name: 'Kampung Melayu' }, markers)).toEqual(['5-18 7-14 9-1', 'Kampung Melayu'])
  })

  it('points a one-way stop along the line, also after extending its start', () => {
    const { doc: with1, id } = addStation(doc, { x: 250, y: 250 })
    const one = setOneWay(with1, '1', id, 'forward')
    const longer = drawLine(one, one.lines[1], [{ x: 0, y: 250 }, { x: -500, y: 250 }])
    for (const d of [one, longer]) {
      const [arrow] = buildScene(d).shapes.filter(s => s.kind === 'fill')
      expect(arrow.points[1].x).toBeGreaterThan(255)
    }
    const [back] = buildScene(setOneWay(one, '1', id, 'back')).shapes.filter(s => s.kind === 'fill')
    expect(back.points[1].x).toBeLessThan(245)
  })

  it('turns a line badge away from track past the end, and only then', () => {
    const badge = (...others: Spec[]) => {
      const doc = mapOf(['T', 'brt', [[0, 20], [0, 10]]], ...others)
      return placeBadges(doc, layoutMap(doc), createObstacles()).find(b => b.line.id === 'T' && b.at.y < 600)!.at
    }
    const free = badge()
    expect(free.x).toBeCloseTo(0)
    expect(badge(['far', 'brt', [[8, 0], [8, 20]]])).toEqual(free)
    const turned = badge(['on', 'brt', [[0, 10], [0, -30]]])
    expect(Math.abs(turned.x)).toBeGreaterThan(40)
  })

  it('writes the code beside the track, upright and clear of other lines', () => {
    const beside = buildScene(mapOf(['4D', 'brt', [[0, 20], [0, 0]]], ['X', 'rail', [[1, 0], [1, 20]]])).shapes
      .filter(s => s.kind === 'text' && s.angle !== undefined)
    expect(beside).toHaveLength(1)
    expect(beside[0]).toMatchObject({ text: '4D', angle: -Math.PI / 2 })
    expect((beside[0] as { at: { x: number } }).at.x).toBeLessThan(-10)
  })

  it('changes the codes from a station on, until the next change', () => {
    let doc = mapOf(['6', 'brt', [[0, 0], [60, 0]]])
    const ids = [20, 40].map((x) => {
      const added = addStation(doc, { x: x * 50, y: 0 })
      doc = added.doc
      return added.id
    })
    const id = doc.lines[0].id
    const written = (d: typeof doc) => buildScene(d).shapes.flatMap(s => s.kind === 'text' && s.angle !== undefined ? [[s.text, Math.floor(s.at.x / 1000)]] : [])
    expect(new Set(written(doc).map(w => w[0]))).toEqual(new Set(['6']))
    const changed = setBesideAt(setBesideAt(doc, id, ids[0], '6 6A'), id, ids[1], '6A')
    expect(written(changed)).toEqual([['6', 0], ['6 6A', 1], ['6A', 2]])
    expect(written(setBesideAt(changed, id, ids[1], ' ')).every(([text, x]) => text === (x === 0 ? '6' : '6 6A'))).toBe(true)
  })

  it('runs codes past a station only where they do not fit between two', () => {
    const stops = (gap: number) => {
      let doc = mapOf(['6', 'brt', [[0, 0], [gap * 4, 0]]])
      for (let i = 0; i <= 4; i++) {
        const { doc: added, id } = addStation(doc, { x: i * gap * 50, y: 0 })
        doc = updateStation(added, id, { name: '' })
      }
      return buildScene(updateLine(doc, doc.lines[0].id, { besideText: '6 6A 6B 6V' })).shapes.flatMap(s => s.kind === 'text' && s.angle !== undefined ? [s] : [])
    }
    const [tight] = stops(2)
    expect(tight.text).toBe('6 6A 6B 6V')
    expect(Math.abs(tight.at.y)).toBeGreaterThan(ARROW_MARKER.length / 2)
    const roomy = stops(8)
    for (const { at } of roomy) expect(Math.floor(at.x / 400)).toBe(Math.floor((at.x + textWidth('6 6A 6B 6V', 'narrow-bold', 34)) / 400))
  })
})

it('keeps the layout when only a name changes, and nothing else', () => {
  const { doc, id } = addStation(CROSS, { x: 700, y: 0 })
  const before = layoutMap(doc)
  expect(layoutMap(updateStation(doc, id, { name: 'New' }))).toBe(before)
  for (const change of [{ closed: true }, { planned: true }]) {
    const changed = layoutMap(updateStation(doc, id, change))
    expect(changed).not.toBe(before)
    expect(changed.markers.find(m => m.node === id)).toMatchObject(change)
  }
  layoutMap(doc)
  expect(layoutMap(moveNode(doc, id, { x: 750, y: 0 })).spots.get(id)![0].at.x).toBeCloseTo(750)
  layoutMap(doc)
  expect(layoutMap(setSkips(doc, doc.lines[0].id, id, true)).markers.some(m => m.node === id)).toBe(false)
})
