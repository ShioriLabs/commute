import { describe, expect, it } from 'vitest'
import { contrastRatio, getAccessibleForeground } from './colors'

describe('getAccessibleForeground', () => {
  it('puts dark text on light cyan, where the luma guess picked white', () => {
    expect(getAccessibleForeground('#25b8eb')).toBe('DARK')
  })

  it('puts dark text on the mid red that white fails at 3.9:1', () => {
    expect(getAccessibleForeground('#ee3d43')).toBe('DARK')
  })

  it('keeps white on a deep pink and on black', () => {
    expect(getAccessibleForeground('#ca2a51')).toBe('LIGHT')
    expect(getAccessibleForeground('#000000')).toBe('LIGHT')
  })

  it('puts dark text on white', () => {
    expect(getAccessibleForeground('#ffffff')).toBe('DARK')
  })
})

describe('contrastRatio', () => {
  it('is 21 for black on white, both ways', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 5)
  })

  it('puts the brand pink under 4.5 on white and the strong one over', () => {
    expect(contrastRatio('#f55875', '#ffffff')).toBeLessThan(4.5)
    expect(contrastRatio('#c9304e', '#ffffff')).toBeGreaterThan(4.5)
  })
})
