/**
 * Build app/data/map-skeleton.json (rail, for the loading animation) and
 * app/data/map-corridors.json (rail and BRT, for tracing routes) from the tiles in
 * public/maps/fdtj/. Separate files, so tuning one never changes the other. Run `pnpm
 * build:map-skeleton`.
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(SCRIPT_DIR, '..')
const TILE_DIR = path.join(WEB_ROOT, 'public', 'maps', 'fdtj')
const OUT_PATH = path.join(WEB_ROOT, 'app', 'data', 'map-skeleton.json')
const CORRIDORS_OUT_PATH = path.join(WEB_ROOT, 'app', 'data', 'map-corridors.json')

/**
 * Lines are the only saturated strokes. A threshold, since the hexes change per edition. Dashed
 * (planned) lines are left out.
 */
const MIN_SATURATION = 0.18
const MIN_LIGHTNESS = 0.12
const MAX_LIGHTNESS = 0.92
/** Rail is 25 wide. BRT (15) is too dense for the animation. The tolerance covers the PDF's jitter. */
const WIDTH_CLASSES = [25]
/** The route overlay needs BRT too. */
const CORRIDOR_WIDTH_CLASSES = [25, 15]
const WIDTH_TOLERANCE = 1.2
/** The near-black bars between stations, which walks trace. Never in the skeleton. */
const CONNECTOR_WIDTH = 27
const CONNECTOR_WIDTH_TOLERANCE = 2
/** The highest channel for a connector. */
const CONNECTOR_MAX_CHANNEL = 40
/** 29 in 2026-08c. Fail the build when they disappear. */
const MIN_CONNECTORS = 15
/** The Kalayang is drawn in grey, the only such stroke at 25. Never in the skeleton. */
const NEUTRAL_LINE_MIN_LIGHTNESS = 0.2
const NEUTRAL_LINE_MAX_LIGHTNESS = 0.45
const NEUTRAL_LINE_WIDTH = 25
/** Shorter is a tick or an icon. Lowering it for BRT only adds stubs. */
const MIN_LENGTH = 320
/** For extraction, so short connecting pieces are kept. Only rejects specks. */
const MIN_EXTRACT_LENGTH = 40
/** Tiles per browser page. See the loop in main(). */
const PAGE_RECYCLE_TILES = 8

/** In world units. */
const SAMPLE_STEP = 8
const MAX_SAMPLES = 4000
/** In world units; 1.25px where the skeleton is drawn. */
const SIMPLIFY_EPSILON = 2.5
/** Much finer, since routes are seen zoomed in and corners would look blocky. */
const CORRIDOR_SIMPLIFY_EPSILON = 0.35

/** Fail the build when an edition matches nothing, instead of an empty animation. */
const MIN_STROKES = 12
const MAX_STROKES = 120
const MAX_VERTICES = 12000
const MAX_BYTES = 120 * 1024
/** The same for corridors, or every route becomes straight lines. */
const MIN_RAIL_CORRIDORS = 12
const MIN_BRT_CORRIDORS = 20
const MAX_CORRIDOR_BYTES = 64 * 1024

/** A station is a white disc on a coloured one. An interchange is several in a row. */
const DISC_MIN = 36
const DISC_MAX = 56
const DISC_SQUARENESS = 3
/** Real ones are within 3 units. Rejects the legend's discs. */
const STATION_ON_LINE = 30
/** The disc must match its line's colour, or it was matched to the wrong line. */
const STATION_COLOUR_TOLERANCE = 20
const MIN_STATIONS = 60

interface RawDisc {
  x: number
  y: number
  r: number
  colour: string
}

interface RawStroke {
  color: string
  width: number
  points: number[][]
}

export interface SkeletonStroke {
  c: string
  w: number
  cx: number
  cy: number
  d: string
}

/** `corridorPts` is a finer reduction of the same samples, for zooming in. */
interface ExtractedStroke extends SkeletonStroke {
  pts: number[][]
  corridorPts: number[][]
}

/** The colour tells apart strokes on one path. Never a key; lines share hexes. */
interface CorridorEntry {
  w: number
  c: string
  pts: number[][]
}

export interface SkeletonStation {
  x: number
  y: number
  /** In world units. */
  r: number
  /** The colour of its line. */
  c: string
}

function log(msg: string): void {
  console.log(`[build-map-skeleton] ${msg}`)
}

/**
 * Read every line's centre from the page, in world coordinates. In the browser, for styles, curves
 * and transforms.
 */
async function extractStrokes(page: import('playwright').Page): Promise<RawStroke[]> {
  return await page.evaluate((cfg: {
    minSaturation: number
    minLightness: number
    maxLightness: number
    widthClasses: number[]
    widthTolerance: number
    connectorWidth: number
    connectorWidthTolerance: number
    connectorMaxChannel: number
    neutralMinLightness: number
    neutralMaxLightness: number
    neutralWidth: number
    minLength: number
    sampleStep: number
    maxSamples: number
  }) => {
    const root = document.querySelector('svg')!
    // Never getCTM; this also survives a nested viewport.
    const rootInverse = root.getScreenCTM()!.inverse()

    const rgbToHsl = (r: number, g: number, b: number) => {
      const rr = r / 255
      const gg = g / 255
      const bb = b / 255
      const max = Math.max(rr, gg, bb)
      const min = Math.min(rr, gg, bb)
      const l = (max + min) / 2
      if (max === min) return { s: 0, l }
      const delta = max - min
      const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min)
      return { s, l }
    }

    const out: { color: string, width: number, points: number[][] }[] = []
    const paths = Array.from(document.querySelectorAll('path'))

    for (const el of paths) {
      // Label shapes, never lines.
      if (el.closest('defs')) continue

      const style = getComputedStyle(el)
      const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(style.stroke)
      if (!match) continue
      const r = Number(match[1])
      const g = Number(match[2])
      const b = Number(match[3])
      const width = parseFloat(style.strokeWidth)
      if (!Number.isFinite(width)) continue
      // Check first, since the saturation test rejects them.
      const isConnector = Math.max(r, g, b) <= cfg.connectorMaxChannel
        && Math.abs(width - cfg.connectorWidth) <= cfg.connectorWidthTolerance
      let widthClass: number | undefined
      if (isConnector) {
        widthClass = cfg.connectorWidth
      } else {
        const { s, l } = rgbToHsl(r, g, b)
        const neutralLine = s < cfg.minSaturation
          && l >= cfg.neutralMinLightness && l <= cfg.neutralMaxLightness
          && Math.abs(width - cfg.neutralWidth) <= cfg.widthTolerance
        if (!neutralLine && (s < cfg.minSaturation || l < cfg.minLightness || l > cfg.maxLightness)) continue
        widthClass = cfg.widthClasses.find(w => Math.abs(width - w) <= cfg.widthTolerance)
      }
      if (widthClass === undefined) continue

      const rawD = el.getAttribute('d') ?? ''
      // Splitting needs absolute commands. Fail if pdf2svg ever changes.
      if (/[achlmqstvz]/.test(rawD)) {
        throw new Error(`relative path command in ${rawD.slice(0, 60)}...`)
      }

      /** Split first, or sampling joins the pieces. */
      const subpaths = rawD.split(/(?=M)/).map(x => x.trim()).filter(Boolean)
      const parent = el.parentNode!

      for (const sub of subpaths) {
        let target = el
        let temp: SVGPathElement | null = null
        if (subpaths.length > 1) {
          temp = el.cloneNode(false) as SVGPathElement
          temp.setAttribute('d', sub)
          parent.appendChild(temp)
          target = temp
        }

        try {
          const len = target.getTotalLength()
          if (len < cfg.minLength) continue

          const ctm = rootInverse.multiply(target.getScreenCTM()!)
          // Keeps the step in world units.
          const areaScale = Math.sqrt(Math.abs(ctm.a * ctm.d - ctm.b * ctm.c)) || 1
          const count = Math.min(cfg.maxSamples, Math.max(2, Math.ceil(len * areaScale / cfg.sampleStep)))

          const points: number[][] = []
          for (let i = 0; i <= count; i++) {
            const p = target.getPointAtLength(i * len / count)
            points.push([
              ctm.a * p.x + ctm.c * p.y + ctm.e,
              ctm.b * p.x + ctm.d * p.y + ctm.f
            ])
          }

          const hex = '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()
          out.push({ color: hex, width: widthClass, points })
        } finally {
          if (temp) parent.removeChild(temp)
        }
      }
    }

    return out
  }, {
    minSaturation: MIN_SATURATION,
    minLightness: MIN_LIGHTNESS,
    maxLightness: MAX_LIGHTNESS,
    widthClasses: [...CORRIDOR_WIDTH_CLASSES],
    widthTolerance: WIDTH_TOLERANCE,
    connectorWidth: CONNECTOR_WIDTH,
    connectorWidthTolerance: CONNECTOR_WIDTH_TOLERANCE,
    connectorMaxChannel: CONNECTOR_MAX_CHANNEL,
    neutralMinLightness: NEUTRAL_LINE_MIN_LIGHTNESS,
    neutralMaxLightness: NEUTRAL_LINE_MAX_LIGHTNESS,
    neutralWidth: NEUTRAL_LINE_WIDTH,
    minLength: MIN_EXTRACT_LENGTH,
    sampleStep: SAMPLE_STEP,
    maxSamples: MAX_SAMPLES
  })
}

/** From p to the segment ab. */
function pointSegmentDistance(p: number[], a: number[], b: number[]): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared
  t = Math.max(0, Math.min(1, t))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/** Douglas-Peucker, without recursion. */
function simplify(points: number[][], epsilon: number): number[][] {
  if (points.length <= 2) return points

  const keep = new Array<boolean>(points.length).fill(false)
  keep[0] = true
  keep[points.length - 1] = true
  const stack: [number, number][] = [[0, points.length - 1]]

  while (stack.length > 0) {
    const [first, last] = stack.pop()!
    let maxDistance = 0
    let index = -1
    for (let i = first + 1; i < last; i++) {
      const distance = pointSegmentDistance(points[i], points[first], points[last])
      if (distance > maxDistance) {
        maxDistance = distance
        index = i
      }
    }
    if (index !== -1 && maxDistance > epsilon) {
      keep[index] = true
      stack.push([first, index], [index, last])
    }
  }

  return points.filter((_, i) => keep[i])
}

// Whole units, for file size. Round once, for both files.
/** In world units, to filter the skeleton. */
function strokeLength(points: number[][]): number {
  let total = 0
  for (let i = 0; i < points.length - 1; i++) {
    total += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1])
  }
  return total
}

function roundPoints(points: number[][]): number[][] {
  const rounded: number[][] = []
  for (const [x, y] of points) {
    const rx = Math.round(x)
    const ry = Math.round(y)
    const last = rounded[rounded.length - 1]
    if (last && last[0] === rx && last[1] === ry) continue
    rounded.push([rx, ry])
  }
  return rounded
}

/** One decimal; whole units show as kinks when zoomed in. */
function roundCorridorPoints(points: number[][]): number[][] {
  const rounded: number[][] = []
  for (const [x, y] of points) {
    const rx = Math.round(x * 10) / 10
    const ry = Math.round(y * 10) / 10
    const last = rounded[rounded.length - 1]
    if (last && last[0] === rx && last[1] === ry) continue
    rounded.push([rx, ry])
  }
  return rounded
}

function serialize(rounded: number[][]): string {
  if (rounded.length < 2) return ''
  return 'M' + rounded.map(([x, y]) => `${x} ${y}`).join('L')
}

/** In world coordinates. */
async function extractDiscs(page: import('playwright').Page): Promise<RawDisc[]> {
  return await page.evaluate((cfg: {
    minSaturation: number
    minLightness: number
    maxLightness: number
    min: number
    max: number
    squareness: number
  }) => {
    const rgbToHsl = (r: number, g: number, b: number) => {
      const [rr, gg, bb] = [r / 255, g / 255, b / 255]
      const max = Math.max(rr, gg, bb)
      const min = Math.min(rr, gg, bb)
      const l = (max + min) / 2
      if (max === min) return { s: 0, l }
      const delta = max - min
      return { s: l > 0.5 ? delta / (2 - max - min) : delta / (max + min), l }
    }

    const out: { x: number, y: number, r: number, colour: string }[] = []
    for (const el of document.querySelectorAll('path')) {
      if (el.closest('defs')) continue

      const style = getComputedStyle(el)
      const match = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(style.fill)
      if (!match) continue
      const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])]
      const { s, l } = rgbToHsl(r, g, b)
      if (s < cfg.minSaturation || l < cfg.minLightness || l > cfg.maxLightness) continue

      const box = el.getBBox()
      if (Math.abs(box.width - box.height) > cfg.squareness) continue
      if (box.width < cfg.min || box.width > cfg.max) continue

      const hex = '#' + [r, g, b].map(v => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()
      out.push({ x: box.x + box.width / 2, y: box.y + box.height / 2, r: box.width / 2, colour: hex })
    }
    return out
  }, {
    minSaturation: MIN_SATURATION,
    minLightness: MIN_LIGHTNESS,
    maxLightness: MAX_LIGHTNESS,
    min: DISC_MIN,
    max: DISC_MAX,
    squareness: DISC_SQUARENESS
  })
}

/** From p to the segment ab. */
function segmentDistance(p: number[], a: number[], b: number[]): number {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) return Math.hypot(p[0] - a[0], p[1] - a[1])
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

/** A grey, admitted only as a neutral line. */
function isNeutralHex(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  if (max === min) return true
  const l = (max + min) / 2
  const s = l > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min)
  return s < MIN_SATURATION
}

function channelDistance(a: string, b: string): number {
  let worst = 0
  for (let i = 1; i < 7; i += 2) {
    worst = Math.max(worst, Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)))
  }
  return worst
}

/** Match by both position and colour; distance alone fails at interchanges. */
function collectStations(
  strokes: readonly SkeletonStroke[],
  discs: readonly RawDisc[]
): SkeletonStation[] {
  const lines = strokes.map(stroke => ({
    c: stroke.c,
    points: stroke.d.slice(1).split('L').map(pair => pair.split(' ').map(Number))
  }))

  const out: SkeletonStation[] = []
  for (const disc of discs) {
    let best = STATION_ON_LINE
    let colour: string | null = null
    for (const line of lines) {
      if (channelDistance(line.c, disc.colour) > STATION_COLOUR_TOLERANCE) continue
      for (let i = 0; i < line.points.length - 1; i++) {
        const d = segmentDistance([disc.x, disc.y], line.points[i], line.points[i + 1])
        if (d < best) {
          best = d
          colour = line.c
        }
      }
    }
    if (!colour) continue

    out.push({ x: Math.round(disc.x), y: Math.round(disc.y), r: Math.round(disc.r), c: colour })
  }
  return out
}

/** Write the corridors apart from the skeleton. See app/lib/map-corridors.ts. */
function writeCorridors(extracted: ExtractedStroke[], version: string): void {
  const corridors: CorridorEntry[] = extracted
    .filter(s => CORRIDOR_WIDTH_CLASSES.includes(s.w))
    .map(s => ({ w: s.w, c: s.c, pts: s.corridorPts }))

  const rail = corridors.filter(c => c.w === 25).length
  const brt = corridors.filter(c => c.w === 15).length
  const vertices = corridors.reduce((n, c) => n + c.pts.length, 0)
  log(`corridors: ${rail} rail + ${brt} BRT, ${vertices} vertices`)

  if (rail < MIN_RAIL_CORRIDORS) {
    throw new Error(`only ${rail} rail corridors (min ${MIN_RAIL_CORRIDORS}) — the width-25 predicate probably no longer matches this map edition`)
  }
  if (brt < MIN_BRT_CORRIDORS) {
    throw new Error(`only ${brt} BRT corridors (min ${MIN_BRT_CORRIDORS}) — the width-15 predicate probably no longer matches this map edition`)
  }

  /** Points only; they all look the same. */
  const connectors = extracted.filter(s => s.w === CONNECTOR_WIDTH).map(s => s.corridorPts)
  log(`connectors: ${connectors.length}`)
  if (connectors.length < MIN_CONNECTORS) {
    throw new Error(`only ${connectors.length} interchange connectors (min ${MIN_CONNECTORS}) — the ink/width-27 predicate probably no longer matches this map edition`)
  }

  const json = JSON.stringify({ version, corridors, connectors }) + '\n'
  if (json.length > MAX_CORRIDOR_BYTES) throw new Error(`${json.length} bytes exceeds ${MAX_CORRIDOR_BYTES}`)
  writeFileSync(CORRIDORS_OUT_PATH, json)
  log(`wrote ${path.relative(WEB_ROOT, CORRIDORS_OUT_PATH)} (${(json.length / 1024).toFixed(1)} KB)`)
}

async function main(): Promise<void> {
  const tiles = readdirSync(TILE_DIR).filter(f => /^tile-\d+-\d+\.svg$/.test(f)).sort()
  if (tiles.length === 0) throw new Error(`no tile SVGs in ${TILE_DIR}`)
  log(`source: ${tiles.length} tile SVGs in ${path.relative(WEB_ROOT, TILE_DIR)}`)

  const manifest = JSON.parse(readFileSync(path.join(TILE_DIR, 'manifest.json'), 'utf8'))
  const viewBox: number[] = manifest.viewBox

  const browser = await chromium.launch()
  /** tsx adds __name() calls, which the browser lacks. Every new page needs this. */
  const newPage = async () => {
    const p = await browser.newPage()
    await p.addInitScript(() => {
      // @ts-expect-error - shim for esbuild keepNames helper
      globalThis.__name = (fn: unknown) => fn
    })
    return p
  }
  let page = await newPage()

  // In order, so runs give the same output.
  const strokes = new Map<string, ExtractedStroke>()
  const discs = new Map<string, RawDisc>()

  try {
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i]
      // A new page every so often, or Chromium runs out of memory.
      if (i > 0 && i % PAGE_RECYCLE_TILES === 0) {
        await page.close()
        page = await newPage()
      }
      await page.goto('file://' + path.join(TILE_DIR, tile))
      const raw = await extractStrokes(page)

      for (const stroke of raw) {
        const pts = roundPoints(simplify(stroke.points, SIMPLIFY_EPSILON))
        const d = serialize(pts)
        if (!d) continue
        const key = `${stroke.color}|${stroke.width}|${d}`
        if (strokes.has(key)) continue

        const xs = stroke.points.map(p => p[0])
        const ys = stroke.points.map(p => p[1])
        strokes.set(key, {
          c: stroke.color,
          w: stroke.width,
          cx: Math.round((Math.min(...xs) + Math.max(...xs)) / 2),
          cy: Math.round((Math.min(...ys) + Math.max(...ys)) / 2),
          d,
          pts,
          // From the raw samples, never from `pts`.
          corridorPts: roundCorridorPoints(simplify(stroke.points, CORRIDOR_SIMPLIFY_EPSILON))
        })
      }

      // A disc near an edge is in several tiles.
      for (const disc of await extractDiscs(page)) {
        discs.set(`${Math.round(disc.x)}|${Math.round(disc.y)}|${disc.colour}`, disc)
      }
    }
  } finally {
    await browser.close()
  }

  const extracted = [...strokes.values()]
  log(`extracted ${extracted.length} unique strokes across widths ${[...CORRIDOR_WIDTH_CLASSES, CONNECTOR_WIDTH].join('/')}`)

  writeCorridors(extracted, manifest.version)

  /**
   * Rail only from here, or a TJ disc could join a rail line. Check with `git diff
   * app/data/map-skeleton.json`.
   */
  const list: SkeletonStroke[] = extracted
    .filter(s => WIDTH_CLASSES.includes(s.w))
    // See NEUTRAL_LINE_MIN_LIGHTNESS.
    .filter(s => !isNeutralHex(s.c))
    // Long lines only, for the animation.
    .filter(s => strokeLength(s.pts) >= MIN_LENGTH)
    .map(({ c, w, cx, cy, d }) => ({ c, w, cx, cy, d }))
  const vertices = list.reduce((n, s) => n + s.d.split('L').length, 0)
  log(`skeleton: ${list.length} rail strokes, ${vertices} vertices`)

  const byLine = new Map<string, number>()
  for (const s of list) byLine.set(`${s.c}@${s.w}`, (byLine.get(`${s.c}@${s.w}`) ?? 0) + 1)
  log(`${byLine.size} distinct line colours: ${[...byLine].map(([k, n]) => `${k}x${n}`).join(' ')}`)

  if (list.length < MIN_STROKES) {
    throw new Error(`only ${list.length} strokes (min ${MIN_STROKES}) — the corridor predicate probably no longer matches this map edition`)
  }
  if (list.length > MAX_STROKES) throw new Error(`${list.length} strokes exceeds ${MAX_STROKES}`)
  if (vertices > MAX_VERTICES) throw new Error(`${vertices} vertices exceeds ${MAX_VERTICES}`)

  const stations = collectStations(list, [...discs.values()])
  log(`${stations.length} station markers`)
  if (stations.length < MIN_STATIONS) {
    throw new Error(`only ${stations.length} stations (min ${MIN_STATIONS}) — check the operator filter against points.json`)
  }

  // Has its own viewBox, since it is needed before the manifest. A test compares them.
  const doc = { version: manifest.version, viewBox, strokes: list, stations }
  const json = JSON.stringify(doc) + '\n'
  if (json.length > MAX_BYTES) throw new Error(`${json.length} bytes exceeds ${MAX_BYTES}`)

  writeFileSync(OUT_PATH, json)
  log(`wrote ${path.relative(WEB_ROOT, OUT_PATH)} (${(json.length / 1024).toFixed(1)} KB)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
