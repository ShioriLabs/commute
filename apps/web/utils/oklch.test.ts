import { describe, expect, it } from 'vitest'
import { hexToOklch, lineInk, lineScrim, lineStroke, oklchCss, rotateHue } from './oklch'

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
    expect(lineScrim([])).toContain('var(--color-ground)')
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
    const lightnesses = [...scrim.matchAll(/oklch\((?:calc\()?([\d.]+)%/g)].map(m => Number(m[1]))
    expect(lightnesses).toHaveLength(4)
    expect(Math.min(...lightnesses)).toBeGreaterThanOrEqual(88)
  })

  it('keeps the map wash far greyer than the header', () => {
    const chromas = (scrim: string) => [...scrim.matchAll(/oklch\((?:calc\([^)]*\)\)|[\d.]+%) (?:calc\()?([\d.]+)/g)].map(m => Number(m[1]))
    expect(Math.max(...chromas(lineScrim(['#e2001a'], 'wash')))).toBeLessThanOrEqual(0.04)
    expect(Math.max(...chromas(lineScrim(['#e2001a'])))).toBeGreaterThan(0.04)
  })

  it('blends in oklch', () => {
    expect(lineScrim(['#118f4a'])).toContain('in oklch')
  })
})

describe('lineInk', () => {
  const parse = (ink: string) => {
    const [, l, c, h] = ink.match(/oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)/)!.map(Number)
    return { l: l!, c: c!, h: h! }
  }

  it('is plain text without colours', () => {
    expect(lineInk([])).toBeNull()
  })

  it('inks a one-line station in a deep tone of its line', () => {
    expect(parse(lineInk(['#e2001a', '#E2001A'])!).l).toBe(40)
  })

  it('gives agreeing lines a deep tone of their shared hue', () => {
    // Two TJ corridor greens.
    const ink = parse(lineInk(['#1fa149', '#4cb050'])!)
    expect(ink.l).toBe(40)
    expect(ink.h).toBeGreaterThan(130)
    expect(ink.h).toBeLessThan(150)
  })

  it('gives clashing lines a tinted neutral, not a colour', () => {
    // Manggarai: navy, red, light blue.
    const ink = parse(lineInk(['#26215c', '#e2001a', '#1ebbee'])!)
    expect(ink.l).toBe(27)
    expect(ink.c).toBeLessThan(0.035)
  })

  it('all but drops the cast for opposite hues, whose average means nothing', () => {
    const ink = parse(lineInk(['#e2001a', '#00a5b5'])!)
    expect(ink.c).toBeLessThan(0.02)
  })

  it('keeps yellow warm instead of olive: lighter, nudged toward orange', () => {
    const yellow = hexToOklch('#f6c700')!
    const ink = parse(lineInk(['#f6c700'])!)
    expect(ink.l).toBe(50)
    expect(ink.h).toBeLessThan(yellow.h)
  })
})

describe('lineStroke', () => {
  it('leaves a colour that already shows on dark alone', () => {
    expect(lineStroke('#25b8eb')).toBe('#25b8eb')
  })

  it('lifts a dark line only through --dark, more the darker it is', () => {
    const lift = (hex: string) => Number(lineStroke(hex).match(/var\(--dark, 0\) \* ([\d.]+)%/)![1])
    expect(lift('#26215c')).toBeGreaterThan(lift('#89070e'))
    expect(lineStroke('#26215c')).toContain('#26215c')
  })
})

it('keeps the map wash light in every theme', () => {
  expect(lineScrim(['#e2001a'], 'wash')).not.toContain('var(')
})
