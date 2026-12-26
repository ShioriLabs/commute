/**
 * Cut the FDTJ map PDF into a grid of SVG and WebP tiles, with a manifest. Needs pdf2svg and
 * Playwright. Run `pnpm map:update "<edition>.pdf"`.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { stampServiceWorker } from './stamp-service-worker'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(SCRIPT_DIR, '..')
const REPO_ROOT = path.resolve(WEB_ROOT, '..', '..')
// No defaults, or an old edition is built by mistake.
if (!process.env.MAP_PDF || !process.env.MAP_VERSION) {
  throw new Error('MAP_PDF and MAP_VERSION are required; use `pnpm map:update "<edition>.pdf"`')
}
const PDF_PATH = path.resolve(REPO_ROOT, process.env.MAP_PDF)
const VERSION = process.env.MAP_VERSION
const OUT_DIR = path.join(WEB_ROOT, 'public', 'maps', 'fdtj')
const SW_PATH = path.join(WEB_ROOT, 'public', 'service-worker.js')
/** 8 is the best trade: 4 needs three times the memory on phones, 12 only adds requests. */
const GRID_ROWS = 8
const GRID_COLS = 8
/** Avoids gaps between tiles, in SVG units. */
const TILE_PAD = 0.5
/** Scale per tier. 0.5 halves the memory at its peak. No tier 4; see pickTier in app/lib/map-renderer.ts. */
const RASTER_TIERS = [0.5, 1, 2] as const
const RASTER_QUALITY = 80
/** Shown first, and under tiles still loading. 768 would save 90 KB but look worse. */
const PREVIEW_WIDTH = 1280

type BBox = { x: number, y: number, w: number, h: number }
type LeafInfo = { selector: string, bbox: BBox }

function log(msg: string): void {
  console.log(`[build-map-tiles] ${msg}`)
}

/** Only the rasters, since only they are fetched with a version. */
function hashTileOutputs(): string {
  const h = createHash('sha256')
  const names = readdirSync(OUT_DIR)
    .filter(f => /^tile-\d+-\d+@[\d.]+x\.webp$/.test(f) || f === 'preview.webp')
    .sort()
  for (const name of names) {
    h.update(name)
    h.update(readFileSync(path.join(OUT_DIR, name)))
  }
  return h.digest('hex').slice(0, 8)
}

function runPdf2Svg(pdfPath: string, outSvgPath: string): void {
  try {
    execFileSync('pdf2svg', [pdfPath, outSvgPath, '1'], { stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (err) {
    throw new Error(
      `pdf2svg failed. Is it installed? (apt install pdf2svg / brew install pdf2svg)\n${(err as Error).message}`
    )
  }
}

function parseMasterViewBox(svg: string): BBox {
  const m = svg.match(/<svg[^>]*viewBox="([^"]+)"/)
  if (!m) throw new Error('Could not find viewBox on root <svg>')
  const [x, y, w, h] = m[1].split(/\s+/).map(Number)
  return { x, y, w, h }
}

function bboxesIntersect(a: BBox, b: BBox): boolean {
  return !(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)
}

/** Every drawn element with its box and selector. Goes into <g>, never <defs>. */
async function collectLeafBBoxes(page: Page): Promise<LeafInfo[]> {
  return await page.evaluate(() => {
    const LEAF_TAGS = new Set([
      'path', 'use', 'rect', 'circle', 'ellipse', 'line', 'polyline',
      'polygon', 'text', 'image'
    ])
    const root = document.querySelector('svg')
    if (!root) throw new Error('No <svg> root found in loaded document')

    const indexOf = (el: Element): number => {
      const parent = el.parentElement
      if (!parent) return 0
      return Array.from(parent.children).indexOf(el)
    }
    const selectorFor = (el: Element): string => {
      const parts: string[] = []
      let cur: Element | null = el
      while (cur && cur.nodeName.toLowerCase() !== 'svg') {
        parts.unshift(`${cur.nodeName.toLowerCase()}:nth-child(${indexOf(cur) + 1})`)
        cur = cur.parentElement
      }
      return parts.join(' > ')
    }

    const leaves: LeafInfo[] = []
    const walk = (el: Element): void => {
      const tag = el.nodeName.toLowerCase()
      if (tag === 'defs') return
      if (LEAF_TAGS.has(tag)) {
        try {
          const b = (el as SVGGraphicsElement).getBBox()
          if (!isFinite(b.x) || !isFinite(b.y) || !isFinite(b.width) || !isFinite(b.height)) return
          if (b.width === 0 && b.height === 0) return
          // To document coordinates.
          const ctm = (el as SVGGraphicsElement).getCTM()
          // The nearest viewport is the <svg>.
          let x1 = b.x, y1 = b.y, x2 = b.x + b.width, y2 = b.y + b.height
          if (ctm) {
            const pts = [
              [x1, y1], [x2, y1], [x1, y2], [x2, y2]
            ].map(([x, y]) => ({
              X: ctm.a * x + ctm.c * y + ctm.e,
              Y: ctm.b * x + ctm.d * y + ctm.f
            }))
            x1 = Math.min(...pts.map(p => p.X))
            y1 = Math.min(...pts.map(p => p.Y))
            x2 = Math.max(...pts.map(p => p.X))
            y2 = Math.max(...pts.map(p => p.Y))
          }
          leaves.push({
            selector: selectorFor(el),
            bbox: { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
          })
        } catch {
          // some elements have no box
        }
        return
      }
      // Go into containers.
      for (const child of Array.from(el.children)) {
        walk(child)
      }
    }
    for (const child of Array.from(root.children)) {
      walk(child)
    }
    return leaves
  })
}

/** The given elements with their parents, whose transforms they need. */
async function extractSubtreeForTile(page: Page, selectors: string[]): Promise<string> {
  return await page.evaluate((sels: string[]) => {
    const root = document.querySelector('svg')!
    const keep = new Set<Element>()
    for (const sel of sels) {
      const el = root.querySelector(`:scope > ${sel}`)
      if (!el) continue
      keep.add(el)
      // Keep every parent below the root.
      let p = el.parentElement
      while (p && (p as Element) !== (root as Element)) {
        keep.add(p)
        p = p.parentElement
      }
    }
    /** Drop anything not in `keep`. */
    const cloneFiltered = (src: Element): Element | null => {
      if (!keep.has(src) && !sels.length) return null
      if (!keep.has(src)) return null
      const c = src.cloneNode(false) as Element
      for (const child of Array.from(src.children)) {
        const cc = cloneFiltered(child)
        if (cc) c.appendChild(cc)
      }
      return c
    }
    const parts: string[] = []
    for (const child of Array.from(root.children)) {
      if (child.nodeName.toLowerCase() === 'defs') continue
      const filtered = cloneFiltered(child)
      if (filtered) parts.push(filtered.outerHTML)
    }
    return parts.join('\n')
  }, selectors)
}

/** By id, however deep, so pruneDefs can use them directly. */
async function collectDefsById(page: Page): Promise<Map<string, string>> {
  const entries = await page.evaluate(() => {
    const defs = document.querySelector('svg > defs')
    if (!defs) return [] as [string, string][]
    const out: [string, string][] = []
    const all = defs.querySelectorAll('[id]')
    for (const el of Array.from(all)) {
      out.push([el.id, el.outerHTML])
    }
    return out
  })
  return new Map(entries)
}

/** From href and url(#id). */
function collectReferencedIds(fragment: string): Set<string> {
  const ids = new Set<string>()
  const patterns = [
    /xlink:href="#([^"]+)"/g,
    /\shref="#([^"]+)"/g,
    /url\(#([^)]+)\)/g
  ]
  for (const re of patterns) {
    let m: RegExpExecArray | null
    while ((m = re.exec(fragment)) !== null) ids.add(m[1])
  }
  return ids
}

/** The definitions a tile uses, and those they use. */
function pruneDefs(defsById: Map<string, string>, keepIds: Set<string>): string {
  if (!defsById.size) return ''
  const finalIds = new Set<string>()
  const queue: string[] = []
  for (const id of keepIds) {
    if (defsById.has(id)) {
      finalIds.add(id)
      queue.push(id)
    }
  }
  while (queue.length) {
    const id = queue.shift()!
    const html = defsById.get(id)
    if (!html) continue
    const refs = collectReferencedIds(html)
    for (const r of refs) {
      if (!finalIds.has(r) && defsById.has(r)) {
        finalIds.add(r)
        queue.push(r)
      }
    }
  }
  if (!finalIds.size) return ''
  const parts: string[] = []
  for (const id of finalIds) {
    parts.push(defsById.get(id)!)
  }
  return `<defs>\n${parts.join('\n')}\n</defs>`
}

function writeTile(row: number, col: number, viewBox: BBox, defsBlock: string, body: string): void {
  const filename = path.join(OUT_DIR, `tile-${row}-${col}.svg`)
  const vb = `${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`
  const svg
    = `<?xml version="1.0" encoding="UTF-8"?>\n`
      + `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" `
      + `viewBox="${vb}" width="${viewBox.w}" height="${viewBox.h}">\n`
      + (defsBlock ? defsBlock + '\n' : '')
      + body + '\n'
      + `</svg>\n`
  writeFileSync(filename, svg)
}

/** Draw an SVG to WebP through a canvas; Playwright only takes PNG and JPEG. */
async function rasterizeSvgToWebP(
  page: Page,
  svgPath: string,
  outPath: string,
  pxW: number,
  pxH: number,
  quality: number
): Promise<void> {
  // Read here, since the page can't load file:// images.
  const svgText = readFileSync(svgPath, 'utf8')
  const html = `<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0;background:#fff}canvas{display:block}</style></head><body><canvas id="c" width="${pxW}" height="${pxH}"></canvas></body></html>`
  await page.setViewportSize({ width: pxW, height: pxH })
  // setContent fails while an SVG is open.
  await page.goto('about:blank')
  await page.setContent(html, { waitUntil: 'load' })

  const base64 = await page.evaluate(async ({ svg, w, h, q }: { svg: string, w: number, h: number, q: number }) => {
    const canvas = document.getElementById('c') as HTMLCanvasElement
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    const svgBlob = new Blob([svg], { type: 'image/svg+xml' })
    const objectUrl = URL.createObjectURL(svgBlob)
    try {
      await new Promise<void>((resolve, reject) => {
        const img = new Image()
        img.onload = () => {
          ctx.drawImage(img, 0, 0, w, h)
          resolve()
        }
        img.onerror = () => reject(new Error('SVG <img> load failed'))
        img.src = objectUrl
      })
    } finally {
      URL.revokeObjectURL(objectUrl)
    }
    const blob: Blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        b => b ? resolve(b) : reject(new Error('canvas.toBlob returned null')),
        'image/webp',
        q / 100
      )
    })
    const buffer = await blob.arrayBuffer()
    let binary = ''
    const bytes = new Uint8Array(buffer)
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return btoa(binary)
  }, { svg: svgText, w: pxW, h: pxH, q: quality })

  writeFileSync(outPath, Buffer.from(base64, 'base64'))
}

/** A small picture of the whole map, shown first. */
async function rasterizePreview(
  page: Page,
  masterSvgPath: string,
  outPath: string,
  viewBox: BBox,
  targetWidth: number,
  quality: number
): Promise<{ w: number, h: number }> {
  const aspect = viewBox.h / viewBox.w
  const w = targetWidth
  const h = Math.round(targetWidth * aspect)
  await rasterizeSvgToWebP(page, masterSvgPath, outPath, w, h, quality)
  return { w, h }
}

async function main(): Promise<void> {
  log(`source PDF: ${PDF_PATH}`)
  mkdirSync(OUT_DIR, { recursive: true })
  const tmp = mkdtempSync(path.join(tmpdir(), 'fdtj-tiles-'))
  const masterSvgPath = path.join(tmp, 'master.svg')

  try {
    log('converting PDF -> master SVG via pdf2svg...')
    runPdf2Svg(PDF_PATH, masterSvgPath)
    const masterSvg = readFileSync(masterSvgPath, 'utf8')
    const viewBox = parseMasterViewBox(masterSvg)
    log(`master viewBox: ${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`)

    log('launching headless Chromium to measure element bboxes...')
    const browser = await chromium.launch()
    const page = await browser.newPage()
    // tsx adds __name() calls, which the browser lacks.
    await page.addInitScript(() => {
      // @ts-expect-error - shim for esbuild keepNames helper
      globalThis.__name = (fn: unknown) => fn
    })
    await page.goto('file://' + masterSvgPath)
    await page.waitForLoadState('networkidle')

    log('collecting defs by id (glyphs, clipPaths, gradients, etc.)...')
    const defsById = await collectDefsById(page)
    log(`collected ${defsById.size} id-bearing defs entries`)

    log('collecting leaf bboxes (this may take a moment for ~25k elements)...')
    const leaves = await collectLeafBBoxes(page)
    log(`collected ${leaves.length} leaf bboxes`)

    // Tile bounds
    const tileW = viewBox.w / GRID_COLS
    const tileH = viewBox.h / GRID_ROWS
    const tileBounds: BBox[][] = []
    for (let r = 0; r < GRID_ROWS; r++) {
      const row: BBox[] = []
      for (let c = 0; c < GRID_COLS; c++) {
        row.push({
          x: viewBox.x + c * tileW - TILE_PAD,
          y: viewBox.y + r * tileH - TILE_PAD,
          w: tileW + 2 * TILE_PAD,
          h: tileH + 2 * TILE_PAD
        })
      }
      tileBounds.push(row)
    }

    /** Elements per tile */
    const tileSelectors: string[][][] = tileBounds.map(row => row.map(() => []))
    for (const leaf of leaves) {
      for (let r = 0; r < GRID_ROWS; r++) {
        for (let c = 0; c < GRID_COLS; c++) {
          if (bboxesIntersect(leaf.bbox, tileBounds[r][c])) {
            tileSelectors[r][c].push(leaf.selector)
          }
        }
      }
    }

    // Write the SVGs.
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const sels = tileSelectors[r][c]
        const body = sels.length ? await extractSubtreeForTile(page, sels) : ''
        const refs = collectReferencedIds(body)
        const tileDefs = pruneDefs(defsById, refs)
        const tileViewBox: BBox = {
          x: viewBox.x + c * tileW,
          y: viewBox.y + r * tileH,
          w: tileW,
          h: tileH
        }
        writeTile(r, c, tileViewBox, tileDefs, body)
        log(`  tile-${r}-${c}.svg: ${sels.length} leaves, ${refs.size} defs ids`)
      }
    }

    // After all the SVGs are written.
    log(`rasterizing tiles to WebP at tiers ${RASTER_TIERS.join(', ')}...`)
    for (let r = 0; r < GRID_ROWS; r++) {
      for (let c = 0; c < GRID_COLS; c++) {
        const tileSvgPath = path.join(OUT_DIR, `tile-${r}-${c}.svg`)
        for (const tier of RASTER_TIERS) {
          const pxW = Math.round(tileW * tier)
          const pxH = Math.round(tileH * tier)
          const outPath = path.join(OUT_DIR, `tile-${r}-${c}@${tier}x.webp`)
          await rasterizeSvgToWebP(page, tileSvgPath, outPath, pxW, pxH, RASTER_QUALITY)
        }
        log(`  rasterized tile ${r}-${c} @ ${RASTER_TIERS.map(t => `${t}x`).join('/')}`)
      }
    }

    // The preview.
    log(`rendering preview.webp at width ${PREVIEW_WIDTH}px...`)
    const previewSize = await rasterizePreview(
      page,
      masterSvgPath,
      path.join(OUT_DIR, 'preview.webp'),
      viewBox,
      PREVIEW_WIDTH,
      RASTER_QUALITY
    )
    log(`  preview.webp: ${previewSize.w}x${previewSize.h}`)

    await browser.close()

    // A hash of the output. `version` is the PDF's edition and stays the same on a re-tile, so the
    // edge would serve old tiles.
    const buildHash = hashTileOutputs()

    const manifest = {
      version: VERSION,
      // Added to tile URLs as `?v=`. See tileUrl() in app/lib/map-renderer-tile-source.ts.
      build: buildHash,
      source: path.basename(PDF_PATH),
      viewBox: [viewBox.x, viewBox.y, viewBox.w, viewBox.h],
      grid: { rows: GRID_ROWS, cols: GRID_COLS },
      tileSize: { w: tileW, h: tileH },
      raster: {
        format: 'webp',
        tiers: [...RASTER_TIERS]
      },
      preview: {
        url: 'preview.webp',
        w: previewSize.w,
        h: previewSize.h
      }
    }
    writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
    log(`wrote manifest.json + ${GRID_ROWS * GRID_COLS} SVG tiles + ${GRID_ROWS * GRID_COLS * RASTER_TIERS.length} WebP rasters + preview to ${OUT_DIR}`)

    // The service worker names its cache after this. Write and commit both together.
    writeFileSync(SW_PATH, stampServiceWorker(readFileSync(SW_PATH, 'utf8'), buildHash))
    log(`stamped TILE_BUILD=${buildHash} into ${path.relative(WEB_ROOT, SW_PATH)}`)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
