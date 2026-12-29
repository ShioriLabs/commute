export const GRID = 50

/** `local` and `highspeed` are trains outside the main network. `bus` is any bus that isn't BRT, and looks the same. */
export const LINE_TYPES = ['rail', 'local', 'highspeed', 'brt', 'bus'] as const
export type LineType = typeof LINE_TYPES[number]
/** Every kind of train. They share sizes, labels and layering. */
export const isRail = (type: LineType) => type !== 'brt' && type !== 'bus'

/** The slanted ones rise at 45 degrees, from above the station or up to below it. */
export const LABEL_SIDES = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw', 'slant-n', 'slant-s'] as const
export type LabelSide = typeof LABEL_SIDES[number]
export const LABEL_ALIGNS = ['left', 'center', 'right'] as const
export type LabelAlign = typeof LABEL_ALIGNS[number]

export interface Station {
  name: string
  label: LabelSide
  /** The edge its rows share, which above or below the station also lines up with the dots. Follows `label` when left out. */
  align?: LabelAlign
  /** Whether BRT numbers get a row above the name or lead it. Left out, only two or more get a row. */
  numberAbove?: boolean
  /** How far the name is moved from where `label` puts it. */
  nudge?: Point
  /** Chosen by hand, so it stays put. Others move to wherever is clearest. */
  pinned: boolean
  /** This station's ID in the app that shows the map. */
  ref?: string
  /** Trains or buses pass without stopping, on every line. */
  closed?: true
  /** Not open yet, even where the track is in service. */
  planned?: true
}

/** A grid point lines run through: a plain bend, or a station. */
export interface MapNode {
  id: string
  x: number
  y: number
  /** The radius of the curve where track bends here, for the line on the node. */
  curve?: number
  station?: Station
}

export const BADGES = ['both', 'start', 'end', 'none'] as const
export type Badges = typeof BADGES[number]

/** How a stretch of track is drawn when it isn't ordinary. */
export const SECTION_STYLES = ['express', 'planned'] as const
export type SectionStyle = typeof SECTION_STYLES[number]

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
  /** Codes to show at a station, by node id and separated by spaces. At a terminus they replace the line's own. */
  badgesAt: Record<string, string>
  /** By segment key; ordinary track is left out. */
  sections: Record<string, SectionStyle>
  /** Stations served one way only, by node id: along `path`, or against it. */
  oneWay: Record<string, 'forward' | 'back'>
  /** Whether the line's code is repeated beside its track. */
  beside: boolean
  /** What to write there instead of the code, such as "9 9A 9C". */
  besideText: string
  /** What to write there from a station on, by node id, until the next one along `path` that says otherwise. */
  besideAt: Record<string, string>
  /** Hand-placed badges by node id: the centre of each code's, from the node. */
  badgeSpots?: Record<string, Point[]>
  /** Hand-placed codes beside the track, instead of the automatic ones. */
  codes?: LineCode[]
  /** The line this one splits off from, sharing its code, colour and type. Never a branch itself. */
  branchOf?: string
}

export type NewLine = Pick<Line, 'id' | 'code' | 'name' | 'color' | 'type' | 'badges' | 'branchOf'>

export interface LineCode {
  /** Its centre. */
  x: number
  y: number
  text: string
  /** Degrees it rises towards the right. */
  turn: number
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

/** `connection` marks a change made outside the stations, as a hatched box. */
export const AREA_KINDS = ['water', 'park', 'countryside', 'land', 'landmark', 'airport', 'river', 'border', 'connection'] as const
export type AreaKind = typeof AREA_KINDS[number]

/** Drawn along their points instead of filled. They form a ring when the last point repeats the first. */
export const isStrip = (kind: AreaKind) => kind === 'river' || kind === 'border'

/** A shape under the track. */
export interface Area {
  id: string
  kind: AreaKind
  /** Corners in order; a river's or border's run along its middle. */
  points: Point[]
  /** Rivers only. */
  width: number
  /** How round its corners are, instead of the usual. */
  radius?: number
}

export const TEXT_STYLES = ['district', 'water', 'place', 'note'] as const
export type TextStyle = typeof TEXT_STYLES[number]

export const TEXT_FONTS = ['narrow', 'narrow-bold', 'bold', 'italic', 'bold-italic'] as const
export type TextFont = typeof TEXT_FONTS[number]

export interface MapText {
  id: string
  /** Its centre. */
  x: number
  y: number
  text: string
  style: TextStyle
  /** Degrees it rises towards the right. */
  turn: 0 | 45 | 90
  /** Instead of the style's own. */
  size?: number
  color?: string
  font?: TextFont
}

export const ICON_NAMES = ['bus', 'train', 'lrt', 'airport', 'ferry', 'stadium', 'park', 'museum', 'monument', 'hospital', 'university', 'shopping', 'zoo'] as const
export type IconName = typeof ICON_NAMES[number]

export interface MapIcon {
  id: string
  /** Its centre. */
  x: number
  y: number
  icon: IconName
}

/** The title bar, line list and legend around the map. */
export interface Sheet {
  shown: boolean
  /** The map's name when empty. */
  title: string
  subtitle: string
}

export interface MapDoc {
  /** 0 while the format is a draft. */
  version: 0
  name: string
  nodes: Record<string, MapNode>
  /** Bottom to top: later lines are drawn over earlier ones of the same type. */
  lines: Line[]
  links: Link[]
  /** Keyed by segment (see segmentKey). */
  trackOrders: Record<string, TrackOrder>
  /** Bottom to top. */
  areas: Area[]
  texts: MapText[]
  icons: MapIcon[]
  sheet: Sheet
}

export interface Point { x: number, y: number }

export function emptyMap(): MapDoc {
  return { version: 0, name: 'Untitled map', nodes: {}, lines: [], links: [], trackOrders: {}, areas: [], texts: [], icons: [], sheet: { shown: false, title: '', subtitle: '' } }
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
