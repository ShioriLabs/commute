import { describe, expect, it } from 'vitest'
import { easeFlight, PANEL_PX, reveal } from './flight'

describe('reveal', () => {
  const size = { width: 1600, height: 1000 }
  const view = { x: 0, y: 0, zoom: 2 }
  /** The world point under a spot on the screen. */
  const under = (x: number, y: number) => ({ x: (x - 800) / 2, y: (y - 500) / 2 })

  it('stays put when the station is in the clear', () => {
    expect(reveal(view, size, under(600, 500))).toBeNull()
  })

  it.each([['the panel', 1400, 500], ['the toolbar', 600, 40], ['the hints', 600, 970], ['the left edge', -200, 500], ['the right edge', 2500, 500]])('moves it out from %s to the middle of the free space', (_, x, y) => {
    const at = under(x, y)
    const to = reveal(view, size, at)!
    expect(to.zoom).toBe(2)
    expect(800 + (at.x - to.x) * 2).toBe((1600 - PANEL_PX) / 2)
    expect(500 + (at.y - to.y) * 2).toBe(500)
    expect(reveal(to, size, at)).toBeNull()
  })
})

it('only ever slows down on the way', () => {
  const steps = Array.from({ length: 101 }, (_, i) => easeFlight(i / 100))
  const moved = steps.slice(1).map((s, i) => s - steps[i])
  expect([easeFlight(-1), steps[0], steps[100], easeFlight(2)]).toEqual([0, 0, 1, 1])
  expect(moved.every((m, i) => m > 0 && (i === 0 || m < moved[i - 1]))).toBe(true)
})
