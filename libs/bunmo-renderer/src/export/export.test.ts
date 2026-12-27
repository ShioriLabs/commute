import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { parse } from 'opentype.js'
import { describe, expect, it } from 'vitest'
import { dukuhAtas } from '../examples/dukuh-atas'
import { buildScene } from '../scene/build-scene'
import { layoutText, type FontName } from '../scene/text'
import { outlines, type Fonts } from './outline'
import { toPdf } from './pdf'
import { toSvg } from './svg'

const files: Record<FontName, string> = { 'narrow': 'Narrow-Web-Regular', 'narrow-bold': 'Narrow-Web-Bold', 'bold': 'Web-Bold', 'italic': 'Web-Italic', 'bold-italic': 'Web-BoldItalic' }
const fonts = Object.fromEntries(Object.entries(files).map(([name, file]) => {
  const { buffer, byteOffset, byteLength } = readFileSync(new URL(`../../scripts/fonts/PT_Sans-${file}.ttf`, import.meta.url))
  return [name, parse(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer)]
})) as Fonts

const example = dukuhAtas()
const scene = buildScene({ ...example, sheet: { shown: true, title: 'A & <b>', subtitle: '' } })
const paths = outlines(scene.shapes, fonts)

describe('vector export', () => {
  it('spaces letters the way the screen does', () => {
    const text = 'Taman Ñandú'
    const { pens, width } = layoutText(text, 'narrow', 100)
    const [outline] = outlines([{ kind: 'text', at: { x: 0, y: 0 }, text, font: 'narrow', size: 100, color: '#000000', halo: 0 }], fonts)
    const xs = outline.steps.flatMap(s => s[0] === 'Z' ? [] : [s[s.length - 2] as number])
    expect(pens.map(p => p.char).join('')).toBe('TamanÑandú')
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1)
    expect(Math.abs(Math.max(...xs) - width)).toBeLessThan(12)
  })

  it('keeps the halo of a second row off the letters above it', () => {
    const row = { kind: 'text', font: 'narrow', size: 40, color: '#000000', halo: 4 } as const
    const drawn = outlines([{ ...row, at: { x: 0, y: 0 }, text: 'Forger' }, { ...row, at: { x: 0, y: 38 }, text: 'CBD' }], fonts)
    expect(drawn.map(o => o.stroke ? 'halo' : 'letters')).toEqual(['halo', 'halo', 'letters', 'letters'])
  })

  it('writes an SVG the size of the page, with its title escaped', () => {
    const svg = toSvg(paths, scene.page!, 'A & <b>')
    expect(svg).toContain('<title>A &#38; &#60;b&#62;</title>')
    expect(svg).not.toMatch(/NaN|undefined|Infinity/)
    expect(svg.match(/<path /g)).toHaveLength(paths.length)
  })

  it('writes a PDF whose parts are where its index says', async () => {
    const bytes = Buffer.from(await toPdf(paths, scene.page!, 'Peta é'))
    const text = bytes.toString('latin1')
    const at = Number(text.match(/startxref\n(\d+)/)![1])
    expect(text.slice(at, at + 4)).toBe('xref')
    const offsets = [...text.slice(at).matchAll(/(\d{10}) 00000 n /g)].map(m => Number(m[1]))
    offsets.forEach((o, i) => expect(text.slice(o, o + 7)).toBe(`${i + 1} 0 obj`))
    expect(text).toContain('<feff0050006500740061002000e9>')
    const start = text.indexOf('stream\n') + 7
    const content = inflateSync(bytes.subarray(start, start + Number(text.match(/\/Length (\d+)/)![1]))).toString()
    expect(content).not.toMatch(/NaN|undefined|Infinity|e-/)
  })

  it('shrinks pages that PDF readers would refuse', async () => {
    const text = Buffer.from(await toPdf([], { minX: 0, minY: 0, maxX: 28800, maxY: 7200 }, '')).toString('latin1')
    expect(text).toContain('/MediaBox [0 0 14400 3600]')
  })
})
