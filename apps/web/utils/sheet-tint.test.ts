import { describe, expect, it } from 'vitest'
import { getTintFromColor } from './colors'
import { sheetBackground } from './sheet-tint'

describe('sheetBackground', () => {
  it('stays white without usable colours', () => {
    expect(sheetBackground([])).toBeNull()
    expect(sheetBackground(['#abc', 'nope'])).toBeNull()
  })

  it('uses the line cards\' pastel, not a raw line colour', () => {
    const bg = sheetBackground(['#E2001A'])!
    expect(bg).toContain(getTintFromColor('#e2001a', 0.16, 0.1))
    expect(bg.replaceAll(getTintFromColor('#e2001a', 0.16, 0.1), '')).not.toContain('#e2001a')
  })

  it('blends an interchange left to right, once per line', () => {
    const bg = sheetBackground(['#26215c', '#e2001a', '#26215C'])!
    expect(bg).toContain(`linear-gradient(to right, ${getTintFromColor('#26215c', 0.16, 0.1)}, ${getTintFromColor('#e2001a', 0.16, 0.1)})`)
  })
})
