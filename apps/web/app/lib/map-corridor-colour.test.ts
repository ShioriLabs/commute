import { describe, expect, it } from 'vitest'
import corridorsManifest from '../data/map-corridors.json'
import {
  CORRIDOR_COLOUR_TOLERANCE,
  channelDistance,
  colourMatches,
  electArtworkColour
} from './map-corridor-colour'

// A mistake here draws the wrong line, without an error.

describe('channelDistance', () => {
  it('is zero for the same colour', () => {
    expect(channelDistance('#ca2a51', '#ca2a51')).toBe(0)
  })

  it('takes the worst channel, not the average', () => {
    // One wrong channel is enough.
    expect(channelDistance('#000000', '#0000ff')).toBe(255)
  })

  it('is case-insensitive across the two palettes', () => {
    // Upper or lower case must not matter.
    expect(channelDistance('#CA2A51', '#ca2a51')).toBe(0)
  })
})

describe('colourMatches', () => {
  it('accepts a line against its own artwork stroke', () => {
    expect(colourMatches('#CA2A51', '#ca2a51')).toBe(true)
  })

  it('rejects the confirmed failure: a yellow line on a blue stroke', () => {
    // Koridor 3's yellow against the blue beside it.
    expect(colourMatches('#2355A2', '#F8C434')).toBe(false)
  })

  it('accepts a stroke coloured as a line that shares this track', () => {
    // Shared track is drawn once: Cibubur's line runs on Bekasi's green.
    expect(colourMatches('#036C3E', '#21409A', ['#006838'])).toBe(true)
  })

  it('still refuses a parallel stroke when no sharing line owns its colour', () => {
    // Only for a neighbour with both stops.
    expect(colourMatches('#2355A2', '#F8C434', ['#EE3D43'])).toBe(false)
    expect(colourMatches('#2355A2', '#F8C434', [])).toBe(false)
  })

  it('treats an unknown corridor colour as eligible', () => {
    expect(colourMatches(null, '#F8C434')).toBe(true)
  })

  it('treats an unknown line colour as eligible', () => {
    expect(colourMatches('#CA2A51', undefined)).toBe(true)
  })
})

describe('the shipped map-corridors.json', () => {
  const { corridors } = corridorsManifest as { corridors: Array<{ w: number, c: string, pts: number[][] }> }

  it('carries an artwork colour on every corridor', () => {
    // Every corridor needs a colour.
    expect(corridors.length).toBeGreaterThan(0)
    for (const corridor of corridors) {
      expect(corridor.c).toMatch(/^#[0-9A-F]{6}$/)
    }
  })

  it('covers BRT as well as rail', () => {
    // BRT needs one too.
    expect(corridors.filter(c => c.w === 25).length).toBeGreaterThanOrEqual(16)
    expect(corridors.filter(c => c.w === 15).length).toBeGreaterThanOrEqual(38)
    expect(corridors.filter(c => c.w === 15).every(c => c.c)).toBe(true)
  })

  it('keeps the short connectors the length filter used to drop', () => {
    /** One runs through Jatinegara. */
    const short = corridors.filter((corridor) => {
      let length = 0
      for (let i = 0; i < corridor.pts.length - 1; i++) {
        length += Math.hypot(
          corridor.pts[i + 1][0] - corridor.pts[i][0],
          corridor.pts[i + 1][1] - corridor.pts[i][1]
        )
      }
      return length < 320
    })
    expect(short.length).toBeGreaterThan(0)
  })

  it('separates most of the rail palette at the working tolerance', () => {
    /** 10 rail colours, the closest pair 36 apart. */
    const distinct = [...new Set(corridors.filter(c => c.w === 25).map(c => c.c))]
    expect(distinct.length).toBeGreaterThanOrEqual(8)
    const pairs: number[] = []
    for (let i = 0; i < distinct.length; i++) {
      for (let j = i + 1; j < distinct.length; j++) {
        pairs.push(channelDistance(distinct[i], distinct[j]))
      }
    }
    expect(pairs.filter(d => d > CORRIDOR_COLOUR_TOLERANCE).length / pairs.length).toBeGreaterThan(0.75)
    // 210 in 2026-10.
    expect(Math.max(...pairs)).toBeGreaterThan(CORRIDOR_COLOUR_TOLERANCE * 2)
  })

  it('rejects the wrong stroke for the case that motivated this', () => {
    // Koridor 3 against the blue stub.
    expect(colourMatches('#2355A2', '#F8C434')).toBe(false)
    for (const corridor of corridors) expect(colourMatches(corridor.c, corridor.c)).toBe(true)
  })
})

// It must fix a wrong brand, and leave a right one alone.
describe('electArtworkColour', () => {
  /** `on` lists the stops at distance 0. The rest are far away. */
  const ballot = (rows: Array<{ c: string, on: number[] }>): ReadonlyArray<{ c: string, project: (x: number, y: number) => number }> =>
    rows.map(row => ({
      c: row.c,
      project: (x: number) => (row.on.includes(x) ? 0 : 999)
    }))
  const stops = (n: number) => Array.from({ length: n }, (_, i) => ({ x: i, y: 0 }))

  it('elects the dominant ink over a minority stroke that matches the brand', () => {
    // TJ:7F: drawn crimson, branded brown. Six stops on crimson, two on the stub.
    const corridors = ballot([
      { c: '#F71752', on: [0, 1, 2, 3, 4, 5] },
      { c: '#CD4411', on: [6, 7] }
    ])
    expect(electArtworkColour(stops(8), corridors, '#914900')).toBe('#F71752')
  })

  it('keeps the brand colour when no ink leads', () => {
    // A tie teaches nothing, so the brand stands.
    const corridors = ballot([
      { c: '#F71752', on: [0, 1, 2] },
      { c: '#CD4411', on: [3, 4, 5] }
    ])
    expect(electArtworkColour(stops(6), corridors, '#914900')).toBe('#914900')
  })

  it('keeps the brand colour below the vote floor', () => {
    // Two stops prove nothing.
    const corridors = ballot([{ c: '#F71752', on: [0, 1] }])
    expect(electArtworkColour(stops(2), corridors, '#914900')).toBe('#914900')
  })

  it('counts one vote per stop, not per stroke', () => {
    // Count each stop once per colour.
    const corridors = ballot([
      { c: '#1F2B8D', on: [0] },
      { c: '#1F2B8D', on: [0] },
      { c: '#1F2B8D', on: [0] },
      { c: '#3AA43C', on: [1, 2, 3, 4] }
    ])
    expect(electArtworkColour(stops(5), corridors, '#3AA43C')).toBe('#3AA43C')
  })

  it('refuses to overrule the brand on a thin ballot', () => {
    // Contradicting the brand needs more than three stops.
    const corridors = ballot([{ c: '#2355A2', on: [0, 1, 2] }])
    expect(electArtworkColour(stops(3), corridors, '#F8C434')).toBe('#F8C434')
  })

  it('overrules the brand when most of a long line agrees', () => {
    // Like TJ:14, drawn in another orange.
    const corridors = ballot([{ c: '#FA7116', on: [0, 1, 2, 3, 4, 5, 6] }])
    expect(electArtworkColour(stops(8), corridors, '#F5AB6E')).toBe('#FA7116')
  })

  it('returns the brand colour when there are no corridors', () => {
    expect(electArtworkColour(stops(5), [], '#914900')).toBe('#914900')
  })

  it('keeps the colour-blind path colour-blind', () => {
    // Without a brand, there is no gate.
    const corridors = ballot([{ c: '#F71752', on: [0, 1, 2, 3, 4, 5] }])
    expect(electArtworkColour(stops(6), corridors, undefined)).toBe('#F71752')
  })
})
