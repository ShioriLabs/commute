import { addArea, addIcon, addText, boxBetween, updateText } from '../model/decor'
import { addLink, addStation, drawLine, numberStations, setNumber, setOneWay, setSection, updateLine, updateStation } from '../model/edit'
import { type Badges, emptyMap, GRID, type LabelSide, type LineType, type MapDoc } from '../model/types'

type At = [number, number]

/** Central Jakarta around Dukuh Atas, for checking the look against the real map. */
export function dukuhAtas(): MapDoc {
  let doc: MapDoc = { ...emptyMap(), name: 'Dukuh Atas' }
  const line = (id: string, code: string, name: string, type: LineType, color: string, points: At[], badges: Badges = 'none') => {
    doc = drawLine(doc, { id, code, name, type, color, badges }, points.map(([x, y]) => ({ x: x * GRID, y: y * GRID })))
  }
  const ids: Record<string, string> = {}
  const station = ([x, y]: At, name: string, label: LabelSide, numbers: Record<string, string>) => {
    const added = addStation(doc, { x: x * GRID, y: y * GRID })
    doc = updateStation(added.doc, added.id, { name, label })
    for (const [lineId, n] of Object.entries(numbers)) doc = setNumber(doc, lineId, added.id, n)
    ids[name] = added.id
  }

  line('k4', '4', 'Koridor 4', 'brt', '#49295F', [[11, 15], [27, 15], [31, 11], [36, 11]])
  line('k6', '6', 'Koridor 6', 'brt', '#3DB851', [[11, 15], [20, 15], [20, 27]], 'end')
  line('k1', '1', 'Koridor 1', 'brt', '#D8232F', [[5, -2], [5, 18], [0, 23], [0, 27]], 'end')
  line('k6b', '6B', 'Koridor 6B', 'brt', '#3DB851', [[5, -2], [5, 18], [0, 23], [0, 27]], 'end')
  line('k13e', '13E', 'Koridor 13E', 'brt', '#6E3083', [[28, 4], [20, 4], [20, 27]], 'start')
  line('s', 'S', 'LRT Jakarta', 'rail', '#F25929', [[11, 17], [32, 17], [35, 14]])
  line('m', 'M', 'North-South line', 'rail', '#CB1C52', [[2, -2], [2, 16], [-3, 21], [-3, 27]], 'end')
  line('a', 'A', 'Airport line', 'rail', '#272C62', [[-4, 6], [30, 6], [38, 14]], 'start')
  line('c', 'C', 'Cikarang line', 'rail', '#50C5F0', [[38, 14], [30, 6], [-4, 6]], 'end')
  line('b', 'B', 'Bogor line', 'rail', '#EE2733', [[24, -4], [38, 10], [38, 14]], 'start')
  line('bk', 'BK', 'Bekasi line', 'rail', '#206C3F', [[11, 11], [24, 11], [24, 27]], 'end')
  line('cb', 'CB', 'Cibubur line', 'rail', '#2A4FA5', [[11, 11], [24, 11], [24, 27]], 'end')

  station([5, 0], 'MH Thamrin', 'e', { k1: '12' })
  station([5, 3], 'Bundaran HI\nASTRA', 'e', { k1: '11' })
  station([2, 3], 'Bundaran HI', 'w', { m: '13' })
  station([2, 9], 'Dukuh Atas', 'w', { m: '12' })
  station([5, 17], 'Dukuh Atas', 'se', { k1: '9' })
  station([11, 6], 'Sudirman', 'n', { c: '12', a: '02' })
  station([11, 11], 'Dukuh Atas\nBank Syariah Indonesia', 'n', { bk: '01', cb: '01' })
  station([11, 15], 'Galunggung', 'se', { k4: '17', k6: '20' })
  station([26, -2], 'Gondangdia', 'w', { b: '07' })
  station([31, 3], 'Cikini', 'ne', { b: '08' })
  station([32, 11], 'Pasar Rumput', 's', { k4: '15' })
  station([24, 20], 'Setiabudi', 'e', { bk: '02', cb: '02' })
  station([20, 20], 'Setiabudi\nIntegritas', 'w', { k6: '17' })
  station([24, 25], 'Rasuna Said', 'e', { bk: '03', cb: '03' })
  station([38, 14], 'Manggarai', 's', { b: '09', c: '13', a: '01' })
  station([25, 4], 'Flyover Kuningan', 'n', { k13e: '18' })
  station([15, 17], 'Fase 1C', 's', { s: '08' })
  doc = setOneWay(doc, 'k13e', ids['Flyover Kuningan'], 'back')
  doc = setSection(doc, 's', doc.lines.find(l => l.id === 's')!.path, 'planned')
  doc = setSection(doc, 'k13e', [ids['Setiabudi\nIntegritas'], at(doc, 20, 27)], 'express')
  doc = updateLine(doc, 'k6b', { besideText: '6B 6V' })
  doc = addLink(doc, at(doc, 2, 3), at(doc, 5, 3))
  doc = addLink(doc, at(doc, 5, 17), at(doc, 11, 15))
  doc = addLink(doc, ids['Setiabudi'], ids['Setiabudi\nIntegritas'])

  const grid = ([x, y]: At) => ({ x: x * GRID, y: y * GRID })
  doc = addArea(doc, { kind: 'land', points: ([[28, 15], [33, 20], [44, 20], [44, 30], [28, 30]] as At[]).map(grid) }).doc
  doc = addArea(doc, { kind: 'park', points: ([[8, -4], [16, -4], [16, 1], [13, 4], [8, 4]] as At[]).map(grid) }).doc
  doc = addArea(doc, { kind: 'river', points: ([[44, 8], [40, 12], [40, 16], [30, 26], [30, 30]] as At[]).map(grid) }).doc
  doc = addArea(doc, { kind: 'connection', points: boxBetween(grid([0, 5]), grid([11, 17])) }).doc
  doc = addText(doc, grid([19, 1]), 'district', 'Jakarta\nPusat').doc
  doc = addText(doc, grid([12, 1.5]), 'place', 'Taman Menteng').doc
  doc = addText(doc, grid([29, 18.2]), 'note', 'LRT Jakarta Fase 1C\n(Planned)').doc
  const river = addText(doc, grid([36.5, 20.7]), 'water', 'Ciliwung')
  doc = updateText(river.doc, river.id, { turn: 45 })
  doc = addIcon(doc, grid([12, 0]), 'park').doc
  doc = addIcon(doc, grid([40, 14]), 'train').doc
  return doc
}

function at(doc: MapDoc, x: number, y: number): string {
  return Object.values(doc.nodes).find(n => n.x === x * GRID && n.y === y * GRID)!.id
}

/** Hundreds of stations on made-up lines, to check that panning stays smooth. */
export function stressMap(lines = 16, stations = 25): MapDoc {
  let doc: MapDoc = { ...emptyMap(), name: 'Stress test' }
  for (let i = 0; i < lines; i++) {
    const across = i % 2 === 0
    const lane = Math.floor(i / 2) * 6
    const points = [[0, lane], [stations * 1.5, lane], [stations * 1.5 + 6, lane + 6], [stations * 3, lane + 6]]
    const id = `s${i}`
    doc = drawLine(doc, { id, code: `${i}`, name: id, type: i % 3 ? 'rail' : 'brt', color: '#2A4FA5', badges: 'both' },
      points.map(([x, y]) => ({ x: Math.round(across ? x : y + 10) * GRID, y: Math.round(across ? y : x - 10) * GRID, station: true })))
  }
  for (const l of [...doc.lines]) {
    const along = doc.lines.find(m => m.id === l.id)!.path.map(n => doc.nodes[n])
    for (let i = 1; i < along.length; i++) {
      const [a, b] = [along[i - 1], along[i]]
      const steps = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) / GRID
      for (let s = 3; s < steps; s += 3) doc = addStation(doc, { x: a.x + (b.x - a.x) * s / steps, y: a.y + (b.y - a.y) * s / steps }).doc
    }
    doc = numberStations(doc, l.id)
  }
  return doc
}
