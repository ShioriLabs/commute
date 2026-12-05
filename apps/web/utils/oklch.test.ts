import { describe, expect, it } from 'vitest'
import { hexToOklch, lineScrim, oklchCss, rotateHue } from './oklch'

describe('hexToOklch', () => {
  it('maps white and black to the ends of lightness with no chroma', () => {
    const white = hexToOklch('#ffffff')!
    const black = hexToOklch('#000')!
    expect(white.l).toBeCloseTo(1, 3)
    expect(white.c).toBeLessThan(1e-3)
    expect(black.l).toBeCloseTo(0, 3)
  })

  it('matches reference OKLCH for sRGB primaries', () => {
    // Reference values from the OKLab paper / CSS Color 4 sample code.
    const red = hexToOklch('#ff0000')!
    expect(red.l).toBeCloseTo(0.628, 2)
    expect(red.c).toBeCloseTo(0.2577, 2)
    expect(red.h).toBeCloseTo(29.23, 0)
    const blue = hexToOklch('#0000ff')!
    expect(blue.l).toBeCloseTo(0.452, 2)
    expect(blue.h).toBeCloseTo(264.05, 0)
  })

  it('reads a line colour (Lin Bekasi green) as a green hue', () => {
    const green = hexToOklch('#118f4a')!
    expect(green.h).toBeGreaterThan(140)
    expect(green.h).toBeLessThan(160)
  })

  it('rejects malformed hex rather than producing NaN', () => {
    expect(hexToOklch('#12')).toBeNull()
    expect(hexToOklch('nothex')).toBeNull()
  })
})

describe('rotateHue', () => {
  it('wraps around 360 both ways', () => {
    expect(rotateHue(350, 25)).toBe(15)
    expect(rotateHue(10, -25)).toBe(345)
  })
})

describe('oklchCss', () => {
  it('writes an oklch() value, with alpha only when translucent', () => {
    expect(oklchCss({ l: 0.5, c: 0.1, h: 120 })).toBe('oklch(50.0% 0.1000 120.0)')
    expect(oklchCss({ l: 0.5, c: 0.1, h: 120 }, 0.5)).toBe('oklch(50.0% 0.1000 120.0 / 0.5)')
  })
})

describe('lineScrim', () => {
  it('is neutral white without colours', () => {
    expect(lineScrim([])).toContain('oklch(100% 0 0')
    expect(lineScrim([])).not.toContain('radial-gradient')
    expect(lineScrim(['nothex'])).not.toContain('radial-gradient')
  })

  it('gives a one-line station its colour and two analogous neighbours', () => {
    expect(lineScrim(['#118f4a']).match(/radial-gradient/g)).toHaveLength(3)
  })

  it('gives each line of an interchange its own field, deduplicated', () => {
    // Kuningan: Lin Bekasi and Lin Cibubur.
    const scrim = lineScrim(['#118F4A', '#2b4c9b', '#118f4a'])
    expect(scrim.match(/radial-gradient/g)).toHaveLength(2)
    expect(scrim).toContain('at 0% 0%')
    expect(scrim).toContain('at 100% 0%')
  })

  it('caps the fields so a big halte does not turn to mud', () => {
    const many = ['#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff']
    expect(lineScrim(many).match(/radial-gradient/g)).toHaveLength(4)
  })

  it('stays pale for dark lines, so header text keeps its contrast', () => {
    const scrim = lineScrim(['#2b2b6e', '#7a1f2b'])
    const lightnesses = [...scrim.matchAll(/oklch\(([\d.]+)%/g)].map(m => Number(m[1]))
    expect(Math.min(...lightnesses)).toBeGreaterThanOrEqual(88)
  })

  it('blends in oklch', () => {
    expect(lineScrim(['#118f4a'])).toContain('in oklch')
  })
})
