/**
 * Bake the rail network into apps/data-platform/src/network.ts. Run `npm run
 * generate:dataplatform-network` from apps/api when topology, colours or coordinates change. Keep
 * it here: tsx needs the api tsconfig.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

// Inline this table; keep it in step with operators/{op}/lines.ts.
import { TOPOLOGY, type LineTopology, type Stop } from '../data/topology'

const __dirname = dirname(fileURLToPath(import.meta.url))
const API_SRC = resolve(__dirname, '../..') // apps/api/src
const OUT = resolve(__dirname, '../../../../data-platform/src/network.ts')

/** Snap onto a fixed lattice here, so the diagram is the same at every width. */
const GRID_COLS = 120
const GRID_INSET = 2 // cells to keep clear at the lattice edge

const RAIL_OPERATORS = ['KCI', 'MRTJ', 'LRTJ', 'LRTJBDB'] as const
/** Leave out 'A': it is skip-stop and too dark for the background. */
const RAIL_LINE_CODES = new Set(['C', 'B', 'R', 'T', 'TP', 'M', 'S', 'BK', 'CB'])
const API_BASE = 'https://api.commute.shiorilabs.id'

/** `operator:lineCode` to name and colour. Mirror operators/{op}/lines.ts. */
const LINE_META = new Map<string, { name: string, color: string }>([
  ['KCI:C', { name: 'Lin Cikarang', color: '#25B8EB' }],
  ['KCI:B', { name: 'Lin Bogor', color: '#EE3D43' }],
  ['KCI:R', { name: 'Lin Rangkasbitung', color: '#96C83E' }],
  ['KCI:T', { name: 'Lin Tangerang', color: '#C15F28' }],
  ['KCI:TP', { name: 'Lin Tanjung Priok', color: '#ED4F98' }],
  ['MRTJ:M', { name: 'Lin Utara Selatan', color: '#ca2a51' }],
  ['LRTJ:S', { name: 'Lin Selatan', color: '#F26324' }],
  ['LRTJBDB:BK', { name: 'Lin Bekasi', color: '#006838' }],
  ['LRTJBDB:CB', { name: 'Lin Cibubur', color: '#21409A' }]
])

/** Parse `stations_lat_lng.sql`. */
function parseCoords(): Map<string, { lat: number, lng: number }> {
  const sql = readFileSync(resolve(API_SRC, 'db/scripts/stations_lat_lng.sql'), 'utf8')
  const re = /latitude\s*=\s*(-?[\d.]+),\s*longitude\s*=\s*(-?[\d.]+)[^']*id\s*=\s*'([^']+)'/g
  const out = new Map<string, { lat: number, lng: number }>()
  for (const m of sql.matchAll(re)) out.set(m[3]!, { lat: parseFloat(m[1]!), lng: parseFloat(m[2]!) })
  return out
}

/** Centre of each station on the FDTJ map: the midpoint of its dumbbell. Drives the layout. */
function parseSchematicPoints(): Map<string, { sx: number, sy: number }> {
  const raw = readFileSync(resolve(API_SRC, '../../web/app/data/points.json'), 'utf8')
  const parsed = JSON.parse(raw) as { points: Array<{ id: string, ax: number, ay: number, bx: number, by: number }> }
  const out = new Map<string, { sx: number, sy: number }>()
  for (const p of parsed.points) out.set(p.id, { sx: (p.ax + p.bx) / 2, sy: (p.ay + p.by) / 2 })
  return out
}

/** Station ids that belong to a hub. */
function parseHubMembers(): Set<string> {
  const sql = readFileSync(resolve(API_SRC, 'db/scripts/hubs.sql'), 'utf8')
  const re = /INSERT OR REPLACE INTO hubStations[^;]*?VALUES\s*\('[^']*',\s*'[^']*',\s*'([^']+)'/g
  const out = new Set<string>()
  for (const m of sql.matchAll(re)) out.add(m[1]!)
  return out
}

/** Turn the operators' name formats into Title Case. */
function normalizeName(raw: string): string {
  let s = raw.trim().replace(/^Stasiun\s+/i, '')
  // Only when the source is all caps (KCI).
  if (s === s.toUpperCase()) {
    s = s
      .toLowerCase()
      .replace(/\b\w/g, c => c.toUpperCase())
      .replace(/\bBni\b/g, 'BNI')
      .replace(/\bLrt\b/g, 'LRT')
  }
  return s
}

interface APIStation {
  names: Map<string, string>
  coords: Map<string, { lat: number, lng: number }>
}

/** Fetch names and coordinates from the live API; the coordinates are a fallback. */
async function fetchStations(): Promise<APIStation> {
  const names = new Map<string, string>()
  const coords = new Map<string, { lat: number, lng: number }>()
  for (const op of RAIL_OPERATORS) {
    const res = await fetch(`${API_BASE}/stations/${op}`)
    if (!res.ok) throw new Error(`GET /stations/${op} -> ${res.status}`)
    const body = (await res.json()) as {
      data?: Array<{ id: string, name: string, latitude?: number | null, longitude?: number | null }>
    }
    for (const s of body.data ?? []) {
      names.set(s.id, normalizeName(s.name))
      if (typeof s.latitude === 'number' && typeof s.longitude === 'number') {
        coords.set(s.id, { lat: s.latitude, lng: s.longitude })
      }
    }
  }
  return { names, coords }
}

interface NetNode {
  id: string
  name: string
  lng: number
  lat: number
  sx: number // FDTJ x, drives the layout
  sy: number // FDTJ y
  col: number // lattice column
  row: number // lattice row
  interchange: boolean
  /** A bend point, not a station. See ROUTE_WAYPOINTS. */
  waypoint?: boolean
}
interface NetLine {
  code: string
  operator: string
  name: string
  color: string
  segments: string[][] // each segment = ordered station ids -> polyline
}

async function main() {
  const coords = parseCoords()
  const schematic = parseSchematicPoints()
  const hubMembers = parseHubMembers()
  const { names, coords: apiCoords } = await fetchStations()

  // Use live coordinates only where the SQL has none.
  for (const [id, c] of apiCoords) if (!coords.has(id)) coords.set(id, c)

  const railTopo: LineTopology[] = TOPOLOGY.filter(
    t => RAIL_LINE_CODES.has(t.lineCode) && (RAIL_OPERATORS as readonly string[]).includes(t.operator)
  )

  // Count the lines at each station; more than one is an interchange.
  const lineTouch = new Map<string, Set<string>>()
  const touch = (op: string, code: string, station: string) => {
    const id = `${op}-${station}`
    const set = lineTouch.get(id) ?? new Set<string>()
    set.add(`${op}:${code}`)
    lineTouch.set(id, set)
  }
  for (const t of railTopo) {
    for (const s of t.path) touch(t.operator, t.lineCode, s.station)
    for (const b of t.branches ?? []) for (const s of b.path) touch(t.operator, t.lineCode, s.station)
  }

  const nodes = new Map<string, NetNode>()
  const missing: string[] = []
  const ensureNode = (op: string, station: string) => {
    const id = `${op}-${station}`
    if (nodes.has(id)) return true
    const s = schematic.get(id)
    if (!s) {
      // Drop stations without a schematic position, splitting the line there.
      missing.push(id)
      return false
    }
    const c = coords.get(id) // for reference; may be absent
    const crossOperatorHub = hubMembers.has(id)
    const multiLine = (lineTouch.get(id)?.size ?? 0) > 1
    nodes.set(id, {
      id,
      name: names.get(id) ?? station,
      lng: c?.lng ?? 0,
      lat: c?.lat ?? 0,
      sx: s.sx,
      sy: s.sy,
      col: 0, // filled by the snap pass below
      row: 0,
      interchange: crossOperatorHub || multiLine
    })
    return true
  }

  /** Build ordered segments, splitting where a station was dropped. */
  const buildSegments = (op: string, stops: Stop[]): string[][] => {
    const segs: string[][] = []
    let cur: string[] = []
    for (const s of stops) {
      if (ensureNode(op, s.station)) {
        cur.push(`${op}-${s.station}`)
      } else if (cur.length) {
        segs.push(cur)
        cur = []
      }
    }
    if (cur.length) segs.push(cur)
    return segs
  }

  const lines: NetLine[] = []
  for (const t of railTopo) {
    const meta = LINE_META.get(`${t.operator}:${t.lineCode}`)
    if (!meta) throw new Error(`No line meta for ${t.operator}:${t.lineCode}`)
    const segments = buildSegments(t.operator, t.path)
    // Start a branch at its junction, so it joins the trunk.
    for (const b of t.branches ?? []) {
      const junctionId = `${t.operator}-${b.fromStation}`
      const branchSegs = buildSegments(t.operator, b.path)
      for (const seg of branchSegs) {
        if (nodes.has(junctionId) && seg[0] !== junctionId) seg.unshift(junctionId)
        segments.push(seg)
      }
      // Close the Cikarang loop.
      if (b.closeTo && b.path.length) {
        const lastId = `${t.operator}-${b.path[b.path.length - 1]!.station}`
        const closeId = `${t.operator}-${b.closeTo}`
        if (nodes.has(lastId) && nodes.has(closeId)) segments.push([lastId, closeId])
      }
    }
    lines.push({ code: t.lineCode, operator: t.operator, name: meta.name, color: meta.color, segments })
  }

  const nodeList = [...nodes.values()]
  const lngs = nodeList.map(n => n.lng)
  const lats = nodeList.map(n => n.lat)
  const bounds = {
    minLng: Math.min(...lngs),
    maxLng: Math.max(...lngs),
    minLat: Math.min(...lats),
    maxLat: Math.max(...lats)
  }
  const sxs = nodeList.map(n => n.sx)
  const sys = nodeList.map(n => n.sy)
  const schematicBounds = {
    minX: Math.min(...sxs),
    maxX: Math.max(...sxs),
    minY: Math.min(...sys),
    maxY: Math.max(...sys)
  }

  // Snap every station to a lattice cell once
  const schemW = schematicBounds.maxX - schematicBounds.minX
  const schemH = schematicBounds.maxY - schematicBounds.minY
  const gridCols = GRID_COLS
  const gridRows = Math.round(GRID_COLS / (schemW / schemH))
  const loC = GRID_INSET
  const hiC = gridCols - 1 - GRID_INSET
  const loR = GRID_INSET
  const hiR = gridRows - 1 - GRID_INSET
  const taken = new Set<string>()
  const freeCell = (c0: number, r0: number) => {
    for (let radius = 0; radius < 8; radius++) {
      for (let dc = -radius; dc <= radius; dc++) {
        for (let dr = -radius; dr <= radius; dr++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== radius) continue
          const c = c0 + dc
          const r = r0 + dr
          if (c < loC || r < loR || c > hiC || r > hiR) continue
          if (!taken.has(`${c},${r}`)) return { col: c, row: r }
        }
      }
    }
    return { col: c0, row: r0 }
  }
  /** Snap interchanges first, so hubs get their cell. */
  const snapOrder = [...nodeList].sort((a, b) => Number(b.interchange) - Number(a.interchange))
  for (const node of snapOrder) {
    const rawC = Math.round(loC + ((node.sx - schematicBounds.minX) / schemW) * (hiC - loC))
    const rawR = Math.round(loR + ((node.sy - schematicBounds.minY) / schemH) * (hiR - loR))
    const c0 = Math.max(loC, Math.min(hiC, rawC))
    const r0 = Math.max(loR, Math.min(hiR, rawR))
    const cell = taken.has(`${c0},${r0}`) ? freeCell(c0, r0) : { col: c0, row: r0 }
    taken.add(`${cell.col},${cell.row}`)
    node.col = cell.col
    node.row = cell.row
  }

  // Collinearity tie-break: move each run of nearly collinear stations onto one value together.
  // Fixing pairs only moves the kink along.
  const cellPerSx = (hiC - loC) / schemW
  const cellPerSy = (hiR - loR) / schemH
  const COLLINEAR_TOL = 0.55 // cells
  const idealCol = (n: NetNode) => loC + ((n.sx - schematicBounds.minX) / schemW) * (hiC - loC)
  const idealRow = (n: NetNode) => loR + ((n.sy - schematicBounds.minY) / schemH) * (hiR - loR)
  const aligned: string[] = []

  for (const axis of ['col', 'row'] as const) {
    const idealOf = axis === 'col' ? idealCol : idealRow
    const perCell = axis === 'col' ? cellPerSx : cellPerSy
    const coord = axis === 'col' ? (n: NetNode) => n.sx : (n: NetNode) => n.sy

    // Union-find over nearly collinear neighbours.
    const parent = new Map<string, string>()
    const find = (x: string): string => {
      let r = x
      while (parent.get(r) !== r) r = parent.get(r)!
      return r
    }
    for (const n of nodeList) parent.set(n.id, n.id)
    for (const line of lines) {
      for (const seg of line.segments) {
        for (let i = 0; i < seg.length - 1; i++) {
          const a = nodes.get(seg[i]!)
          const b = nodes.get(seg[i + 1]!)
          if (!a || !b) continue
          if (Math.abs(coord(b) - coord(a)) * perCell >= COLLINEAR_TOL) continue
          const ra = find(a.id)
          const rb = find(b.id)
          if (ra !== rb) parent.set(ra, rb)
        }
      }
    }
    const runs = new Map<string, NetNode[]>()
    for (const n of nodeList) {
      const r = find(n.id)
      runs.set(r, [...(runs.get(r) ?? []), n])
    }

    for (const run of runs.values()) {
      if (run.length < 2) continue
      const values = new Set(run.map(n => n[axis]))
      if (values.size === 1) continue // already collinear
      /** Try each value in the run plus the mean, and keep the cheapest that every member can reach. */
      const meanIdeal = Math.round(run.reduce((s, n) => s + idealOf(n), 0) / run.length)
      let best: { value: number, cost: number } | null = null
      for (const value of new Set([...values, meanIdeal])) {
        if (axis === 'col' ? value < loC || value > hiC : value < loR || value > hiR) continue
        /** Let members use cells the run vacates. */
        const freed = new Set(run.map(n => `${n.col},${n.row}`))
        let cost = 0
        let ok = true
        for (const n of run) {
          const dest = axis === 'col' ? `${value},${n.row}` : `${n.col},${value}`
          if (taken.has(dest) && !freed.has(dest)) {
            ok = false
            break
          }
          cost += Math.abs(idealOf(n) - value)
        }
        if (!ok) continue
        if (!best || cost < best.cost) best = { value, cost }
      }
      if (!best) continue
      for (const n of run) taken.delete(`${n.col},${n.row}`)
      for (const n of run) {
        n[axis] = best.value
        taken.add(`${n.col},${n.row}`)
      }
      aligned.push(
        `${run.map(n => n.id).join('/')} -> ${axis} ${best.value} (${best.cost.toFixed(2)} cells total)`
      )
    }
  }

  // Hand-made layout fixes, applied before spacing. Check the FDTJ tiles before adding one.
  const LAYOUT_FIXES: Array<{ id: string, col?: number, row?: number, why: string }> = [
    {
      // Angke, Duri and Tanah Abang share one vertical trunk on the map.
      id: 'KCI-AK',
      col: 40,
      why: 'FDTJ: Angke/Duri/Tanah Abang share one vertical trunk'
    }
  ]
  const layoutFixed: string[] = []
  for (const fix of LAYOUT_FIXES) {
    const node = nodes.get(fix.id)
    if (!node) throw new Error(`LAYOUT_FIXES: unknown station ${fix.id}`)
    const col = fix.col ?? node.col
    const row = fix.row ?? node.row
    if (col === node.col && row === node.row) continue
    const dest = `${col},${row}`
    if (taken.has(dest)) throw new Error(`LAYOUT_FIXES: ${fix.id} -> ${dest} is already occupied`)
    taken.delete(`${node.col},${node.row}`)
    node.col = col
    node.row = row
    taken.add(dest)
    layoutFixed.push(`${fix.id} -> ${dest} (${fix.why})`)
  }

  // Minimum spacing: keep an unlit cell between stations. Re-lay a whole corridor in order; nudging
  // pairs makes them leapfrog.
  const MIN_SPACING = 2
  const spaced: string[] = []
  // Repeat until stable; one pass can close the gap another opened.
  for (let round = 0; round < 8; round++) {
    const before = spaced.length
    for (const axis of ['col', 'row'] as const) {
    // The axis the corridor runs along.
      const along = axis
      const across: 'col' | 'row' = axis === 'col' ? 'row' : 'col'
      const lo = along === 'col' ? loC : loR
      const hi = along === 'col' ? hiC : hiR

      // Group by line and segment, so a corridor is one stretch of one line.
      for (const line of lines) {
        for (const seg of line.segments) {
          let run: NetNode[] = []
          const flush = () => {
            if (run.length >= 2) relayout(run, seg)
            run = []
          }
          for (const id of seg) {
            const n = nodes.get(id)
            if (!n) {
              flush()
              continue
            }
            const prev = run[run.length - 1]
            if (prev && prev[across] === n[across]) {
              run.push(n)
            } else {
              flush()
              run = [n]
            }
          }
          flush()
        }
      }

      function relayout(run: NetNode[], seg: string[]): void {
      /** Leave comfortable runs alone. */
        const sorted = [...run].sort((x, y) => x[along] - y[along])
        let tight = false
        for (let i = 1; i < sorted.length; i++) {
          if (sorted[i]![along] - sorted[i - 1]![along] < MIN_SPACING) tight = true
        }
        if (!tight) return
        // Stations on either side of the run. Never overshoot them, or the line doubles back.
        const first = run[0]!
        const last = run[run.length - 1]!
        const iFirst = seg.indexOf(first.id)
        const iLast = seg.indexOf(last.id)
        const before = iFirst > 0 ? nodes.get(seg[iFirst - 1]!) : undefined
        const after = iLast >= 0 && iLast < seg.length - 1 ? nodes.get(seg[iLast + 1]!) : undefined
        // Anchor the head if it fits, else the tail.
        const ascending = run[run.length - 1]![along] >= run[0]![along]
        const ordered = ascending ? sorted : [...sorted].reverse()
        const outside = new Set(
          nodeList.filter(n => !run.includes(n)).map(n => `${n.col},${n.row}`)
        )
        const attempt = (fromHead: boolean): Array<{ node: NetNode, value: number }> | null => {
        // From the tail, reverse both the list and the stride.
          const walk = fromHead ? ordered : [...ordered].reverse()
          const dir = (ascending ? 1 : -1) * (fromHead ? 1 : -1)
          // Bound the cursor by the neighbour this walk grows toward.
          const limitNode = fromHead ? after : before
          const limit = limitNode && !limitNode.waypoint ? limitNode[along] : null
          const out: Array<{ node: NetNode, value: number }> = []
          let cursor = walk[0]![along]
          out.push({ node: walk[0]!, value: cursor })
          for (let i = 1; i < walk.length; i++) {
            const n = walk[i]!
            const want = cursor + dir * MIN_SPACING
            // Only push outward.
            const next = dir > 0 ? Math.max(n[along], want) : Math.min(n[along], want)
            if (next < lo || next > hi) return null
            // Crossing the neighbour reverses the line.
            if (limit !== null && (dir > 0 ? next >= limit : next <= limit)) return null
            const dest = along === 'col'
              ? `${next},${n.row}`
              : `${n.col},${next}`
            if (outside.has(dest)) return null
            out.push({ node: n, value: next })
            cursor = next
          }
          return out
        }
        const plan = attempt(true) ?? attempt(false)
        if (!plan) return
        const moved: string[] = []
        for (const { node, value } of plan) {
          if (node[along] === value) continue
          moved.push(`${node.id} ${along} ${node[along]}->${value}`)
          node[along] = value
        }
        if (!moved.length) return
        spaced.push(moved.join(', '))
      }
    }
    // Rebuild occupancy after moving cells.
    taken.clear()
    for (const n of nodeList) taken.add(`${n.col},${n.row}`)

    // Pairs touching diagonally: step the downstream station out along the same diagonal.
    for (const line of lines) {
      for (const seg of line.segments) {
        for (let i = 0; i < seg.length - 1; i++) {
          const a = nodes.get(seg[i]!)
          const b = nodes.get(seg[i + 1]!)
          if (!a || !b) continue
          if (Math.abs(a.col - b.col) !== 1 || Math.abs(a.row - b.row) !== 1) continue
          const dc = Math.sign(b.col - a.col)
          const dr = Math.sign(b.row - a.row)
          /** Prefer the station that isn't on a straight run, or it bends. */
          const onCorridor = (n: NetNode, other: NetNode): boolean => {
            const k = seg.indexOf(n.id)
            for (const j of [k - 1, k + 1]) {
              const nb = j >= 0 && j < seg.length ? nodes.get(seg[j]!) : undefined
              if (!nb || nb === other) continue
              if (nb.col === n.col || nb.row === n.row) return true
            }
            return false
          }
          const candidates = [b, a].filter(n => !n.interchange && !onCorridor(n, n === b ? a : b))
          const mover = candidates[0]
          if (!mover) continue
          const sign = mover === b ? 1 : -1
          const col = mover.col + dc * sign
          const row = mover.row + dr * sign
          if (col < loC || col > hiC || row < loR || row > hiR) continue
          if (taken.has(`${col},${row}`)) continue
          taken.delete(`${mover.col},${mover.row}`)
          mover.col = col
          mover.row = row
          taken.add(`${col},${row}`)
          spaced.push(`${a.id}/${b.id}: moved ${mover.id} diagonally to ${col},${row}`)
        }
      }
    }
    if (spaced.length === before) break
  }

  // Bend points for hops the map doesn't draw straight. Add after spacing, so they stay put.
  const ROUTE_WAYPOINTS: Record<string, Array<{ col: number, row: number }>> = {
    // Run above Jakarta Kota, then descend to Angke.
    'KCI-KPB>KCI-AK': [{ col: 64, row: 4 }, { col: 43, row: 4 }]
  }
  const wayptAdded: string[] = []
  for (const [pair, cells] of Object.entries(ROUTE_WAYPOINTS)) {
    const [fromId, toId] = pair.split('>') as [string, string]
    let hits = 0
    for (const line of lines) {
      for (const seg of line.segments) {
        // The segment may be reversed.
        let i = seg.indexOf(fromId)
        let ordered = cells
        if (i < 0 || seg[i + 1] !== toId) {
          i = seg.indexOf(toId)
          ordered = [...cells].reverse()
          if (i < 0 || seg[i + 1] !== fromId) continue
        }
        const ids = ordered.map((cell, k) => {
          const id = `WP-${fromId}-${toId}-${k}`
          const existing = nodes.get(id)
          if (existing) return id
          if (taken.has(`${cell.col},${cell.row}`)) {
            throw new Error(`ROUTE_WAYPOINTS: ${id} cell ${cell.col},${cell.row} is occupied`)
          }
          const node: NetNode = {
            id,
            name: '',
            lng: 0,
            lat: 0,
            sx: 0,
            sy: 0,
            col: cell.col,
            row: cell.row,
            interchange: false,
            waypoint: true
          }
          nodes.set(id, node)
          nodeList.push(node)
          taken.add(`${cell.col},${cell.row}`)
          return id
        })
        seg.splice(i + 1, 0, ...ids)
        hits++
      }
    }
    if (!hits) throw new Error(`ROUTE_WAYPOINTS: pair ${pair} matched no segment`)
    wayptAdded.push(`${pair}: ${cells.map(c => `${c.col},${c.row}`).join(' -> ')} (${hits} segment(s))`)
  }

  const grid = { cols: gridCols, rows: gridRows }

  const header = `/**
 * GENERATED, re-run \`pnpm --filter api generate:dataplatform-network\`. Rail topology in schematic
 * space (sx/sy).
 */
`
  const body = `${header}
export interface NetNode {
  id: string
  name: string
  lng: number
  lat: number
  sx: number
  sy: number
  col: number
  row: number
  interchange: boolean
  /** A bend, not a station. */
  waypoint?: boolean
}

export interface NetLine {
  code: string
  operator: string
  name: string
  color: string
  segments: string[][]
}

export interface Network {
  nodes: NetNode[]
  lines: NetLine[]
  bounds: { minLng: number; maxLng: number; minLat: number; maxLat: number }
  schematicBounds: { minX: number; maxX: number; minY: number; maxY: number }
  grid: { cols: number; rows: number }
}

export const NETWORK: Network = ${JSON.stringify({ nodes: nodeList, lines, bounds, schematicBounds, grid }, null, 2)}
`

  writeFileSync(OUT, body)
  const aspect = (schematicBounds.maxX - schematicBounds.minX) / (schematicBounds.maxY - schematicBounds.minY)
  console.log(`Wrote ${OUT}`)
  console.log(`  lines: ${lines.length}, nodes: ${nodeList.length}, interchanges: ${nodeList.filter(n => n.interchange).length}`)
  console.log(`  grid: ${grid.cols}x${grid.rows} (aspect ${aspect.toFixed(2)}:1)`)
  console.log(`  collinearity tie-break: ${aligned.length} run(s) aligned${aligned.length ? `\n    ${aligned.join('\n    ')}` : ''}`)
  console.log(`  layout fixes: ${layoutFixed.length}${layoutFixed.length ? `\n    ${layoutFixed.join('\n    ')}` : ''}`)
  console.log(`  min spacing: ${spaced.length} move(s)${spaced.length ? `\n    ${spaced.join('\n    ')}` : ''}`)
  console.log(`  route waypoints: ${wayptAdded.length}${wayptAdded.length ? `\n    ${wayptAdded.join('\n    ')}` : ''}`)
  if (missing.length) console.warn(`  dropped ${missing.length} node(s) missing schematic coord: ${missing.join(', ')}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
