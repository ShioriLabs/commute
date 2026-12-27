import { describe, expect, it } from 'vitest'
import { buildBuffers } from './buffers'

describe('text', () => {
  it('draws the halos of every row before any letter', () => {
    const row = { kind: 'text', font: 'narrow', size: 40, color: '#000000', halo: 4 } as const
    const { text } = buildBuffers([{ ...row, at: { x: 0, y: 0 }, text: 'Forger' }, { ...row, at: { x: 0, y: 38 }, text: 'CBD' }])
    const reds = Array.from({ length: text.count }, (_, i) => text.color[i * 16])
    expect(reds).toEqual([...Array<number>(9).fill(255), ...Array<number>(9).fill(0)])
  })

  it('keeps text in order around other shapes', () => {
    const row = { kind: 'text', font: 'narrow', size: 40, text: 'A', color: '#000000', halo: 4 } as const
    const { batches } = buildBuffers([{ ...row, at: { x: 0, y: 0 } }, { kind: 'disc', at: { x: 0, y: 0 }, radius: 5, inner: 0, color: '#000000' }, { ...row, at: { x: 0, y: 0 } }])
    expect(batches.map(b => [b.kind, b.count])).toEqual([['text', 2], ['shape', 1], ['text', 2]])
  })
})
