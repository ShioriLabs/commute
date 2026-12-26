import { describe, expect, it } from 'vitest'
import { surfaceInset, type SurfaceInsetInput } from './map-surface-inset'

// A mistake here hides part of the route, without an error.

/** Same as SIDE_PANE_OCCUPIED_PX, PEEK_FRACTION and CHIP_CLEARANCE_PX. */
const base: SurfaceInsetInput = {
  isDesktop: false,
  surfaceOpen: false,
  hasPair: false,
  viewportH: 800,
  panePx: 432,
  peekFraction: 0.3,
  chipPx: 88
}

describe('surfaceInset', () => {
  it('takes a left band for an open desktop pane and nothing off the bottom', () => {
    expect(surfaceInset({ ...base, isDesktop: true, surfaceOpen: true }))
      .toEqual({ left: 432, top: 0, bottom: 0 })
  })

  it('takes nothing on desktop with no surface open and no route drawn', () => {
    // A lone pill isn't worth it.
    expect(surfaceInset({ ...base, isDesktop: true, surfaceOpen: false, hasPair: false }))
      .toEqual({ left: 0, top: 0, bottom: 0 })
  })

  it('never reserves chip clearance on desktop, where the chip does not render', () => {
    expect(surfaceInset({ ...base, isDesktop: true, hasPair: true }).bottom).toBe(0)
  })

  it('reserves the rail column off the top while no route is drawn', () => {
    // One end chosen, no pair yet.
    expect(surfaceInset({ ...base, isDesktop: true, railCardPx: 198 }))
      .toEqual({ left: 0, top: 198, bottom: 0 })
  })

  it('takes a left band for the rail column once a route is drawn', () => {
    // With a pair, it takes the left side like the pane.
    expect(surfaceInset({ ...base, isDesktop: true, hasPair: true, railCardPx: 720 }))
      .toEqual({ left: 432, top: 0, bottom: 0 })
  })

  it('keeps the left band while the column is short, if a pair is drawn', () => {
    // The map must not move when the card resizes.
    expect(surfaceInset({ ...base, isDesktop: true, hasPair: true, railCardPx: 120 }))
      .toEqual({ left: 432, top: 0, bottom: 0 })
  })

  it('does not stack the band twice when a pane is open behind the column', () => {
    // The same space, so count it once.
    expect(surfaceInset({ ...base, isDesktop: true, surfaceOpen: true, hasPair: true, railCardPx: 720 }))
      .toEqual({ left: 432, top: 0, bottom: 0 })
  })

  it('reserves nothing at the top for a bare pill', () => {
    // Only for a card that has grown.
    expect(surfaceInset({ ...base, isDesktop: true, railCardPx: 0 }).top).toBe(0)
  })

  it('takes the card off the top and the pane off the left together', () => {
    expect(surfaceInset({ ...base, isDesktop: true, surfaceOpen: true, railCardPx: 198 }))
      .toEqual({ left: 432, top: 198, bottom: 0 })
  })

  it('ignores the rail card on a phone, which has no rail', () => {
    expect(surfaceInset({ ...base, railCardPx: 198 }).top).toBe(0)
  })

  it('ignores a tall rail column on a phone too', () => {
    expect(surfaceInset({ ...base, railCardPx: 720 })).toEqual({ left: 0, top: 0, bottom: 0 })
  })

  it('takes the peek height off the bottom for an open sheet on a phone', () => {
    expect(surfaceInset({ ...base, surfaceOpen: true }))
      .toEqual({ left: 0, top: 0, bottom: 240 })
  })

  it('uses peek height regardless of how far the sheet was actually dragged', () => {
    // Always assume peek.
    expect(surfaceInset({ ...base, surfaceOpen: true, viewportH: 812 }).bottom)
      .toBe(Math.round(812 * 0.3))
  })

  it('reserves chip clearance when a pair is drawn and no sheet is open', () => {
    expect(surfaceInset({ ...base, hasPair: true }))
      .toEqual({ left: 0, top: 0, bottom: 88 })
  })

  it('reserves nothing when there is neither a pair nor a surface', () => {
    expect(surfaceInset(base)).toEqual({ left: 0, top: 0, bottom: 0 })
  })

  it('does not stack the sheet and the chip', () => {
    // The chip hides under a sheet, so never count both.
    const both = surfaceInset({ ...base, surfaceOpen: true, hasPair: true })
    expect(both.bottom).toBe(240)
  })

  it('takes the floating station header off the top of a phone with a sheet open', () => {
    expect(surfaceInset({ ...base, surfaceOpen: true, headerPx: 104 }))
      .toEqual({ left: 0, top: 104, bottom: 240 })
  })

  it('adds the docked actions to the peek', () => {
    expect(surfaceInset({ ...base, surfaceOpen: true, dockPx: 68 }).bottom).toBe(240 + 68)
  })

  it('ignores the header with no sheet open, and on desktop', () => {
    expect(surfaceInset({ ...base, headerPx: 104 }).top).toBe(0)
    expect(surfaceInset({ ...base, isDesktop: true, surfaceOpen: true, headerPx: 104 }).top).toBe(0)
  })
})
