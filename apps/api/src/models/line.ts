import type { Operator, TransitMode } from '@commute/constants'

export interface Line {
  name: string
  lineCode: string
  colorCode: `#${string}`
  /** Set only when the line's mode differs from its operator's. utils/line.ts fills in the rest. */
  mode?: TransitMode
  /** False means the line has no page. Set on every entry of ALL_LINES. */
  searchable?: boolean
}

// Line detail (GET /lines/:operator/:lineCode), built from topology.ts.

export interface LineDetailStation {
  id: string // `${operator}-${code}`
  code: string
  name: string // formattedName ?? name
  stationNumber: string // topology `pos`, e.g. 'C13', 'b23'
  isInterchange: boolean
  /** Keys of the operator's other lines here. */
  otherLines: string[]
  /** Other operators' lines, reachable by an internal transfer. */
  transferLines: string[]
}

/**
 * TRUNK: the main path. CONTINUATION: extends the trunk's end (Bogor). RAMP: a side branch (Nambo).
 * LOOP: closes back onto the trunk (Cikarang).
 */
export type LineSegmentKind = 'TRUNK' | 'CONTINUATION' | 'RAMP' | 'LOOP'

export interface LineDetailSegment {
  kind: LineSegmentKind
  joinsAtCode: string | null // branch.fromStation; null for TRUNK
  stations: LineDetailStation[]
}

export interface LineDetail {
  operator: { code: Operator, name: string }
  line: Line
  segments: LineDetailSegment[]
}
