import type { AreaKind, IconName, LineType, TextStyle } from '../model/types'
import type { FontName } from './text'

/** Measurements in world units, 1:1 with the FDTJ sheet's points (docs/fdtj-map-maker.md). */
export const INK = '#1B1B1B'
export const WHITE = '#FFFFFF'

export const LINE: Record<LineType, { width: number, outline: number }> = {
  rail: { width: 25, outline: 34 },
  local: { width: 20, outline: 28 },
  highspeed: { width: 20, outline: 28 },
  brt: { width: 15, outline: 20 },
  bus: { width: 15, outline: 20 }
}

/** For lines paler than `below` against white: a darker edge inside the track, as a share of its width, and inside rings. `dash` keeps high-speed dashes from hiding the colour. */
export const EDGE = { below: 1.45, contrast: 3, track: 0.1, ring: 2, badge: 2.5, dash: 6 }

/** Dash and gap lengths. `fade` is how solid a planned stop is on track in service. */
export const PLANNED = { on: 40, off: 10, tint: 0.18, text: '#C4C4C4', ring: '#D5D5D5', fade: 0.45 }
export const EXPRESS = { on: 11.5, off: 11.5, width: 4 }

/** Line codes along the track; `every` is how far apart they repeat, `clear` the room kept at each end, `gapPast` the gap where they run past a station. */
export const BESIDE = { size: 35, leading: 30, gap: 5, gapPast: 10, every: 1100, clear: 28 }

/** The dashes inside high-speed track. */
export const HIGHSPEED = { width: 13, on: 50, off: 10, color: '#EEF0EE' }

export const RAIL_MARKER = { outer: 22, inner: 18 }
/** A rounded square; `half` is its size without the rounding. */
export const LOCAL_MARKER = { half: 11.5, outer: 10, inner: 6 }
export const HIGHSPEED_MARKER = { outer: 20.5, inner: 15.5 }
export const BRT_MARKER = { outer: 13.4, inner: 8.9 }

/** One-way stop, from flat back to tip. */
export const ARROW_MARKER = { width: 25, length: 28, ring: 4 }
/** A closed station: a grey ring around a cross. `brt` is its scale there. */
export const CLOSED_MARKER = { brt: 0.8, outer: 20.6, inner: 14.8, arm: 14.6, stroke: 6, ring: '#888A8A', cross: '#E51F30' }
/** A station no line stops at yet. */
export const LOOSE_MARKER = { radius: 12, color: '#8A9094' }

export const LINK_WIDTH = 27
export const LINK_RADIUS = 45
/** Grey band behind rail markers that belong to one station. */
export const BAND = { width: 38, color: '#8A9094' }

export const MARKER_TEXT = { code: 12.7, number: 17.5, widest: 28, codeUp: 3.8, numberDown: 11.8 }

export const LABEL: Record<'rail' | 'brt', { size: number, leading: number, gap: number }> = {
  rail: { size: 50, leading: 46, gap: 9 },
  brt: { size: 40, leading: 35, gap: 10 }
}
export const HALO = 4.5

export const AREA_COLOR: Record<Exclude<AreaKind, 'connection'>, string> = {
  water: '#C2C6D5',
  river: '#C2C6D5',
  park: '#C9E9A7',
  countryside: '#F2FAE8',
  land: '#F6F7F5',
  landmark: '#CFC6AE',
  airport: '#DDDEDB',
  border: '#C8CBCB'
}
export const BORDER_WIDTH = 22.7
export const AREA_RADIUS = 60
/** Double border over diagonal stripes; `every` is measured across them. */
export const CONNECTION = { border: 19, line: 5, color: '#B3B4B3', stripe: '#E2E3E2', width: 13.5, every: 23, radius: 45 }

export const TEXT: Record<TextStyle, { font: FontName, size: number, leading: number, color: string, halo: number }> = {
  district: { font: 'italic', size: 74, leading: 75, color: '#9C9EA0', halo: 0 },
  water: { font: 'bold-italic', size: 60, leading: 62, color: '#3A77C4', halo: HALO },
  place: { font: 'narrow-bold', size: 40, leading: 38, color: INK, halo: HALO },
  note: { font: 'bold-italic', size: 30, leading: 32, color: '#B3B4B3', halo: HALO }
}

/** Landmark icons: a rounded square, with the drawing `glyph` across. */
export const ICON = { size: 62, radius: 7, glyph: 50, color: '#051C2C' }

export const ICON_LABELS: Record<IconName, string> = {
  bus: 'Bus Terminal',
  train: 'Intercity Rail',
  lrt: 'Light Rail',
  airport: 'Airport',
  ferry: 'Ferry',
  stadium: 'Stadium',
  park: 'Park',
  museum: 'Museum',
  monument: 'Monument',
  hospital: 'Hospital',
  university: 'University',
  shopping: 'Shopping',
  zoo: 'Zoo'
}

export const RAIL_BADGE = { radius: 46, ring: 12.5, text: 52.6, gap: 14 }
export const BRT_BADGE = { width: 85, height: 42, text: 32.4, gap: 10 }

export const PALETTE = [
  '#EE2733', '#50C5F0', '#272C62', '#CB1C52', '#F25929', '#E73A96', '#8CC63F', '#B5532B',
  '#2A4FA5', '#206C3F', '#D8232F', '#3DB851', '#6E3083', '#49295F', '#F9B233', '#009FA6'
]

/** The title bar, line list and legend. */
export const SHEET = {
  margin: 120, pad: 90, bar: '#051C2C', subtitle: '#C6D0D6', panel: '#F3F5F6',
  title: { least: 90, most: 220 },
  row: 78, sample: 118, middle: 46, text: 42, heading: 50, gap: 90,
  /** How large a map is, as the side of a square, when all this starts growing with it. */
  grows: 5500
}
