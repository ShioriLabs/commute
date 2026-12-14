import { mkdirSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type { MapPdf, Raster } from './map-pdf'
import type { Outcome } from './map-points-refit'

type Rect = [number, number, number, number]

export interface Grid { rows: number, cols: number, tileW: number, tileH: number }

/** Per tile, the world bbox of pixels that changed between two @1x WebP sets. */
export async function changedRegions(beforeDir: string, afterDir: string, grid: Grid) {
  const out: { tile: string, px: number, rect: Rect }[] = []
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const name = `tile-${r}-${c}@1x.webp`
      const [a, b] = await Promise.all(
        [beforeDir, afterDir].map(d => sharp(path.join(d, name)).greyscale().raw().toBuffer({ resolveWithObject: true }))
      )
      if (a.info.width !== b.info.width || a.info.height !== b.info.height) {
        out.push({ tile: `${r}-${c}`, px: -1, rect: [c * grid.tileW, r * grid.tileH, (c + 1) * grid.tileW, (r + 1) * grid.tileH] })
        continue
      }
      const w = a.info.width
      let n = 0
      let x0 = w
      let y0 = a.info.height
      let x1 = -1
      let y1 = -1
      for (let i = 0; i < a.data.length; i++) {
        if (Math.abs(a.data[i] - b.data[i]) <= 60) continue
        n++
        const x = i % w
        const y = (i - x) / w
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
      if (n < 50) continue
      const s = w / grid.tileW
      out.push({
        tile: `${r}-${c}`,
        px: n,
        rect: [c * grid.tileW + x0 / s, r * grid.tileH + y0 / s, c * grid.tileW + (x1 + 1) / s, r * grid.tileH + (y1 + 1) / s].map(Math.round) as Rect
      })
    }
  }
  return out
}

interface Label { id: string, text: string, ax: number, ay: number, bx: number, by: number }

export function labelDiff(before: Label[], after: Label[]) {
  const old = new Map(before.map(l => [l.id, l]))
  const now = new Map(after.map(l => [l.id, l]))
  const added = after.filter(l => !old.has(l.id)).map(l => `${l.id} "${l.text}"`)
  const gone = before.filter(l => !now.has(l.id)).map(l => `${l.id} "${l.text}"`)
  const moved: string[] = []
  const retext: string[] = []
  for (const l of after) {
    const o = old.get(l.id)
    if (!o) continue
    const d = Math.hypot((l.ax + l.bx) / 2 - (o.ax + o.bx) / 2, (l.ay + l.by) / 2 - (o.ay + o.by) / 2)
    if (d > 3) moved.push(`${l.id} ${d.toFixed(0)}u`)
    if (l.text !== o.text) retext.push(`${l.id} "${o.text}" -> "${l.text}"`)
  }
  return { added, gone, moved, retext }
}

function overlay(width: number, height: number, origin: [number, number], scale: number, rings: { x: number, y: number, r: number, color: string }[]) {
  const circles = rings
    .map(g => `<circle cx="${(g.x - origin[0]) * scale}" cy="${(g.y - origin[1]) * scale}" r="${g.r * scale}" fill="none" stroke="${g.color}" stroke-width="2"/>`)
    .join('')
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${circles}</svg>`)
}

async function panel(r: Raster, rings: { x: number, y: number, r: number, color: string }[], label: string) {
  const base = sharp(Buffer.from(r.data), { raw: { width: r.width, height: r.height, channels: 3 } })
  const text = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r.width}" height="24"><rect width="100%" height="24" fill="white"/><text x="6" y="17" font-family="sans-serif" font-size="14">${label}</text></svg>`
  )
  return base
    .composite([{ input: overlay(r.width, r.height, [r.x0, r.y0], r.scale, rings), top: 0, left: 0 }, { input: text, top: 0, left: 0 }])
    .png()
    .toBuffer()
}

/** old | new crops per non-trivial outcome. Red = old coords, magenta = new. */
export async function pointSheets(
  outDir: string,
  outcomes: Outcome[],
  radius: Map<string, number>,
  before: (rect: Rect) => Promise<Raster>,
  pdf: MapPdf
): Promise<Map<string, string>> {
  const files = new Map<string, string>()
  mkdirSync(outDir, { recursive: true })
  for (const o of outcomes.filter(o => o.status === 'moved' || o.status === 'manual')) {
    const xs = [o.from[0], o.from[2], ...(o.to ? [o.to[0], o.to[2]] : [])]
    const ys = [o.from[1], o.from[3], ...(o.to ? [o.to[1], o.to[3]] : [])]
    const half = Math.max(110, (Math.max(...xs) - Math.min(...xs)) / 2 + 60, (Math.max(...ys) - Math.min(...ys)) / 2 + 60)
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2
    const rect: Rect = [cx - half, cy - half, cx + half, cy + half]
    const r = radius.get(o.id) ?? 12
    const ring = (q: number[], color: string) => [
      { x: q[0], y: q[1], r, color },
      { x: q[2], y: q[3], r, color }
    ]
    const oldRings = ring(o.from, 'red')
    const newRings = [...oldRings, ...(o.to ? ring(o.to, 'magenta') : [])]
    const a = await panel(await before(rect), oldRings, `${o.id} OLD`)
    const b = await panel(pdf.renderClip(rect, 2), newRings, `${o.id} NEW ${o.rule ?? o.status}`)
    const [ma, mb] = await Promise.all([sharp(a).metadata(), sharp(b).metadata()])
    const file = path.join(outDir, `${o.id}.png`)
    await sharp({ create: { width: ma.width! + mb.width! + 8, height: Math.max(ma.height!, mb.height!), channels: 3, background: '#888' } })
      .composite([{ input: a, left: 0, top: 0 }, { input: b, left: ma.width! + 8, top: 0 }])
      .png()
      .toFile(file)
    files.set(o.id, file)
  }
  return files
}
