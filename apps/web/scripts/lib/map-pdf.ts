/*
 * The one place the map tooling touches the FDTJ PDF's text layer and raster.
 *
 * Wraps the `mupdf` WASM build (the engine PyMuPDF binds), so line geometry and
 * renders match what the old Python label builder saw. PDF points ARE world units:
 * the page MediaBox is the map viewBox, so nothing here translates coordinates.
 */

import { readFileSync } from 'node:fs'
import * as mupdf from 'mupdf'

export interface PdfSpan {
  text: string
  font: string
  size: number
  color: string
  bbox: [number, number, number, number]
}

export interface PdfLine {
  dir: [number, number]
  spans: PdfSpan[]
}

export interface PdfWord {
  text: string
  cx: number
  cy: number
  bbox: [number, number, number, number]
  size: number
}

export interface Raster {
  /** World-space origin of pixel (0,0). */
  x0: number
  y0: number
  /** Pixels per world unit. */
  scale: number
  width: number
  height: number
  /** Tightly packed RGB, 3 bytes per pixel. */
  data: Uint8Array
}

export interface MapPdf {
  mediaBox: [number, number, number, number]
  lines(): PdfLine[]
  words(): PdfWord[]
  renderClip(rect: [number, number, number, number], scale: number): Raster
}

function hex(color: number[] | undefined): string {
  if (!color || color.length === 0) return '#000000'
  const c = color.length === 1 ? [color[0], color[0], color[0]] : color.slice(0, 3)
  return '#' + c.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
}

function quadBox(q: number[]): [number, number, number, number] {
  const xs = [q[0], q[2], q[4], q[6]]
  const ys = [q[1], q[3], q[5], q[7]]
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

function union(a: [number, number, number, number], b: [number, number, number, number]): [number, number, number, number] {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
}

interface RawChar {
  c: string
  font: string
  size: number
  color: string
  box: [number, number, number, number]
}

export function openMap(pdfPath: string): MapPdf {
  const doc = mupdf.Document.openDocument(readFileSync(pdfPath), 'application/pdf')
  const page = doc.loadPage(0)
  const b = page.getBounds()
  const mediaBox: [number, number, number, number] = [b[0], b[1], b[2], b[3]]

  let list: mupdf.DisplayList | null = null
  let rawLines: { dir: [number, number], chars: RawChar[] }[] | null = null
  function raw() {
    if (rawLines) return rawLines
    const out: { dir: [number, number], chars: RawChar[] }[] = []
    const stext = page.toStructuredText('preserve-whitespace')
    let current: { dir: [number, number], chars: RawChar[] } | null = null
    stext.walk({
      beginLine(_bbox, _wmode, direction) {
        current = { dir: [direction[0], direction[1]], chars: [] }
      },
      onChar(c, _origin, font, size, quad, color) {
        current?.chars.push({ c, font: font.getName(), size, color: hex(color as number[]), box: quadBox(quad as number[]) })
      },
      endLine() {
        if (current) out.push(current)
        current = null
      }
    })
    rawLines = out
    return out
  }

  // PyMuPDF's `dict` shape: a span is a maximal run of one font, size and colour.
  function lines(): PdfLine[] {
    return raw().map((line) => {
      const spans: PdfSpan[] = []
      for (const ch of line.chars) {
        const last = spans[spans.length - 1]
        if (last && last.font === ch.font && last.size === ch.size && last.color === ch.color) {
          last.text += ch.c
          last.bbox = union(last.bbox, ch.box)
        } else {
          spans.push({ text: ch.c, font: ch.font, size: ch.size, color: ch.color, bbox: [...ch.box] })
        }
      }
      return { dir: line.dir, spans }
    })
  }

  function words(): PdfWord[] {
    const out: PdfWord[] = []
    for (const line of raw()) {
      let cur: { text: string, bbox: [number, number, number, number], size: number } | null = null
      const flush = () => {
        if (cur && cur.text.trim()) {
          out.push({ text: cur.text, bbox: cur.bbox, size: cur.size, cx: (cur.bbox[0] + cur.bbox[2]) / 2, cy: (cur.bbox[1] + cur.bbox[3]) / 2 })
        }
        cur = null
      }
      for (const ch of line.chars) {
        if (/\s/.test(ch.c)) {
          flush()
          continue
        }
        if (cur) {
          cur.text += ch.c
          cur.bbox = union(cur.bbox, ch.box)
        } else {
          cur = { text: ch.c, bbox: [...ch.box], size: ch.size }
        }
      }
      flush()
    }
    return out
  }

  function renderClip(rect: [number, number, number, number], scale: number): Raster {
    const ix0 = Math.floor(rect[0] * scale)
    const iy0 = Math.floor(rect[1] * scale)
    const ix1 = Math.ceil(rect[2] * scale)
    const iy1 = Math.ceil(rect[3] * scale)
    const pix = new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [ix0, iy0, ix1, iy1], false)
    pix.clear(255)
    const dev = new mupdf.DrawDevice(mupdf.Matrix.scale(scale, scale), pix)
    list ??= page.toDisplayList()
    list.run(dev, mupdf.Matrix.identity)
    dev.close()
    const width = pix.getWidth()
    const height = pix.getHeight()
    const stride = pix.getStride()
    const src = pix.getPixels()
    const data = new Uint8Array(width * height * 3)
    for (let y = 0; y < height; y++) data.set(src.subarray(y * stride, y * stride + width * 3), y * width * 3)
    pix.destroy()
    dev.destroy()
    return { x0: ix0 / scale, y0: iy0 / scale, scale, width, height, data }
  }

  return { mediaBox, lines, words, renderClip }
}

export function cropRaster(src: Raster, rect: [number, number, number, number]): Raster | null {
  const ix0 = Math.floor((rect[0] - src.x0) * src.scale)
  const iy0 = Math.floor((rect[1] - src.y0) * src.scale)
  const ix1 = Math.ceil((rect[2] - src.x0) * src.scale)
  const iy1 = Math.ceil((rect[3] - src.y0) * src.scale)
  if (ix0 < 0 || iy0 < 0 || ix1 > src.width || iy1 > src.height) return null
  const width = ix1 - ix0
  const height = iy1 - iy0
  const data = new Uint8Array(width * height * 3)
  for (let y = 0; y < height; y++) {
    const s = ((iy0 + y) * src.width + ix0) * 3
    data.set(src.data.subarray(s, s + width * 3), y * width * 3)
  }
  return { x0: src.x0 + ix0 / src.scale, y0: src.y0 + iy0 / src.scale, scale: src.scale, width, height, data }
}

/**
 * Clip renders are ~260ms each regardless of size (display-list traversal), a whole
 * cell ~700ms. Renders one cell (+margin) at a time and crops from it; sort callers'
 * work by `cellOf` so each cell renders once.
 */
export function cellRenderer(pdf: MapPdf, scale: number, cell: number, margin: number) {
  let key = ''
  let raster: Raster | null = null
  const cellOf = (x: number, y: number) => `${Math.floor(x / cell)}:${Math.floor(y / cell)}`
  function clip(rect: [number, number, number, number]): Raster {
    const cx = (rect[0] + rect[2]) / 2
    const cy = (rect[1] + rect[3]) / 2
    const k = cellOf(cx, cy)
    if (k !== key) {
      const gx = Math.floor(cx / cell) * cell
      const gy = Math.floor(cy / cell) * cell
      raster = pdf.renderClip([gx - margin, gy - margin, gx + cell + margin, gy + cell + margin], scale)
      key = k
    }
    return cropRaster(raster!, rect) ?? pdf.renderClip(rect, scale)
  }
  return { clip, cellOf }
}
