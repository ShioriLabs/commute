import { describe, expect, it } from 'vitest'
import {
  canPush,
  deckGeometry,
  deckZ,
  MAX_PANE_STACK_DEPTH,
  paneKey,
  paneUrl,
  type PaneDescriptor,
  type StackedPane
} from './model'

const station: PaneDescriptor = { kind: 'station', operator: 'KCI', code: 'MRI' }
const timetable: PaneDescriptor = { kind: 'timetable', operator: 'KCI', code: 'MRI' }
const lineDetail: PaneDescriptor = { kind: 'line', operator: 'KCI', code: 'C' }

function stacked(pane: PaneDescriptor, exiting = false): StackedPane {
  return { key: paneKey(pane), exiting }
}

describe('paneUrl', () => {
  it('maps a station onto its canonical route', () => {
    expect(paneUrl(station)).toBe('/stations/KCI/MRI')
  })

  it('maps a timetable onto the station route plus /timetable', () => {
    expect(paneUrl(timetable)).toBe('/stations/KCI/MRI/timetable')
  })

  it('maps a line onto its own route, not a station one', () => {
    expect(paneUrl(lineDetail)).toBe('/lines/KCI/C')
  })

  it('passes operator and code through untouched', () => {
    // Halte codes have hyphens, and case matters.
    expect(paneUrl({ kind: 'station', operator: 'TJ', code: 'H00037C-b' }))
      .toBe('/stations/TJ/H00037C-b')
  })
})

describe('paneKey', () => {
  it('separates the two kinds for the same station', () => {
    expect(paneKey(station)).not.toBe(paneKey(timetable))
  })

  it('separates two stations of the same kind', () => {
    expect(paneKey(station)).not.toBe(paneKey({ kind: 'station', operator: 'KCI', code: 'THB' }))
  })

  it('separates a line from a station that shares its code', () => {
    // A line and a station can share a code.
    expect(paneKey(lineDetail)).not.toBe(paneKey({ kind: 'station', operator: 'KCI', code: 'C' }))
  })
})

describe('deckGeometry', () => {
  it('leaves the top card exactly where it is', () => {
    // A single card must never move.
    expect(deckGeometry(0)).toEqual({ x: 0, scale: 1 })
  })

  it('pushes each deeper card further left and smaller', () => {
    const slots = Array.from({ length: MAX_PANE_STACK_DEPTH + 1 }, (_, i) => deckGeometry(i))
    for (let i = 1; i < slots.length; i++) {
      expect(slots[i].x).toBeLessThan(slots[i - 1].x)
      expect(slots[i].scale).toBeLessThan(slots[i - 1].scale)
    }
  })

  it('keeps the deepest reachable card on screen', () => {
    // A card must stay on screen.
    const CARD_LEFT_INSET_PX = 16
    expect(CARD_LEFT_INSET_PX + deckGeometry(MAX_PANE_STACK_DEPTH).x).toBeGreaterThan(0)
  })

  it('clamps past the depth cap rather than running off screen', () => {
    expect(deckGeometry(MAX_PANE_STACK_DEPTH + 5)).toEqual(deckGeometry(MAX_PANE_STACK_DEPTH))
  })

  it('clamps a negative depth to the top slot', () => {
    expect(deckGeometry(-1)).toEqual(deckGeometry(0))
  })
})

describe('deckZ', () => {
  it('paints a covering card over the one it covers', () => {
    // Never leave it to the DOM's order.
    expect(deckZ(0)).toBeGreaterThan(deckZ(1))
  })

  it('orders every reachable depth, nearest to front', () => {
    const zs = Array.from({ length: MAX_PANE_STACK_DEPTH + 1 }, (_, i) => deckZ(i))
    for (let i = 1; i < zs.length; i++) {
      expect(zs[i]).toBeLessThan(zs[i - 1])
    }
  })

  it('keeps the whole deck inside its own layer', () => {
    // Must stay below --z-index-map-morph.
    const LAYER_GAP = 10
    expect(deckZ(0)).toBeLessThan(LAYER_GAP)
    expect(deckZ(MAX_PANE_STACK_DEPTH)).toBeGreaterThanOrEqual(0)
  })

  it('clamps past the depth cap rather than sinking below the layer', () => {
    expect(deckZ(MAX_PANE_STACK_DEPTH + 5)).toBe(deckZ(MAX_PANE_STACK_DEPTH))
  })

  it('clamps a negative depth to the top card', () => {
    expect(deckZ(-1)).toBe(deckZ(0))
  })
})

describe('canPush', () => {
  it('allows the first push onto a bare base card', () => {
    expect(canPush([], timetable)).toBe(true)
  })

  it('refuses once the stack is at the depth cap', () => {
    /** When full, callers navigate instead. */
    const full = Array.from({ length: MAX_PANE_STACK_DEPTH }, (_, i) =>
      stacked({ kind: 'station', operator: 'KCI', code: `S${i}` }))
    expect(canPush(full, timetable)).toBe(false)
  })

  it('refuses a duplicate of the current top card', () => {
    expect(canPush([stacked(timetable)], timetable)).toBe(false)
  })

  it('refuses while any entry is animating out', () => {
    expect(canPush([stacked(station, true)], timetable)).toBe(false)
  })
})
