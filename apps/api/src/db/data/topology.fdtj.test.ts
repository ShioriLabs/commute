import { describe, expect, it } from 'vitest'
import { TOPOLOGY } from './topology'
import { TJ_STATION_NUMBERS } from './topology.tj.numbers'
import { chainHops } from '../../utils/edgeChain'

// Check the poster's halte numbers, and that unbuilt stops stay out of routing.

const tjLines = TOPOLOGY.filter(l => l.operator === 'TJ')
const allStops = (l: (typeof TOPOLOGY)[number]) => [
  ...l.path,
  ...(l.pathReverse ?? []),
  ...(l.branches ?? []).flatMap(b => b.path)
]

describe('TJ station numbers', () => {
  it('stamps the poster numbers onto BRT corridors', () => {
    const numbered = tjLines.flatMap(allStops).filter(s => s.pos !== '')
    expect(numbered.length).toBeGreaterThan(200)
  })

  it('uses corridor-sequence format matching the stop\'s own line', () => {
    for (const line of tjLines) {
      for (const stop of allStops(line)) {
        if (stop.pos === '') continue
        expect(stop.pos, `${line.lineCode}:${stop.station}`).toMatch(/^\d{1,2}-\d{1,3}$/)
        // The number names the corridor.
        expect(stop.pos.split('-')[0]).toBe(line.lineCode)
      }
    }
  })

  it('never gives one corridor the same number twice', () => {
    for (const line of tjLines) {
      // A stop can repeat across directions, so compare per station.
      const byStation = new Map<string, string>()
      for (const s of allStops(line)) {
        if (s.pos) byStation.set(s.station, s.pos)
      }
      const used = [...byStation.values()]
      expect(new Set(used).size, `duplicate number on corridor ${line.lineCode}`)
        .toBe(used.length)
    }
  })

  it('numbers the trunk corridors the poster prints', () => {
    /** Only trunk corridors are numbered. */
    const numbered = tjLines
      .filter(l => allStops(l).some(s => s.pos !== ''))
      .map(l => l.lineCode)
      .sort((a, b) => Number(a) - Number(b))
    expect(numbered).toEqual(
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14']
    )
  })

  it('matches the haltes hand-verified in docs/fdtj-map-points.md', () => {
    // Worked examples from docs/fdtj-map-points.md.
    expect(TJ_STATION_NUMBERS['1:H00014P']).toBe('1-1') // Blok M
    expect(TJ_STATION_NUMBERS['1:H00266P']).toBe('1-2') // Kejaksaan Agung
    expect(TJ_STATION_NUMBERS['9:H00164P']).toBe('9-25') // Penjaringan
    expect(TJ_STATION_NUMBERS['12:H00007P']).toBe('12-24') // Bandengan
    expect(TJ_STATION_NUMBERS['13:H00041P']).toBe('13-4') // CSW
  })
})

describe('unbuilt stops', () => {
  it('carries LRT Jakarta Phase 1B as open track', () => {
    /** Dropping one would cut Velodrome off from Manggarai. */
    const s = TOPOLOGY.find(l => l.operator === 'LRTJ' && l.lineCode === 'S')!
    expect(s.path.map(p => p.pos)).toEqual([
      'S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11'
    ])
    expect(s.path.filter(p => p.unbuilt)).toEqual([])
  })

  it('runs LRT Jakarta through S09-S10 without severing Pramuka from Manggarai', () => {
    /** Matraman and Proklamasi aren't open yet. */
    const s = TOPOLOGY.find(l => l.operator === 'LRTJ' && l.lineCode === 'S')!
    expect(s.path.filter(p => p.passThrough).map(p => p.pos)).toEqual(['S09', 'S10'])
    const hops = chainHops(s.path)
    expect(hops.find(h => h.from.station === 'RWM')!.to.station).toBe('PKA')
    const bridge = hops.find(h => h.from.station === 'PKA')!
    expect(bridge.to.station).toBe('MGI')
    expect(bridge.bothWays).toBe(true)
  })

  it('never places an unbuilt stop between two open ones', () => {
    // Unbuilt stops may only extend a tail; inside a line they would cut it.
    for (const line of TOPOLOGY) {
      const flags = line.path.map(s => s.unbuilt === true)
      const firstUnbuilt = flags.indexOf(true)
      if (firstUnbuilt === -1) continue
      expect(flags.slice(firstUnbuilt).every(Boolean),
        `${line.operator} ${line.lineCode} has an open stop after an unbuilt one`).toBe(true)
    }
  })
})
