import { describe, expect, it } from 'vitest'
import { cubicBezierAt, linearEasing, morphStyle, type Box } from './morph'

const box = (left: number, top: number, width: number, height: number): Box =>
  ({ left, top, width, height })

/** A phone sheet and its card, from the real layout. */
const CARD = box(16, 700, 168, 128)
const SHEET = box(0, 0, 412, 915)

describe('morphStyle', () => {
  it('collapses the sheet onto the card', () => {
    const morph = morphStyle(CARD, SHEET, 0)
    expect(morph?.transform).toBe(`translate(16px, 700px) scale(${168 / 412}, ${128 / 915})`)
  })

  it('is the identity when the boxes already match', () => {
    const morph = morphStyle(SHEET, SHEET, 0)
    expect(morph?.transform).toBe('translate(0px, 0px) scale(1, 1)')
  })

  it('offsets by the difference between the two origins, not by the card alone', () => {
    // A sheet that starts lower.
    const morph = morphStyle(CARD, box(0, 55, 412, 860), 0)
    expect(morph?.transform).toContain('translate(16px, 645px)')
  })

  it('counter-scales the radius on both axes so it lands on the card value', () => {
    const morph = morphStyle(CARD, SHEET, 12)
    const scaleX = 168 / 412
    const scaleY = 128 / 915
    expect(morph?.radius).toBe(`${12 / scaleX}px / ${12 / scaleY}px`)

    // 12px on both sides once scaled.
    expect(12 / scaleX * scaleX).toBeCloseTo(12)
    expect(12 / scaleY * scaleY).toBeCloseTo(12)
  })

  it('returns null rather than an Infinity transform when a box has no area', () => {
    expect(morphStyle(CARD, box(0, 0, 0, 915), 12)).toBeNull()
    expect(morphStyle(CARD, box(0, 0, 412, 0), 12)).toBeNull()
    expect(morphStyle(box(0, 0, 0, 0), SHEET, 12)).toBeNull()
  })
})

describe('cubicBezierAt', () => {
  it('is linear for the linear curve', () => {
    expect(cubicBezierAt([0, 0, 1, 1], 0.3)).toBeCloseTo(0.3, 4)
  })

  it('pins both ends', () => {
    expect(cubicBezierAt([0, 0, 0.2, 1], 0)).toBeCloseTo(0, 6)
    expect(cubicBezierAt([0, 0, 0.2, 1], 1)).toBeCloseTo(1, 6)
  })

  it('front-loads ease-out', () => {
    // As measured in Chrome.
    expect(cubicBezierAt([0, 0, 0.2, 1], 1 / 15)).toBeCloseTo(0.22, 2)
  })
})

describe('linearEasing', () => {
  it('samples evenly including both ends', () => {
    expect(linearEasing(x => x, 4)).toBe('linear(0, 0.25, 0.5, 0.75, 1)')
  })
})
