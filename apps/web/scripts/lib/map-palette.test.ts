import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { pairPalette, rewriteHexes } from './map-palette'

const line = (c: string, x: number, w = 25) => ({ c, w, pts: [[x, 0], [x, 100]] })

describe('pairPalette', () => {
  it('pairs strokes by position, not colour', () => {
    const shift = pairPalette([line('#CF0E33', 0), line('#51BAD5', 500)], [line('#CC1C4E', 3), line('#50C3F1', 502)])
    expect([...shift.mapping]).toEqual([['#CF0E33', '#CC1C4E'], ['#51BAD5', '#50C3F1']])
    expect(shift.conflicts).toEqual([])
  })

  it('ignores redrawn strokes and brand-new ones', () => {
    const shift = pairPalette([line('#111111', 0)], [line('#111111', 2), line('#222222', 900)])
    expect(shift.mapping.size).toBe(0)
  })

  it('refuses two colours merging into one', () => {
    const shift = pairPalette([line('#AA0000', 0), line('#BB0000', 500)], [line('#CC0000', 0), line('#CC0000', 500)])
    expect(shift.conflicts).toHaveLength(1)
  })

  it('does not pair a BRT stroke with a rail one', () => {
    const shift = pairPalette([line('#AA0000', 0, 15)], [line('#BB0000', 0, 25)])
    expect(shift.pairs).toBe(0)
  })
})

describe('rewriteHexes', () => {
  it('swaps in one pass, keeping case', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'palette-'))
    const file = path.join(dir, 'map-x.ts')
    writeFileSync(file, `const a = '#AA0000'; const b = '#bb0000'; const c = '#AA00001'`)
    rewriteHexes([file], new Map([['#AA0000', '#BB0000'], ['#BB0000', '#CC0000']]))
    expect(readFileSync(file, 'utf8')).toBe(`const a = '#BB0000'; const b = '#cc0000'; const c = '#AA00001'`)
  })
})
