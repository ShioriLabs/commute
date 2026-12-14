/*
 * Finds station marker discs in a raster: near-white components fully enclosed by
 * ink. Centre = component bbox centre (glyphs inside the disc punch holes in the
 * component but never move its bbox). Eyeballed centres were ~25u off; use this.
 */

import path from 'node:path'
import sharp from 'sharp'
import type { Raster } from './map-pdf'

export interface Disc {
  cx: number
  cy: number
  /** World-unit bbox size and pixel-area-in-world-units of the white component. */
  w: number
  h: number
  area: number
}

export const WHITE = 252
const MIN_DIM = 10

export function findDiscs(r: Raster, threshold = WHITE): Disc[] {
  const { width: w, height: h, data, scale } = r
  const n = w * h
  const white = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const o = i * 3
    if (data[o] >= threshold && data[o + 1] >= threshold && data[o + 2] >= threshold) white[i] = 1
  }
  const seen = new Uint8Array(n)
  const queue = new Int32Array(n)
  const out: Disc[] = []
  for (let start = 0; start < n; start++) {
    if (!white[start] || seen[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    seen[start] = 1
    let x0 = w
    let y0 = h
    let x1 = -1
    let y1 = -1
    let count = 0
    let edge = false
    while (head < tail) {
      const i = queue[head++]
      const px = i % w
      const py = (i - px) / w
      count++
      if (px < x0) x0 = px
      if (px > x1) x1 = px
      if (py < y0) y0 = py
      if (py > y1) y1 = py
      if (px === 0 || py === 0 || px === w - 1 || py === h - 1) edge = true
      const next = [px > 0 ? i - 1 : -1, px < w - 1 ? i + 1 : -1, py > 0 ? i - w : -1, py < h - 1 ? i + w : -1]
      for (const j of next) {
        if (j < 0 || !white[j] || seen[j]) continue
        seen[j] = 1
        queue[tail++] = j
      }
    }
    const bw = (x1 - x0 + 1) / scale
    const bh = (y1 - y0 + 1) / scale
    if (edge || bw < MIN_DIM || bh < MIN_DIM) continue
    out.push({
      cx: r.x0 + (x0 + x1 + 1) / 2 / scale,
      cy: r.y0 + (y0 + y1 + 1) / 2 / scale,
      w: bw,
      h: bh,
      area: count / scale / scale
    })
  }
  return out
}

export function nearestDisc(discs: Disc[], x: number, y: number, within: number): Disc | null {
  let best: Disc | null = null
  let bestD = within
  for (const d of discs) {
    const dist = Math.hypot(d.cx - x, d.cy - y)
    if (dist <= bestD) {
      best = d
      bestD = dist
    }
  }
  return best
}

/** Same disc shape (a triangle glyph is 20.8x17, a halte disc 17.8 square, a KCI disc 35.8). */
export function sameKind(a: Disc, b: Disc, tol = 2): boolean {
  return Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol
}

interface TileGrid {
  rows: number
  cols: number
  tileW: number
  tileH: number
}

/**
 * World-rect crops stitched across the committed @2x WebP tiles. The "before" side of a
 * re-tile: the old PDF is usually gone, and resvg panics on pdf2svg's tile SVGs.
 */
export function webpTileSource(dir: string, grid: TileGrid) {
  const cache = new Map<string, Promise<{ data: Buffer, width: number, height: number }>>()
  function tile(r: number, c: number) {
    const key = `${r}-${c}`
    let hit = cache.get(key)
    if (!hit) {
      hit = sharp(path.join(dir, `tile-${r}-${c}@2x.webp`))
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
        .then(({ data, info }) => ({ data, width: info.width, height: info.height }))
      cache.set(key, hit)
    }
    return hit
  }
  return async function clip(rect: [number, number, number, number]): Promise<Raster> {
    const first = await tile(0, 0)
    const scale = first.width / grid.tileW
    const x0 = Math.floor(rect[0] * scale) / scale
    const y0 = Math.floor(rect[1] * scale) / scale
    const width = Math.ceil((rect[2] - x0) * scale)
    const height = Math.ceil((rect[3] - y0) * scale)
    const data = new Uint8Array(width * height * 3).fill(255)
    const tiles = new Map<string, { data: Buffer, width: number, height: number }>()
    const r0 = Math.max(0, Math.floor(y0 / grid.tileH))
    const r1 = Math.min(grid.rows - 1, Math.floor((y0 + height / scale) / grid.tileH))
    const c0 = Math.max(0, Math.floor(x0 / grid.tileW))
    const c1 = Math.min(grid.cols - 1, Math.floor((x0 + width / scale) / grid.tileW))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) tiles.set(`${r}-${c}`, await tile(r, c))
    for (let py = 0; py < height; py++) {
      const wy = y0 + (py + 0.5) / scale
      const r = Math.floor(wy / grid.tileH)
      if (r < 0 || r >= grid.rows) continue
      for (let px = 0; px < width; px++) {
        const wx = x0 + (px + 0.5) / scale
        const c = Math.floor(wx / grid.tileW)
        if (c < 0 || c >= grid.cols) continue
        const t = tiles.get(`${r}-${c}`)!
        const tx = Math.min(t.width - 1, Math.floor((wx - c * grid.tileW) * scale))
        const ty = Math.min(t.height - 1, Math.floor((wy - r * grid.tileH) * scale))
        const s = (ty * t.width + tx) * 3
        const d = (py * width + px) * 3
        data[d] = t.data[s]
        data[d + 1] = t.data[s + 1]
        data[d + 2] = t.data[s + 2]
      }
    }
    return { x0, y0, scale, width, height, data }
  }
}
