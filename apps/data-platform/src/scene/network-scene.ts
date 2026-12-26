/** Turn NETWORK into world-space instance data. No GL calls. The map lies on y=0, centred on the origin. */
import { NETWORK, type NetNode } from '../network'
import { WORDMARK_CELLS, WORDMARK_SIZE } from '../wordmark'
import { exitStep, octRoute, type GridCell, type Step } from './octilinear'

/** Cells between the network and the wordmark. Must keep the letters inside the field. */
const WORDMARK_GAP = 4

/** World units per cell. worldX = (col - cols/2) * CELL. */
export const CELL = 1

/** In world units. */
export const FIELD_COLOR: [number, number, number] = hexToRgb('#20242e')
export const FIELD_RADIUS = 0.11
export const LINE_DOT_RADIUS = 0.21
export const STATION_RADIUS = 0.28
export const TRAIN_RADIUS = 0.29

export const TRAINS_PER_LINE = 2
export const TRAIN_STEP_MS = 90

/** The topology beat's highlight, on Lin Cikarang. */
export const HIGHLIGHT_CHAIN = [
  'KCI-SUDB', // Sudirman Baru
  'KCI-SUD', // Sudirman
  'KCI-MRI', // Manggarai (interchange)
  'KCI-MTR' // Matraman
] as const

/** The tarif beat, Blok M to Dukuh Atas, sliced from the real line. Falls back to its ends. */
export const MRT_FARE_FROM = 'MRTJ-BLM'
export const MRT_FARE_TO = 'MRTJ-DKA'

function mrtCorridor(): readonly string[] {
  const seg = NETWORK.lines.find(l => l.code === 'M')?.segments[0]
  if (!seg) return [MRT_FARE_FROM, MRT_FARE_TO]
  const a = seg.indexOf(MRT_FARE_FROM)
  const b = seg.indexOf(MRT_FARE_TO)
  if (a < 0 || b < 0) return [MRT_FARE_FROM, MRT_FARE_TO]
  return seg.slice(Math.min(a, b), Math.max(a, b) + 1)
}

const MRT_CORRIDOR: readonly string[] = mrtCorridor()

/** What to highlight. All sets are built once and swapped at runtime. */
export type HighlightId
  = 'none' | 'cikarang' | 'mrt-lbb-bhi' | 'rasuna' | 'rute' | 'jpm-transfer'
    | 'rail-kci' | 'rail-mrtj' | 'rail-lrtj' | 'rail-lrtjbdb'

/** The info-stasiun beat. Light the whole run; one station would be lost. */
const RASUNA_RUN = [
  'LRTJBDB-DKA', // Dukuh Atas
  'LRTJBDB-SET', // Setiabudi
  'LRTJBDB-RAS', // Rasuna Said
  'LRTJBDB-KUA', // Kuningan
  'LRTJBDB-PAN' // Pancoran
] as const

/** The rute beat. Two runs, so the walk between them stays dark. */
const RUTE_LEG_LRT = [
  'LRTJBDB-PAN', // Pancoran
  'LRTJBDB-CKK' // Cikoko, a 600 m walk from here
] as const
const RUTE_LEG_KRL = [
  'KCI-CW', // Cawang, to here
  'KCI-DRN', // Duren Kalibata
  'KCI-PSMB', // Pasar Minggu Baru
  'KCI-PSM' // Pasar Minggu
] as const

/** The jpm beat. Two runs, since no track joins them; the structure unfolds in the gap. */
const JPM_LEG_KRL = [
  'KCI-SUDB', // Sudirman Baru
  'KCI-SUD' // Sudirman, where the paid gate is
] as const
const JPM_LEG_LRT = [
  'LRTJBDB-DKA', // Dukuh Atas, one level up
  'LRTJBDB-SET' // Setiabudi
] as const

/** An operator's segments, from NETWORK. Match the `operator` field; 'LRTJ-' is a prefix of 'LRTJBDB-'. */
function railOperatorRuns(operator: string): readonly (readonly string[])[] {
  return NETWORK.lines
    .filter(line => line.operator === operator)
    .flatMap(line => line.segments.filter(seg => seg.length >= 2))
}

/** Runs to highlight per subject. Dots light within a run, never between runs. */
const HIGHLIGHT_SETS: Record<Exclude<HighlightId, 'none'>, readonly (readonly string[])[]> = {
  'cikarang': [HIGHLIGHT_CHAIN],
  'mrt-lbb-bhi': [MRT_CORRIDOR],
  'rasuna': [RASUNA_RUN],
  'rute': [RUTE_LEG_LRT, RUTE_LEG_KRL],
  'jpm-transfer': [JPM_LEG_KRL, JPM_LEG_LRT],
  'rail-kci': railOperatorRuns('KCI'),
  'rail-mrtj': railOperatorRuns('MRTJ'),
  'rail-lrtj': railOperatorRuns('LRTJ'),
  'rail-lrtjbdb': railOperatorRuns('LRTJBDB')
}

/** Highlight flags per instance. */
export interface HighlightSet {
  dots: Float32Array
  stations: Float32Array
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

/** Packed arrays per pass. World units, colours 0..1. */
export interface FieldInstances {
  offsets: Float32Array // vec3
  isLogo: Float32Array // 0 or 1, cells of the wordmark
  count: number
}

export interface DotInstances {
  offsets: Float32Array // vec3
  colors: Float32Array // vec3, line colour
  radii: Float32Array // float
  order: Float32Array // 0..1, draw-in order
  count: number
}

export interface StationInstances {
  offsets: Float32Array // vec3
  radii: Float32Array // float
  count: number
}

/** The points a train rides: the line's longest route. */
export interface TrainRoute {
  color: [number, number, number]
  points: Vec3[]
}

export interface NetworkScene {
  field: FieldInstances
  dots: DotInstances
  stations: StationInstances
  /** One set is uploaded at a time. */
  highlights: Map<HighlightId, HighlightSet>
  trainRoutes: TrainRoute[]
  stationWorld: Map<string, Vec3>
  /** The network's bounds, for framing. */
  bounds: { min: Vec3, max: Vec3, center: Vec3 }
  /** The wordmark's place, for the footer. */
  wordmark: { center: Vec3, halfX: number, halfZ: number }
  cols: number
  rows: number
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

function cellToWorld(col: number, row: number, cols: number, rows: number): Vec3 {
  return {
    x: (col - cols / 2) * CELL,
    y: 0,
    z: (row - rows / 2) * CELL
  }
}

function cellKey(c: GridCell): string {
  return `${c.col},${c.row}`
}

/**
 * Walk a run of stations into lattice cells, carrying the bearing along. Every pass must use this,
 * or highlights miss the lit dots.
 */
function runCells(
  run: readonly string[],
  cellOf: (stationId: string) => GridCell | undefined
): GridCell[] {
  const cells: GridCell[] = []
  let entry: Step | null = null
  for (let i = 0; i < run.length - 1; i++) {
    const a = cellOf(run[i]!)
    const b = cellOf(run[i + 1]!)
    if (!a || !b) continue
    // The first pair has no bearing yet, so look one station ahead.
    let exit: Step | null = null
    if (entry === null) {
      const c = i + 2 < run.length ? cellOf(run[i + 2]!) : undefined
      if (c && (c.col !== b.col || c.row !== b.row)) {
        exit = { dc: Math.sign(c.col - b.col), dr: Math.sign(c.row - b.row) }
      }
    }
    const route = octRoute(a, b, entry, exit)
    for (const c of route) {
      const last = cells[cells.length - 1]
      if (!last || last.col !== c.col || last.row !== c.row) cells.push(c)
    }
    // Keep the bearing when the pair didn't move.
    entry = exitStep(route) ?? entry
  }
  return cells
}

export function buildScene(): NetworkScene {
  const cols = NETWORK.grid.cols
  const rows = NETWORK.grid.rows

  const nodeById = new Map<string, NetNode>()
  const stationCells = new Map<string, GridCell>()
  const stationWorld = new Map<string, Vec3>()
  for (const node of NETWORK.nodes) {
    nodeById.set(node.id, node)
    stationCells.set(node.id, { col: node.col, row: node.row })
    stationWorld.set(node.id, cellToWorld(node.col, node.row, cols, rows))
  }

  // Cells per subject. Never join runs; the gap stays dark.
  const highlightCells = new Map<HighlightId, Set<string>>()
  const highlightStations = new Map<HighlightId, Set<string>>()
  for (const [id, runs] of Object.entries(HIGHLIGHT_SETS) as [HighlightId, readonly (readonly string[])[]][]) {
    const cells = new Set<string>()
    const stations = new Set<string>()
    for (const run of runs) {
      for (const stationId of run) stations.add(stationId)
      // The same walker as the lit dots.
      for (const c of runCells(run, id => stationCells.get(id))) cells.add(cellKey(c))
    }
    highlightCells.set(id, cells)
    highlightStations.set(id, stations)
  }

  // Line dots, one per cell and colour. Also find each colour's longest route.
  const litOffsets: number[] = []
  const litColors: number[] = []
  const litRadii: number[] = []
  const litOrder: number[] = []
  // Each dot's cell, in order, for the highlight sets.
  const litCellKeys: string[] = []
  const litKeys = new Set<string>()
  const routesByColor = new Map<string, GridCell[]>()
  const colorRgb = new Map<string, [number, number, number]>()

  for (const line of NETWORK.lines) {
    const rgb = hexToRgb(line.color)
    colorRgb.set(line.color, rgb)
    const lineRoute: GridCell[] = []
    // Restart at each segment; they don't join up.
    for (const seg of line.segments) {
      for (const c of runCells(seg, id => stationCells.get(id))) {
        const last = lineRoute[lineRoute.length - 1]
        if (!last || last.col !== c.col || last.row !== c.row) lineRoute.push(c)
      }
    }
    const total = Math.max(lineRoute.length, 1)
    lineRoute.forEach((c, i) => {
      const key = `${c.col},${c.row}:${line.color}`
      if (litKeys.has(key)) return
      litKeys.add(key)
      const w = cellToWorld(c.col, c.row, cols, rows)
      litOffsets.push(w.x, w.y, w.z)
      litColors.push(rgb[0], rgb[1], rgb[2])
      litRadii.push(LINE_DOT_RADIUS)
      litOrder.push(i / total)
      litCellKeys.push(cellKey(c))
    })
    const existing = routesByColor.get(line.color)
    if (!existing || lineRoute.length > existing.length) {
      routesByColor.set(line.color, lineRoute)
    }
  }

  // Stations, all alike. Skip waypoints; they aren't stations.
  const stOffsets: number[] = []
  const stRadii: number[] = []
  const stIds: string[] = []
  for (const node of NETWORK.nodes) {
    if (node.waypoint) continue
    const w = stationWorld.get(node.id)!
    stOffsets.push(w.x, w.y, w.z)
    stRadii.push(STATION_RADIUS)
    stIds.push(node.id)
  }

  // 'none' stays all zero.
  const highlights = new Map<HighlightId, HighlightSet>()
  highlights.set('none', {
    dots: new Float32Array(litCellKeys.length),
    stations: new Float32Array(stIds.length)
  })
  for (const id of Object.keys(HIGHLIGHT_SETS) as Exclude<HighlightId, 'none'>[]) {
    const cells = highlightCells.get(id)!
    const stations = highlightStations.get(id)!
    highlights.set(id, {
      dots: Float32Array.from(litCellKeys, k => (cells.has(k) ? 1 : 0)),
      stations: Float32Array.from(stIds, s => (stations.has(s) ? 1 : 0))
    })
  }

  // The background field. Wider than tall, for wide screens.
  const FIELD_MARGIN_X = 70
  const FIELD_MARGIN_Z = 24
  const fieldOffsets: number[] = []
  // The field's only per-dot value; fixed after build.
  const fieldIsLogo: number[] = []

  // Below the network, where nothing else is drawn.
  const logoLeft = Math.round((cols - WORDMARK_SIZE.cols) / 2)
  const logoTop = rows + WORDMARK_GAP
  const logoCells = new Set(
    WORDMARK_CELLS.map(([c, r]) => `${logoLeft + c},${logoTop + r}`)
  )

  for (let col = -FIELD_MARGIN_X; col < cols + FIELD_MARGIN_X; col++) {
    for (let row = -FIELD_MARGIN_Z; row < rows + FIELD_MARGIN_Z; row++) {
      const w = cellToWorld(col, row, cols, rows)
      fieldOffsets.push(w.x, w.y, w.z)
      fieldIsLogo.push(logoCells.has(`${col},${row}`) ? 1 : 0)
    }
  }

  // Each colour's longest route, 4 cells or more.
  const trainRoutes: TrainRoute[] = []
  for (const [color, route] of routesByColor) {
    if (route.length < 4) continue
    const rgb = colorRgb.get(color)!
    const points = route.map(c => cellToWorld(c.col, c.row, cols, rows))
    trainRoutes.push({ color: rgb, points })
  }

  // Bounds from real stations only. Every camera pose depends on them.
  const min: Vec3 = { x: Infinity, y: 0, z: Infinity }
  const max: Vec3 = { x: -Infinity, y: 0, z: -Infinity }
  for (const id of stIds) {
    const w = stationWorld.get(id)!
    min.x = Math.min(min.x, w.x)
    min.z = Math.min(min.z, w.z)
    max.x = Math.max(max.x, w.x)
    max.z = Math.max(max.z, w.z)
  }
  const center: Vec3 = { x: (min.x + max.x) / 2, y: 0, z: (min.z + max.z) / 2 }

  return {
    field: {
      offsets: new Float32Array(fieldOffsets),
      isLogo: new Float32Array(fieldIsLogo),
      count: fieldOffsets.length / 3
    },
    dots: {
      offsets: new Float32Array(litOffsets),
      colors: new Float32Array(litColors),
      radii: new Float32Array(litRadii),
      order: new Float32Array(litOrder),
      count: litOffsets.length / 3
    },
    stations: {
      offsets: new Float32Array(stOffsets),
      radii: new Float32Array(stRadii),
      count: stOffsets.length / 3
    },
    highlights,
    trainRoutes,
    stationWorld,
    bounds: { min, max, center },
    wordmark: {
      center: cellToWorld(
        logoLeft + WORDMARK_SIZE.cols / 2,
        logoTop + WORDMARK_SIZE.rows / 2,
        cols,
        rows
      ),
      halfX: WORDMARK_SIZE.cols / 2,
      halfZ: WORDMARK_SIZE.rows / 2
    },
    cols,
    rows
  }
}
