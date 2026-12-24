/*
 * Where the map's roundels are, for the dark map to leave them as drawn (app/lib/map-dark.ts):
 * numbered rail stations and the big line letters. Read off the tile SVGs, so rerun it per edition.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TILE_DIR = path.join(WEB_ROOT, 'public', 'maps', 'fdtj')
const OUT_PATH = path.join(WEB_ROOT, 'app', 'data', 'map-roundels.json')
const PAGES = 4
// White face, world units. Halte dots are 23 and stay out: their triangle siblings can't be matched.
const FACE_MIN = 34
const FACE_MAX = 130
const MIN_ROUNDELS = 120

type Roundel = [x: number, y: number, r: number]

function extract(page: Page): Promise<Roundel[]> {
  return page.evaluate(({ min, max }) => {
    const svg = document.querySelector('svg')!
    const toWorld = svg.getScreenCTM()!.inverse()
    const circles: { x: number, y: number, r: number, white: boolean, pale: boolean, hollow: boolean }[] = []
    for (const el of svg.querySelectorAll<SVGPathElement>('path')) {
      if (el.closest('defs, clipPath')) continue
      const box = el.getBBox()
      const m = toWorld.multiply(el.getScreenCTM()!)
      const w = box.width * Math.hypot(m.a, m.b)
      if (Math.abs(w - box.height * Math.hypot(m.c, m.d)) > 1.5 || w < min || w > max * 1.5) continue
      const cx = box.x + box.width / 2
      const cy = box.y + box.height / 2
      const at = (k: number) => el.isPointInFill(new DOMPoint(cx + box.width * k, cy + box.height * k))
      // On the diagonal a circle ends at 0.354 of its width; a square doesn't.
      if (!at(0.33) || at(0.375) || !at(-0.33) || at(-0.375)) continue
      const style = getComputedStyle(el)
      const filled = style.fill !== 'none'
      const [r, g, b, a = 1] = (filled ? style.fill : style.stroke).match(/[\d.]+/g)!.map(Number)
      let opacity = a
      for (let e: Element | null = el; e && e !== svg; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity)
      const p = new DOMPoint(cx, cy).matrixTransform(m)
      circles.push({
        x: p.x,
        y: p.y,
        r: w / 2 + (filled ? 0 : parseFloat(style.strokeWidth) * Math.hypot(m.a, m.b) / 2),
        white: filled && Math.min(r, g, b) > 250,
        // A big letter drawn as a bare ring, the paper being its face.
        hollow: filled && w > 60 && !at(0.2) && !at(-0.2),
        // Planned stations: a washed-out ring, which a bright face would promote.
        pale: opacity < 0.9 || Math.min(r, g, b) > 120
      })
    }
    const faces = circles.filter(c => (c.white || c.hollow) && c.r * 2 <= max)
    return faces.flatMap((face): Roundel[] => {
      // As large as the face, not only larger: some rings are drawn over it.
      const ring = face.hollow
        ? face
        : circles.filter(c => !c.white && c.r > face.r - 1 && c.r < face.r * 1.5 && Math.hypot(c.x - face.x, c.y - face.y) < 5)
          .sort((p, q) => p.r - q.r)[0]
      return ring && !ring.pale ? [[Math.round(ring.x * 10) / 10, Math.round(ring.y * 10) / 10, Math.round(ring.r * 10) / 10]] : []
    })
  }, { min: FACE_MIN, max: FACE_MAX })
}

async function main() {
  const tiles = readdirSync(TILE_DIR).filter(f => /^tile-\d+-\d+\.svg$/.test(f)).sort()
  const browser = await chromium.launch()
  const found = new Map<string, Roundel>()
  try {
    await Promise.all(Array.from({ length: PAGES }, async (_, n) => {
      // A fresh page per tile: a reused one piles up DOM until it crashes.
      for (let i = n; i < tiles.length; i += PAGES) {
        const page = await browser.newPage()
        await page.addInitScript('globalThis.__name = fn => fn')
        await page.goto('file://' + path.join(TILE_DIR, tiles[i]))
        for (const roundel of await extract(page)) found.set(`${Math.round(roundel[0] / 3)}|${Math.round(roundel[1] / 3)}`, roundel)
        await page.close()
      }
    }))
  } finally {
    await browser.close()
  }
  const roundels = [...found.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  if (roundels.length < MIN_ROUNDELS) throw new Error(`only ${roundels.length} roundels (min ${MIN_ROUNDELS})`)
  const { version } = JSON.parse(readFileSync(path.join(TILE_DIR, 'manifest.json'), 'utf8'))
  writeFileSync(OUT_PATH, JSON.stringify({ version, roundels }) + '\n')
  console.log(`[map-roundels] wrote ${roundels.length} to ${path.relative(WEB_ROOT, OUT_PATH)}`)
}

void main()
