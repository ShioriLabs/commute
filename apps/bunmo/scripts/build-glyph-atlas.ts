/*
 * Builds src/assets/glyph-atlas.{png,json} from the PT Sans files in fonts/
 * (OFL, see OFL-PTSans.txt). Run: pnpm build:glyph-atlas
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import generateBMFont from 'msdf-bmfont-xml'
import { PNG } from 'pngjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const FONT_SIZE = 48
// Wide enough that the label halo (4.5 units on 34-unit text) stays inside the field.
const DISTANCE_RANGE = 16
const PAGE_WIDTH = 1024

function range(from: number, to: number): string {
  let s = ''
  for (let c = from; c <= to; c++) s += String.fromCodePoint(c)
  return s
}

const ASCII = range(0x21, 0x7E)
const LATIN = range(0xA1, 0xFF).replace('\u00AD', '') + range(0x100, 0x17F) + '\u2013\u2014\u2018\u2019\u201C\u201D\u2026\u2192\u2190\u25A1'

const FONTS = [
  { name: 'narrow', file: 'PT_Sans-Narrow-Web-Regular.ttf', charset: ASCII + LATIN },
  { name: 'narrow-bold', file: 'PT_Sans-Narrow-Web-Bold.ttf', charset: ASCII + LATIN },
  { name: 'bold', file: 'PT_Sans-Web-Bold.ttf', charset: ASCII },
  { name: 'italic', file: 'PT_Sans-Web-Italic.ttf', charset: ASCII + LATIN },
  { name: 'bold-italic', file: 'PT_Sans-Web-BoldItalic.ttf', charset: ASCII + LATIN }
]

interface BMFont {
  common: { base: number }
  info: { size: number }
  chars: { id: number, x: number, y: number, width: number, height: number, xoffset: number, yoffset: number, xadvance: number }[]
  kernings: { first: number, second: number, amount: number }[]
}

/** Code points in the font's cmap (format 4), so unsupported ones are left out rather than drawn as .notdef. */
function coveredBy(file: string): Set<number> {
  const b = readFileSync(file)
  const tables = b.readUInt16BE(4)
  let cmap = 0
  for (let i = 0; i < tables; i++) {
    const at = 12 + i * 16
    if (b.toString('latin1', at, at + 4) === 'cmap') cmap = b.readUInt32BE(at + 8)
  }
  const covered = new Set<number>()
  for (let i = 0; i < b.readUInt16BE(cmap + 2); i++) {
    const sub = cmap + b.readUInt32BE(cmap + 4 + i * 8 + 4)
    if (b.readUInt16BE(sub) !== 4) continue
    const segX2 = b.readUInt16BE(sub + 6)
    for (let s = 0; s < segX2; s += 2) {
      const end = b.readUInt16BE(sub + 14 + s)
      const start = b.readUInt16BE(sub + 16 + segX2 + s)
      for (let c = start; c <= end && c < 0xFFFF; c++) covered.add(c)
    }
  }
  return covered
}

function generate(file: string, charset: string): Promise<{ png: PNG, data: BMFont }> {
  return new Promise((resolve, reject) => {
    generateBMFont(file, {
      outputType: 'json',
      fieldType: 'msdf',
      fontSize: FONT_SIZE,
      distanceRange: DISTANCE_RANGE,
      charset,
      textureSize: [PAGE_WIDTH, 2048],
      smartSize: true,
      pot: false,
      square: false
    }, (err: Error | null, textures: { texture: Buffer }[], font: { data: string }) => {
      if (err) return reject(err)
      if (textures.length !== 1) return reject(new Error(`${path.basename(file)} needed ${textures.length} pages`))
      resolve({ png: PNG.sync.read(textures[0].texture), data: JSON.parse(font.data) as BMFont })
    })
  })
}

const pages = []
for (const font of FONTS) {
  const file = path.join(ROOT, 'scripts/fonts', font.file)
  const covered = coveredBy(file)
  const charset = [...font.charset].filter(c => covered.has(c.codePointAt(0)!))
  const dropped = [...font.charset].filter(c => !covered.has(c.codePointAt(0)!))
  const page = await generate(file, charset.join(''))
  console.log(`${font.name}: ${page.data.chars.length} glyphs, not in font: ${dropped.join('') || 'none'}`)
  pages.push({ ...page, name: font.name })
}

const width = Math.max(...pages.map(p => p.png.width))
const atlas = new PNG({ width, height: pages.reduce((h, p) => h + p.png.height, 0) })
let y = 0
const fonts: Record<string, unknown> = {}
for (const { name, png, data } of pages) {
  PNG.bitblt(png, atlas, 0, 0, png.width, png.height, 0, y)
  fonts[name] = {
    fontSize: data.info.size,
    base: data.common.base,
    // [x, y, w, h, xoffset, yoffset, advance]
    glyphs: Object.fromEntries(data.chars.map(c => [
      String.fromCodePoint(c.id), [c.x, c.y + y, c.width, c.height, c.xoffset, c.yoffset, c.xadvance]
    ])),
    kerning: Object.fromEntries(data.kernings.filter(k => k.amount !== 0).map(k => [
      String.fromCodePoint(k.first) + String.fromCodePoint(k.second), k.amount
    ]))
  }
  y += png.height
}

const png = PNG.sync.write(atlas)
const json = JSON.stringify({ size: [atlas.width, atlas.height], distanceRange: DISTANCE_RANGE, fonts }) + '\n'
writeFileSync(path.join(ROOT, 'src/assets/glyph-atlas.png'), png)
writeFileSync(path.join(ROOT, 'src/assets/glyph-atlas.json'), json)
console.log(`${atlas.width}x${atlas.height}, png ${(png.length / 1024).toFixed(0)} KB, json ${(json.length / 1024).toFixed(0)} KB`)
