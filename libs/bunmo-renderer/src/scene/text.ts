import atlas from '../assets/glyph-atlas.json' with { type: 'json' }
import type { Shape } from './build-scene'

export type FontName = 'narrow' | 'narrow-bold' | 'bold' | 'italic' | 'bold-italic'
/** x, y, w, h, xoffset, yoffset, advance, in atlas pixels. */
type Glyph = [number, number, number, number, number, number, number]
interface Font {
  fontSize: number
  base: number
  glyphs: Record<string, Glyph>
  kerning: Record<string, number>
}

export const ATLAS_SIZE = atlas.size as [number, number]
export const DISTANCE_RANGE = atlas.distanceRange
const FONTS = atlas.fonts as unknown as Record<FontName, Font>

export const CAP_HEIGHT = 0.7

export interface PlacedGlyph { left: number, top: number, width: number, height: number, u: number, v: number, uw: number, vh: number }

/** Glyph boxes for one line of text, relative to its left end on the baseline. `pens` is where each letter starts. */
export function layoutText(text: string, fontName: FontName, size: number): { width: number, glyphs: PlacedGlyph[], pens: { char: string, x: number }[] } {
  const font = FONTS[fontName]
  const k = size / font.fontSize
  // A character the font lacks shows as [], never as a gap.
  const chars = [...text.normalize('NFC')].flatMap(c => Object.hasOwn(font.glyphs, c) ? [c] : /\s/.test(c) ? [' '] : ['[', ']'])
  const glyphs: PlacedGlyph[] = []
  const pens: { char: string, x: number }[] = []
  let pen = 0
  chars.forEach((c, i) => {
    if (i > 0) pen += font.kerning[chars[i - 1] + c] ?? 0
    const g = font.glyphs[c]
    if (!g) {
      pen += font.fontSize * 0.24
      return
    }
    if (g[2] > 0 && g[3] > 0) {
      pens.push({ char: c, x: pen * k })
      glyphs.push({
        left: (pen + g[4]) * k,
        top: (g[5] - font.base) * k,
        width: g[2] * k,
        height: g[3] * k,
        u: g[0],
        v: g[1],
        uw: g[2],
        vh: g[3]
      })
    }
    pen += g[6]
  })
  return { width: pen * k, glyphs, pens }
}

const widths = new Map<string, number>()

export function textWidth(text: string, font: FontName, size: number): number {
  const key = `${font}:${text}`
  let width = widths.get(key)
  if (width === undefined) {
    if (widths.size > 5000) widths.clear()
    width = layoutText(text, font, 1).width
    widths.set(key, width)
  }
  return width * size
}

export type TextShape = Extract<Shape, { kind: 'text' }>

/** Groups text that is drawn in a row. Its halos go before any letter, or each would eat into its neighbours. */
export function haloRuns(shapes: Shape[]): (Exclude<Shape, TextShape> | TextShape[])[] {
  const out: (Exclude<Shape, TextShape> | TextShape[])[] = []
  for (const s of shapes) {
    const last = out[out.length - 1]
    if (s.kind !== 'text') out.push(s)
    else if (Array.isArray(last)) last.push(s)
    else out.push([s])
  }
  return out
}
