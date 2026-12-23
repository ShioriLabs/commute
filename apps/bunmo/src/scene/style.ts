import type { LineType } from '../model/types'

/** Measurements in world units, 1:1 with the FDTJ sheet's points (docs/fdtj-map-maker.md). */
export const INK = '#1B1B1B'
export const WHITE = '#FFFFFF'

export const LINE: Record<LineType, { width: number, outline: number }> = {
  rail: { width: 25, outline: 34 },
  brt: { width: 15, outline: 20 }
}

export const RAIL_MARKER = { outer: 22, inner: 18 }
export const BRT_MARKER = { outer: 13.4, inner: 8.9 }

/** A station no line stops at yet. */
export const LOOSE_MARKER = { radius: 12, color: '#8A9094' }

export const LINK_WIDTH = 27
export const LINK_RADIUS = 45
/** Grey band behind rail markers that belong to one station. */
export const BAND = { width: 38, color: '#8A9094' }

export const MARKER_TEXT = { code: 12.5, number: 18.5, codeUp: 3.8, numberDown: 11.8 }

export const LABEL: Record<LineType, { size: number, leading: number, gap: number }> = {
  rail: { size: 50, leading: 46, gap: 9 },
  brt: { size: 39, leading: 36, gap: 10 }
}
export const HALO = 4.5

export const RAIL_BADGE = { radius: 46, ring: 12.5, text: 62, narrowText: 56, gap: 14 }
export const BRT_BADGE = { width: 85, height: 42, text: 32, gap: 10 }

export const PALETTE = [
  '#EE2733', '#50C5F0', '#272C62', '#CB1C52', '#F25929', '#E73A96', '#8CC63F', '#B5532B',
  '#2A4FA5', '#206C3F', '#D8232F', '#3DB851', '#6E3083', '#49295F', '#F9B233', '#009FA6'
]
