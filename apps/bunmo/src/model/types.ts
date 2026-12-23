export const GRID = 50

export type LineType = 'rail' | 'brt'

export const LABEL_SIDES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const
export type LabelSide = typeof LABEL_SIDES[number]

export interface Station {
  name: string
  label: LabelSide
}

/** A grid point lines run through: a plain bend, or a station. */
export interface MapNode {
  id: string
  x: number
  y: number
  station?: Station
}

export const BADGES = ['both', 'start', 'end', 'none'] as const
export type Badges = typeof BADGES[number]

export interface Line {
  id: string
  code: string
  name: string
  color: string
  type: LineType
  /** Node ids in order. A loop repeats its first node at the end. */
  path: string[]
  /** Station number by node id. */
  numbers: Record<string, string>
  /** Stations this line runs through without stopping. */
  skips: string[]
  /** Which termini carry the line's badge. */
  badges: Badges
}

/** An interchange bar between two separate stations. */
export interface Link {
  id: string
  a: string
  b: string
}

/** A hand-set arrangement of lines sharing track, left to right. */
export interface TrackOrder {
  order: string[]
  /** The line that stays on the grid. */
  anchor: string
}

export interface MapDoc {
  version: 1
  name: string
  nodes: Record<string, MapNode>
  /** Bottom to top: later lines are drawn over earlier ones of the same type. */
  lines: Line[]
  links: Link[]
  /** Keyed by segment (see segmentKey). */
  trackOrders: Record<string, TrackOrder>
}

export interface Point { x: number, y: number }

export function emptyMap(): MapDoc {
  return { version: 1, name: 'Untitled map', nodes: {}, lines: [], links: [], trackOrders: {} }
}

export function segmentKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

export function isLoop(path: string[]): boolean {
  return path.length > 2 && path[0] === path[path.length - 1]
}

let counter = 0
export function newId(prefix: string): string {
  counter++
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}`
}
