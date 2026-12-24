/*
 * The dark and black copies of the map tiles, for the "Peta Gelap" switch: each tile SVG goes through
 * app/lib/map-dark-svg.ts and out at the same sizes as the light set. Needs map-roundels.json.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import sharp from 'sharp'
import { MAP_LOOKS, mapPaperHex } from '../app/lib/map-dark'
import { darkenSvg } from '../app/lib/map-dark-svg'
import { stampServiceWorker } from './stamp-service-worker'

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TILE_DIR = path.join(WEB_ROOT, 'public', 'maps', 'fdtj')
const SW_PATH = path.join(WEB_ROOT, 'public', 'service-worker.js')
const LOOKS = ['dark', 'black'] as const
const PAGES = 6
const QUALITY = 80

async function rasterize(page: Page, svg: string, paper: string, w: number, h: number): Promise<Buffer> {
  const base64 = await page.evaluate(async ({ svg, paper, w, h, q }) => {
    const canvas = new OffscreenCanvas(w, h)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, w, h)
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    const img = new Image()
    img.src = url
    await img.decode()
    ctx.drawImage(img, 0, 0, w, h)
    URL.revokeObjectURL(url)
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: q / 100 })).arrayBuffer())
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(binary)
  }, { svg, paper, w, h, q: QUALITY })
  return Buffer.from(base64, 'base64')
}

async function main() {
  const manifestPath = path.join(TILE_DIR, 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const { grid, tileSize, raster, preview } = manifest
  const jobs = LOOKS.flatMap(look => Array.from({ length: grid.rows * grid.cols }, (_, i) => ({ look, r: Math.floor(i / grid.cols), c: i % grid.cols })))
  const files = new Map<string, Buffer>()

  const browser = await chromium.launch()
  try {
    await Promise.all(Array.from({ length: PAGES }, async () => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { look, r, c } = job
        const page = await browser.newPage()
        await page.addInitScript('globalThis.__name = fn => fn')
        await page.goto('about:blank')
        const source = readFileSync(path.join(TILE_DIR, `tile-${r}-${c}.svg`), 'utf8')
        const near = darkenSvg(source, MAP_LOOKS[look]!)
        const far = darkenSvg(source, MAP_LOOKS[look]!, true)
        for (const tier of raster.tiers as number[]) {
          files.set(`${look}/tile-${r}-${c}@${tier}x.webp`,
            await rasterize(page, tier < 1 ? far : near, mapPaperHex(look), Math.round(tileSize.w * tier), Math.round(tileSize.h * tier)))
        }
        await page.close()
      }
    }))
  } finally {
    await browser.close()
  }

  for (const look of LOOKS) {
    const tier = Math.min(...raster.tiers)
    const [w, h] = [Math.round(tileSize.w * tier), Math.round(tileSize.h * tier)]
    const whole = await sharp({ create: { width: w * grid.cols, height: h * grid.rows, channels: 3, background: mapPaperHex(look) } })
      .composite(Array.from({ length: grid.rows * grid.cols }, (_, i) => {
        const [r, c] = [Math.floor(i / grid.cols), i % grid.cols]
        return { input: files.get(`${look}/tile-${r}-${c}@${tier}x.webp`)!, left: c * w, top: r * h }
      })).png().toBuffer()
    files.set(`${look}/${preview.url}`, await sharp(whole).resize(preview.w, preview.h, { fit: 'fill' }).webp({ quality: QUALITY }).toBuffer())
  }

  const hash = createHash('sha256')
  for (const look of LOOKS) mkdirSync(path.join(TILE_DIR, look), { recursive: true })
  for (const name of [...files.keys()].sort()) {
    hash.update(name).update(files.get(name)!)
    writeFileSync(path.join(TILE_DIR, name), files.get(name)!)
  }
  const build = hash.digest('hex').slice(0, 8)
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, dark: { build } }, null, 2) + '\n')
  writeFileSync(SW_PATH, stampServiceWorker(readFileSync(SW_PATH, 'utf8'), build, 'DARK_TILE_BUILD'))
  const bytes = [...files.values()].reduce((sum, file) => sum + file.length, 0)
  console.log(`[map-dark] wrote ${files.size} files, ${(bytes / 2 ** 20).toFixed(1)} MiB, build ${build}`)
}

void main()
