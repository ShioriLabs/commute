import { describe, expect, it } from 'vitest'
import { DIRECTIONAL_HEADWAYS_S, LINE_TERMINI, STOP_HEADWAYS_S } from './headways'
import { TOPOLOGY } from './topology'

// Check the generated per-direction headways, so a feed refresh can't break them quietly.

const keys = Object.keys(DIRECTIONAL_HEADWAYS_S)
const opposite = (key: string) => (key.endsWith('@F') ? `${key.slice(0, -1)}R` : `${key.slice(0, -1)}F`)

describe('DIRECTIONAL_HEADWAYS_S', () => {
  // A lone half must be a stop the topology serves one way.
  it('only carries a lone direction where the topology serves one way', () => {
    const served = { F: new Set<string>(), R: new Set<string>() }
    for (const line of TOPOLOGY) {
      if (line.operator !== 'TJ') continue
      const reverse = line.pathReverse ?? line.path
      for (const s of line.path) served.F.add(`${line.lineCode}@TJ-${s.station}`)
      for (const s of reverse) served.R.add(`${line.lineCode}@TJ-${s.station}`)
    }
    const wrong = keys
      .filter(k => DIRECTIONAL_HEADWAYS_S[opposite(k)] === undefined)
      .filter((k) => {
        const stop = k.slice(0, k.lastIndexOf('@'))
        // The other direction must be unserved.
        return k.endsWith('@F') ? served.R.has(stop) : served.F.has(stop)
      })
    expect(wrong).toEqual([])
  })

  // A pair that agrees belongs in STOP_HEADWAYS_S.
  it('only carries two-way pairs whose directions actually differ', () => {
    const identical = keys
      .filter(k => k.endsWith('@F') && DIRECTIONAL_HEADWAYS_S[opposite(k)] !== undefined)
      .filter(k => DIRECTIONAL_HEADWAYS_S[k] === DIRECTIONAL_HEADWAYS_S[opposite(k)])
    expect(identical).toEqual([])
  })

  // Koridor 1's directions match, so it never splits.
  it('labels Koridor 1 one-way stops without splitting its symmetric ones', () => {
    const k1 = keys.filter(k => k.startsWith('1@'))
    expect(k1.length).toBeGreaterThan(0)
    const twoWay = k1.filter(k => DIRECTIONAL_HEADWAYS_S[opposite(k)] !== undefined)
    expect(twoWay).toEqual([])
  })

  // A loop trip passes stops the line only serves one way.
  it('only carries directions the topology actually serves', () => {
    const served = new Set<string>()
    for (const line of TOPOLOGY) {
      if (line.operator !== 'TJ') continue
      const reverse = line.pathReverse ?? line.path
      for (const s of line.path) served.add(`${line.lineCode}@TJ-${s.station}@F`)
      for (const s of reverse) served.add(`${line.lineCode}@TJ-${s.station}@R`)
    }
    expect(keys.filter(k => !served.has(k))).toEqual([])
  })

  // The router reads the combined value.
  it('never splits a pair that has no combined value', () => {
    const missing = keys
      .map(k => k.slice(0, k.lastIndexOf('@')))
      .filter(k => STOP_HEADWAYS_S[k] === undefined)
    expect([...new Set(missing)]).toEqual([])
  })

  // Nobody boards towards the terminus they are at.
  it('never splits at a line\'s own terminus', () => {
    expect(DIRECTIONAL_HEADWAYS_S['12@TJ-H00240P@F']).toBeUndefined()
    expect(STOP_HEADWAYS_S['12@TJ-H00240P']).toBeDefined()

    const selfLabelled = keys.filter((k) => {
      const lineStop = k.slice(0, k.lastIndexOf('@'))
      const dir = k.slice(-1) as 'F' | 'R'
      const terminus = LINE_TERMINI[lineStop.split('@')[0]!]
      return terminus !== undefined && terminus[dir] === lineStop.split('@')[1]
    })
    expect(selfLabelled).toEqual([])
  })

  // 10H's `pathReverse` isn't the mirror of `path`, which a forward-only classifier gets wrong.
  it('classifies 10H correctly despite pathReverse differing from path', () => {
    const line = TOPOLOGY.find(t => t.operator === 'TJ' && t.lineCode === '10H')!
    const forward = line.path.map(s => s.station)
    const reverse = (line.pathReverse ?? line.path).map(s => s.station)
    // The precondition of this test.
    expect(reverse).not.toEqual([...forward].reverse())

    expect(DIRECTIONAL_HEADWAYS_S['10H@TJ-H00067P@F']).toBe(286)
    expect(DIRECTIONAL_HEADWAYS_S['10H@TJ-H00067P@R']).toBe(1008)
  })
})

describe('LINE_TERMINI', () => {
  it('resolves both directions for every TJ corridor', () => {
    const corridors = TOPOLOGY.filter(t => t.operator === 'TJ').map(t => t.lineCode)
    for (const code of corridors) {
      const t = LINE_TERMINI[code]
      expect(t, code).toBeDefined()
      expect(t!.F, code).toMatch(/^TJ-/)
      expect(t!.R, code).toMatch(/^TJ-/)
    }
  })

  // Both rows would read "arah X".
  it('never names the same station for both directions', () => {
    const same = Object.entries(LINE_TERMINI).filter(([, t]) => t.F === t.R)
    expect(same).toEqual([])
  })

  // Without termini, the two rows look the same.
  it('covers every line that has a directional split', () => {
    const splitLines = new Set(keys.map(k => k.split('@')[0]!))
    expect([...splitLines].filter(l => LINE_TERMINI[l] === undefined)).toEqual([])
  })
})
