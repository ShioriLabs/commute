import { describe, expect, it } from 'vitest'
import { MAX_IMPULSES, pressRadius, RIPPLE_MS, stepImpulses, surfaceFrame, type ImpulseState } from './map-surface-impulse'

const press = (over: Partial<Extract<ImpulseState, { kind: 'press' }>> = {}): ImpulseState =>
  ({ kind: 'press', id: 1, x: 10, y: 20, radius: 48, released: false, depth: 0, velocity: 0, ...over })

function run(impulses: ImpulseState[], ms: number, frameMs = 16) {
  let now = 0
  const depths: number[] = []
  for (let t = 0; t < ms; t += frameMs) {
    now += frameMs
    impulses = stepImpulses(impulses, now, frameMs)
    const p = impulses.find(i => i.kind === 'press')
    depths.push(p?.kind === 'press' ? p.depth : NaN)
  }
  return { impulses, depths }
}

describe('press', () => {
  it('sinks to full depth within ~120ms and holds there while pressed', () => {
    const { impulses, depths } = run([press()], 600)
    expect(depths[7]).toBeGreaterThan(0.9)
    expect(Math.max(...depths)).toBeLessThanOrEqual(1.0001)
    expect(impulses).toHaveLength(1)
  })

  it('springs back with one small overshoot, then is dropped', () => {
    const { depths, impulses } = run([press({ released: true, depth: 1 })], 1000)
    const lowest = Math.min(...depths.filter(d => !Number.isNaN(d)))
    expect(lowest).toBeLessThan(0)
    expect(lowest).toBeGreaterThan(-0.15)
    expect(impulses).toHaveLength(0)
  })

  it('stays stable across a long stall', () => {
    const [stepped] = stepImpulses([press()], 2000, 2000)
    expect(stepped.kind === 'press' && Number.isFinite(stepped.depth) && stepped.depth <= 1.0001).toBe(true)
  })

  it('sizes to the shape, within bounds', () => {
    expect(pressRadius(0)).toBe(40)
    expect(pressRadius(30)).toBe(54)
    expect(pressRadius(500)).toBe(60)
  })
})

describe('ripple', () => {
  it('lives for RIPPLE_MS with progress clamped to 0..1', () => {
    const ripple: ImpulseState = { kind: 'ripple', id: 2, x: 0, y: 0, start: 100 }
    expect(surfaceFrame([ripple], 50)[0].amount).toBe(0)
    expect(surfaceFrame([ripple], 100 + RIPPLE_MS / 2)[0].amount).toBeCloseTo(0.5)
    expect(stepImpulses([ripple], 100 + RIPPLE_MS - 1, 16)).toHaveLength(1)
    expect(stepImpulses([ripple], 100 + RIPPLE_MS, 16)).toHaveLength(0)
  })
})

it('hands the renderer at most MAX_IMPULSES, newest kept', () => {
  const many: ImpulseState[] = Array.from({ length: 6 }, (_, i) => ({ kind: 'ripple', id: i, x: i, y: 0, start: 0 }))
  const frame = surfaceFrame(many, 10)
  expect(frame).toHaveLength(MAX_IMPULSES)
  expect(frame.at(-1)!.x).toBe(5)
})
