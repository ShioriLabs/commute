import { describe, expect, it } from 'vitest'
import { apcaContrast, requiredLc } from './apca'

describe('apcaContrast', () => {
  // The APCA-W3 reference values.
  it.each([
    [[0x88, 0x88, 0x88], [0xff, 0xff, 0xff], 63.056469930209424],
    [[0xff, 0xff, 0xff], [0x88, 0x88, 0x88], -68.54146436644962],
    [[0x00, 0x00, 0x00], [0xaa, 0xaa, 0xaa], 58.146262578561334],
    [[0xaa, 0xaa, 0xaa], [0x00, 0x00, 0x00], -56.24113336839742]
  ] as const)('%j on %j', (text, background, lc) => {
    expect(apcaContrast([...text], [...background])).toBeCloseTo(lc, 6)
  })

  it('is zero for the same colour', () => {
    expect(apcaContrast([120, 30, 200], [120, 30, 200])).toBe(0)
  })
})

describe('requiredLc', () => {
  it('asks more of small, light text', () => {
    expect(requiredLc(12, 400)).toBe(90)
    expect(requiredLc(14, 700)).toBe(75)
    expect(requiredLc(16, 400)).toBe(75)
    expect(requiredLc(16, 700)).toBe(60)
    expect(requiredLc(24, 400)).toBe(60)
    expect(requiredLc(24, 700)).toBe(45)
    expect(requiredLc(40, 300)).toBe(45)
  })
})
