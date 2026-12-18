import { describe, expect, it } from 'vitest'
import { groupExitSigns, isStreetSign } from './exit-signs'

describe('groupExitSigns', () => {
  it('splits Sudirman pintu A as its board reads, keeping printed order', () => {
    const groups = groupExitSigns([
      { text: 'JXB buy local!' },
      { text: 'Skate Park Dukuh Atas' },
      { text: 'Jl. Jenderal Sudirman' },
      { text: 'Jl. Galunggung' },
      { text: 'TransJakarta Dukuh Atas', kind: 'BUS', stationId: 'TJ-1' },
      { text: 'TransJakarta Galunggung', kind: 'BUS' },
      { text: 'Wisma Indocement' }
    ])
    expect(groups.streets.map(s => s.text)).toEqual(['Jl. Jenderal Sudirman', 'Jl. Galunggung'])
    expect(groups.landmarks.map(s => s.text)).toEqual(['JXB buy local!', 'Skate Park Dukuh Atas', 'Wisma Indocement'])
    expect(groups.connections.map(s => s.text)).toEqual(['TransJakarta Dukuh Atas', 'TransJakarta Galunggung'])
  })

  it('reads Jl. and Gg. as streets, and nothing that merely contains them', () => {
    expect(isStreetSign({ text: 'Gg. Kelinci' })).toBe(true)
    expect(isStreetSign({ text: 'Jl. Blora' })).toBe(true)
    expect(isStreetSign({ text: 'Jalan Kaki' })).toBe(false)
    expect(isStreetSign({ text: 'Plaza Jl. Thamrin' })).toBe(false)
  })

  it('treats a sign with a kind as a connection even if it reads like a street', () => {
    const groups = groupExitSigns([{ text: 'Jl. Halte Bus', kind: 'BUS' }])
    expect(groups.connections).toHaveLength(1)
    expect(groups.streets).toHaveLength(0)
  })
})
