/*
 * Builds app/data/label-points.json: tap-target capsules over the station NAMES
 * drawn on the FDTJ map, in points.json's shape. Reads the PDF's text layer
 * (pdf2svg outlines all text, so the tile SVGs cannot be used).
 *
 * Run: MAP_PDF="<edition>.pdf" pnpm build:label-points
 * Method and the defects each rule fixed: docs/label-tap-targets.md.
 */

import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openMap, type MapPdf, type PdfLine } from './lib/map-pdf'
import { fetchStations } from './lib/map-stations'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(SCRIPT_DIR, '..')
const REPO_ROOT = path.resolve(WEB_ROOT, '..', '..')
const OUT_PATH = path.join(WEB_ROOT, 'app', 'data', 'label-points.json')
const POINTS_PATH = path.join(WEB_ROOT, 'app', 'data', 'points.json')
const MANIFEST_PATH = path.join(WEB_ROOT, 'public', 'maps', 'fdtj', 'manifest.json')

// A capsule bulges a half-width past each end of the word, crowding neighbours.
const CORNER_RADIUS = 6.0
const PAD = 3.0
const MAX_LABEL_DIST = 400.0

// A line made only of corridor badges ("12-12", "10-4 12-19") always opens a new label.
const BADGE_ONLY_RE = /^\s*\d+[-–]\d+(\s+\d+[-–]\d+)*\s*$/
// So does one that merely STARTS with a badge: "1-7 Bendungan Hilir" under "1-8 Karet" (2026-12).
const BADGE_LEAD_RE = /^\s*\d+[-–]\d+\b/
const BADGE_RE = /\b\d+[-–]\d+\b/

// Points the stations API cannot name that still have a name drawn on the map.
const FALLBACK_NAMES: Record<string, string> = {
  'KCI-GMR': 'Gambir',
  'TJ-B08301P': 'Manggarai',
  'TJ-B08302P': 'Manggarai',
  'LRTJ-KYM': 'Matraman',
  'LRTJ-MAT': 'Proklamasi'
}

// Second line drawn as vector outlines, invisible to the text layer. Measured 2026-08c; re-measure per edition.
const OUTLINED_SUBTITLES: Record<string, Shape> = {
  'LRTJ-BVU': { ax: 7149.9, ay: 2612.3, bx: 7385.0, by: 2612.3, r: 44.1 }
}

interface Shape { ax: number, ay: number, bx: number, by: number, r: number }

interface Line {
  text: string
  bb: [number, number, number, number]
  size: number
  dir: [number, number]
  rotated: boolean
  badgeOnly: boolean
  badgeLead: boolean
  cx: number
  cy: number
}

interface Block extends Shape {
  text: string
  key: string
  squashed: string
  rotated: boolean
  lines: Line[]
}

interface Point { id: string, station?: string, ax: number, ay: number, bx: number, by: number }

function log(msg: string) {
  console.log(`[build-label-points] ${msg}`)
}

/** Python's round(v, 1): rounds the exact binary value (5.55 -> 5.5), true ties (.25/.75) to even. */
export function round1(v: number): number {
  if (Number.isInteger(v * 4) && !Number.isInteger(v * 2)) {
    const f = Math.floor(v * 10)
    return (f % 2 === 0 ? f : f + 1) / 10
  }
  return Number(v.toFixed(1))
}

export function normalise(text: string): string {
  let t = text.normalize('NFKD').toLowerCase()
  t = t.replace(/\b\d+[-–]\d+\b/g, ' ')
  t = t.replace(/\b\d+[a-z]?\b/g, ' ')
  t = t.replace(/[^a-z0-9 ]/g, ' ')
  return t.split(/\s+/).filter(Boolean).join(' ')
}

// The map writes "Bojong Gede" where the DB has "Bojonggede".
function squashed(text: string): string {
  return normalise(text).replace(/ /g, '')
}

function readLines(pdfLines: PdfLine[]): Line[] {
  const out: Line[] = []
  for (const line of pdfLines) {
    const spans = line.spans.filter(s => s.text.trim())
    if (spans.length === 0) continue
    const [dx, dy] = line.dir
    const text = spans.map(s => s.text).join(' ').trim()
    const xs = spans.flatMap(s => [s.bbox[0], s.bbox[2]])
    const ys = spans.flatMap(s => [s.bbox[1], s.bbox[3]])
    const bb: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    out.push({
      text,
      bb,
      size: Math.max(...spans.map(s => s.size)),
      dir: [dx, dy],
      rotated: Math.abs(dy) > 0.1,
      badgeOnly: BADGE_ONLY_RE.test(text),
      badgeLead: BADGE_LEAD_RE.test(text),
      cx: (bb[0] + bb[2]) / 2,
      cy: (bb[1] + bb[3]) / 2
    })
  }
  return out
}

function wrapsOnto(seed: Line, group: Line[], cand: Line): boolean {
  const size = seed.size
  for (const member of group) {
    if (seed.rotated) {
      // Rotated wraps offset diagonally: test in text-local axes. Real wraps sit at 0.80-0.87 of size, "Bekasi Timur"/"Tambun" at 1.34.
      const [dx, dy] = seed.dir
      const px = -dy
      const py = dx
      const ox = cand.cx - member.cx
      const oy = cand.cy - member.cy
      const along = ox * dx + oy * dy
      const across = ox * px + oy * py
      if (Math.abs(along) <= size * 0.55 && across > 0 && across <= size * 1.0) return true
    } else {
      // Gap must be NEGATIVE (wrapped lines overlap, separate labels don't); floor -0.60 admits "Istora"/"Mandiri" at -0.53.
      const gap = cand.bb[1] - member.bb[3]
      if (!(-size * 0.6 <= gap && gap < 0)) continue
      // Flush-left, centred and right-aligned are all in use.
      if (Math.abs(cand.bb[0] - member.bb[0]) <= size * 0.3) return true
      if (Math.abs(cand.cx - member.cx) <= size * 0.9) return true
      if (Math.abs(cand.bb[2] - member.bb[2]) <= size * 0.3) return true
    }
  }
  return false
}

function buildBlock(seed: Line, group: Line[]): Block {
  const xs = group.flatMap(g => [g.bb[0], g.bb[2]])
  const ys = group.flatMap(g => [g.bb[1], g.bb[3]])
  const bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  const text = group.map(g => g.text).join(' ')
  const cx = (bb[0] + bb[2]) / 2
  const cy = (bb[1] + bb[3]) / 2
  const [dx, dy] = seed.dir
  const size = seed.size
  let half: number
  let radius: number
  let ux: number
  let uy: number
  if (group.length === 1) {
    const w = bb[2] - bb[0]
    const h = bb[3] - bb[1]
    const length = seed.rotated ? Math.hypot(w, h) : w
    half = Math.max(length / 2 - size * 0.42, size * 0.15)
    radius = size * 0.44
    ux = dx
    uy = dy
  } else if (seed.rotated) {
    const length = Math.max(...group.map(g => Math.hypot(g.bb[2] - g.bb[0], g.bb[3] - g.bb[1])))
    half = Math.max(length / 2 - size * 0.42, size * 0.15)
    radius = size * 0.44 * group.length
    ux = dx
    uy = dy
  } else {
    half = Math.max((bb[2] - bb[0]) / 2 - size * 0.42, size * 0.15)
    radius = ((bb[3] - bb[1]) / 2) * 0.8
    ux = 1.0
    uy = 0.0
  }
  return {
    text,
    key: normalise(text),
    squashed: squashed(text),
    rotated: seed.rotated,
    lines: group,
    ax: cx - ux * half,
    ay: cy - uy * half,
    bx: cx + ux * half,
    by: cy + uy * half,
    r: radius
  }
}

function mergeBlocks(lines: Line[]): Block[] {
  const order = lines
    .map((_, i) => i)
    .sort((i, j) => round1(lines[i].bb[1]) - round1(lines[j].bb[1]) || lines[i].bb[0] - lines[j].bb[0])
  const used = new Array<boolean>(lines.length).fill(false)
  const blocks: Block[] = []
  for (const i of order) {
    if (used[i]) continue
    const seed = lines[i]
    const group = [seed]
    used[i] = true
    for (let pass = 0; pass < 4; pass++) {
      for (const j of order) {
        if (used[j]) continue
        const cand = lines[j]
        if (cand.rotated !== seed.rotated) continue
        if (Math.abs(cand.size - seed.size) > 1.0) continue
        if (cand.badgeOnly || cand.badgeLead) continue
        if (wrapsOnto(seed, group, cand)) {
          group.push(cand)
          used[j] = true
        }
      }
    }
    blocks.push(buildBlock(seed, group))
  }
  return blocks
}

function similarity(block: Block, want: string, wantSquashed: string): number | null {
  const key = block.key
  if (!key) return null
  if (key === want) return 1.0
  if (key.length >= 4 && ` ${want} `.includes(` ${key} `)) return 0.95
  if (want.length >= 4 && ` ${key} `.includes(` ${want} `)) return 0.9
  const sq = block.squashed
  if (sq.length >= 6 && sq === wantSquashed) return 0.88
  if (sq.length >= 6 && (wantSquashed.includes(sq) || sq.includes(wantSquashed))) return 0.84
  return null
}

interface Match { point: Point, station: string, dist: number, block: Block }

function match(points: Point[], blocks: Block[], names: Map<string, string>) {
  const matched: Match[] = []
  const unmatched: string[] = []
  for (const point of points) {
    const station = point.station ?? point.id
    const name = FALLBACK_NAMES[station] ?? names.get(station)
    if (!name) {
      unmatched.push(station)
      continue
    }
    const want = normalise(name)
    const wantSquashed = squashed(name)
    const isTj = station.startsWith('TJ-')
    const cx = (point.ax + point.bx) / 2
    const cy = (point.ay + point.by) / 2
    let best: { score: number, dist: number, block: Block } | null = null
    for (const block of blocks) {
      const sim = similarity(block, want, wantSquashed)
      if (sim === null) continue
      const dist = Math.hypot((block.ax + block.bx) / 2 - cx, (block.ay + block.by) / 2 - cy)
      if (dist > MAX_LABEL_DIST) continue
      // A badged label leans TJ, a bare one rail: a nudge, not a filter (Kemayoran).
      const bonus = BADGE_RE.test(block.text) === isTj ? 0.3 : -0.3
      const score = sim - dist / 4000.0 + bonus
      if (!best || score > best.score) best = { score, dist, block }
    }
    if (!best) {
      unmatched.push(station)
      continue
    }
    matched.push({ point, station, dist: best.dist, block: best.block })
  }
  return { matched, unmatched }
}

const spanFallbacks: string[] = []

// Ink gives the ACROSS extent; the label's own spans clamp ALONG (ink can't tell whose glyphs are whose).
function fitToInk(pdf: MapPdf, entry: Match): Shape | null {
  const block = entry.block
  const length = Math.hypot(block.bx - block.ax, block.by - block.ay)
  const halfW = length / 2 + block.r
  const halfH = block.r
  const cx = (block.ax + block.bx) / 2
  const cy = (block.ay + block.by) / 2
  const [ux, uy] = length ? [(block.bx - block.ax) / length, (block.by - block.ay) / length] : [1.0, 0.0]
  const px = -uy
  const py = ux

  const scale = 4
  const margin = 8
  // Clip the AXIS-ALIGNED bounds; half_w x half_h understates a 45-degree label ~8x.
  const spanX = Math.abs(ux) * halfW + Math.abs(px) * halfH
  const spanY = Math.abs(uy) * halfW + Math.abs(py) * halfH
  const clip: [number, number, number, number] = [cx - spanX - margin, cy - spanY - margin, cx + spanX + margin, cy + spanY + margin]
  const ras = pdf.renderClip(clip, scale)
  let loA = Infinity
  let loP = Infinity
  let hiA = -Infinity
  let hiP = -Infinity
  for (let iy = 0; iy < ras.height; iy++) {
    for (let ix = 0; ix < ras.width; ix++) {
      const j = (iy * ras.width + ix) * 3
      if (ras.data[j] < 110 && ras.data[j + 1] < 110 && ras.data[j + 2] < 110) {
        const dxw = clip[0] + ix / scale - cx
        const dyw = clip[1] + iy / scale - cy
        const along = dxw * ux + dyw * uy
        const across = dxw * px + dyw * py
        if (Math.abs(along) > halfW || Math.abs(across) > halfH) continue
        loA = Math.min(loA, along)
        hiA = Math.max(hiA, along)
        loP = Math.min(loP, across)
        hiP = Math.max(hiP, across)
      }
    }
  }
  if (loA === Infinity) return null

  let ownLo: number | null = null
  let ownHi: number | null = null
  for (const line of block.lines) {
    for (const X of [line.bb[0], line.bb[2]]) {
      for (const Y of [line.bb[1], line.bb[3]]) {
        const along = (X - cx) * ux + (Y - cy) * uy
        ownLo = ownLo === null ? along : Math.min(ownLo, along)
        ownHi = ownHi === null ? along : Math.max(ownHi, along)
      }
    }
  }
  if (ownLo !== null && ownHi !== null) {
    if (block.rotated) {
      // Rotated bbox corners overshoot the run by half a line height: prefer ink (+PAD for antialiased tips), clamp to spans.
      loA = Math.max(loA - PAD, ownLo)
      hiA = Math.min(hiA + PAD, ownHi)
    } else {
      loA = Math.max(loA, ownLo - PAD)
      hiA = Math.min(hiA, ownHi + PAD)
    }
    if (hiA <= loA) {
      loA = ownLo
      hiA = ownHi
    }
    // Light-grey labels (LRTJ S08 "Pramuka") sit above the <110 cut; ink under half the run isn't theirs.
    if (!block.rotated && hiA - loA < 0.5 * (ownHi - ownLo)) {
      loA = ownLo - PAD
      hiA = ownHi + PAD
      loP = -halfH + PAD
      hiP = halfH - PAD
      spanFallbacks.push(entry.station)
    }
  }

  const midA = (loA + hiA) / 2
  const midP = (loP + hiP) / 2
  const halfA = (hiA - loA) / 2 + PAD
  const halfP = (hiP - loP) / 2 + PAD
  const ncx = cx + ux * midA + px * midP
  const ncy = cy + uy * midA + py * midP
  const halfLen = Math.max(halfA - halfP, 0.0)
  return {
    ax: round1(ncx - ux * halfLen),
    ay: round1(ncy - uy * halfLen),
    bx: round1(ncx + ux * halfLen),
    by: round1(ncy + uy * halfLen),
    r: round1(halfP)
  }
}

// Byte-compatible with the old Python writer (indent=1, floats keep ".0", ASCII-only).
function pyJson(value: unknown, depth = 0): string {
  const pad = ' '.repeat(depth + 1)
  const close = ' '.repeat(depth)
  if (typeof value === 'number') return Number.isInteger(value) ? `${value}.0` : String(value)
  if (typeof value === 'string') {
    return JSON.stringify(value).replace(/[\u0080-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
  }
  if (typeof value === 'boolean' || value === null) return String(value)
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    return '[\n' + value.map(v => pad + pyJson(v, depth + 1)).join(',\n') + '\n' + close + ']'
  }
  const entries = Object.entries(value as Record<string, unknown>)
  if (entries.length === 0) return '{}'
  return '{\n' + entries.map(([k, v]) => `${pad}${pyJson(k)}: ${pyJson(v, depth + 1)}`).join(',\n') + '\n' + close + '}'
}

export interface LabelPointsResult {
  written: number
  points: number
  unmatched: string[]
  spanFallbacks: string[]
}

export function buildLabelPoints(pdf: MapPdf, names: Map<string, string>, version: string): LabelPointsResult {
  const points: Point[] = JSON.parse(readFileSync(POINTS_PATH, 'utf8')).points
  const lines = readLines(pdf.lines())
  const blocks = mergeBlocks(lines)
  log(`${lines.length} text lines -> ${blocks.length} label blocks`)
  const { matched, unmatched } = match(points, blocks, names)
  log(`matched ${matched.length}/${points.length} points`)

  spanFallbacks.length = 0
  const out = matched.map((entry) => {
    let shape = fitToInk(pdf, entry) ?? {
      ax: round1(entry.block.ax),
      ay: round1(entry.block.ay),
      bx: round1(entry.block.bx),
      by: round1(entry.block.by),
      r: round1(entry.block.r)
    }
    const override = OUTLINED_SUBTITLES[entry.point.id]
    if (override) shape = { ...override }
    return {
      id: `LBL-${entry.point.id}`,
      station: entry.station,
      text: entry.block.text,
      ...shape,
      cr: round1(Math.min(CORNER_RADIUS, shape.r * 0.3)),
      noRing: true,
      rot: entry.block.rotated,
      dist: round1(entry.dist)
    }
  })
  out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  writeFileSync(OUT_PATH, pyJson({ version, points: out }) + '\n')
  log(`wrote ${out.length} label targets to ${path.relative(REPO_ROOT, OUT_PATH)}`)
  log(`ink-fit span fallbacks: [${spanFallbacks.join(', ')}]`)
  if (unmatched.length) log(`${unmatched.length} points have no drawn name: ${unmatched.join(', ')}`)
  return { written: out.length, points: points.length, unmatched, spanFallbacks: [...spanFallbacks] }
}

async function main() {
  const pdfEnv = process.env.MAP_PDF
  if (!pdfEnv) throw new Error('MAP_PDF is required, e.g. MAP_PDF="2026-12 Peta Integrasi Jakarta FDTJ Web.pdf"')
  const pdfPath = path.resolve(REPO_ROOT, pdfEnv)
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
  log(`reading ${path.basename(pdfPath)}`)
  const pdf = openMap(pdfPath)
  const stations = await fetchStations()
  log(`${stations.size} station names from the API`)
  buildLabelPoints(pdf, new Map([...stations].map(([id, s]) => [id, s.name])), manifest.version)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
