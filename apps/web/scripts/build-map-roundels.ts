/*
 * Where the map's roundels are, for the dark map to leave them as drawn (app/lib/map-dark.ts):
 * numbered rail stations, the big line letters, route pills, interchange bars and the navy badges. Read off the tile SVGs, so rerun it per edition.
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

const MIN_PILLS = 60
const MIN_BARS = 24
const MIN_BADGES = 25

type Roundel = [x: number, y: number, r: number]
type Pill = [x: number, y: number, w: number, h: number]

interface Interchanges {
  /** Centreline points, flat, with the stroke width first. */
  bars: number[][]
  /** Halte dots on a bar. */
  dots: Roundel[]
  /** Halte triangles on a bar: centre, reach to a corner, reach to a side, corner angle. */
  triangles: [x: number, y: number, corner: number, side: number, angle: number][]
  /** Letters printed over a bar. */
  labels: Pill[]
  badges: Pill[]
}

/** The near-black interchange bars with what sits on them, and the navy station badges (KAI, bus). */
function extractInterchanges(page: Page): Promise<Interchanges> {
  return page.evaluate(() => {
    const svg = document.querySelector('svg')!
    const toWorld = svg.getScreenCTM()!.inverse()
    const round = (v: number) => Math.round(v * 10) / 10
    const out: Interchanges = { bars: [], dots: [], triangles: [], labels: [], badges: [] }
    const shapes = [...svg.querySelectorAll<SVGGraphicsElement>('path, use')].flatMap((el) => {
      if (el.closest('defs, clipPath, symbol')) return []
      const style = getComputedStyle(el)
      const m = toWorld.multiply(el.getScreenCTM()!)
      const box = el.getBBox()
      const c = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(m)
      const turned = Math.abs(m.b) > Math.abs(m.a)
      const w = turned ? box.height * Math.hypot(m.c, m.d) : box.width * Math.hypot(m.a, m.b)
      const h = turned ? box.width * Math.hypot(m.a, m.b) : box.height * Math.hypot(m.c, m.d)
      return [{ el, style, m, x: c.x, y: c.y, w, h }]
    })
    const black = 'rgb(27, 25, 26)'
    const navy = 'rgb(5, 28, 44)'
    for (const { el, style, m } of shapes) {
      const k = Math.hypot(m.a, m.b)
      const width = parseFloat(style.strokeWidth) * k
      if (!(el instanceof SVGPathElement) || style.stroke !== black || width < 20 || width > 35) continue
      const length = el.getTotalLength()
      if (length * k < width) continue
      const n = Math.max(1, Math.round(length * k / 4))
      const points = Array.from({ length: n + 1 }, (_, i) => el.getPointAtLength(length * i / n).matrixTransform(m))
      const turns = points.filter((p, i) => {
        const [a, b] = [points[i - 1], points[i + 1]]
        return !a || !b || Math.abs((p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x)) > 0.05
      })
      out.bars.push([width, ...turns.flatMap(p => [p.x, p.y])].map(round))
    }
    const toBar = (x: number, y: number) => Math.min(Infinity, ...out.bars.flatMap(([width, ...p]) =>
      Array.from({ length: p.length / 2 - 1 }, (_, i) => {
        const [ax, ay, bx, by] = p.slice(i * 2, i * 2 + 4)
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (((bx - ax) ** 2 + (by - ay) ** 2) || 1)))
        return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) - width / 2
      })))
    for (const { el, style, m, x, y, w, h } of shapes) {
      if (style.stroke !== 'none') continue
      if (style.fill === navy && w > 55 && w < 75 && h > 55 && h < 100 && el.getAttribute('d')!.length < 500) out.badges.push([x, y, w, h].map(round) as Pill)
      if (style.fill !== black && style.fill !== navy) continue
      const marker = el instanceof SVGPathElement && w > 24 && w < 32 && h > 24 && h < 32 && el.getAttribute('d')!.length > 600
      if (marker && toBar(x, y) < 0) {
        if (Math.abs(w - h) < 0.5 && Math.abs(w - 27) < 0.5) {
          out.dots.push([x, y, w / 2].map(round) as Roundel)
          continue
        }
        const length = el.getTotalLength()
        const edge = Array.from({ length: 240 }, (_, i) => el.getPointAtLength(length * i / 240).matrixTransform(m))
        const reach = (deg: number) => {
          const [ux, uy] = [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)]
          return { ux, uy, d: Math.max(...edge.map(p => p.x * ux + p.y * uy)) }
        }
        const sides = (deg: number) => [reach(deg), reach(deg + 120), reach(deg + 240)]
        const sum = (deg: number) => sides(deg).reduce((s, r) => s + r.d, 0)
        // Three directions that cancel out, so the sum doesn't care where the triangle is.
        const angle = Array.from({ length: 120 }, (_, i) => i).sort((a, b) => sum(b) - sum(a))[0]
        const at = sides(angle)
        out.triangles.push([
          round(at.reduce((s, r) => s + r.d * r.ux, 0) * 2 / 3), round(at.reduce((s, r) => s + r.d * r.uy, 0) * 2 / 3),
          round(sum(angle) / 3), round(sum(angle + 60) / 3), angle
        ])
      } else if (!marker && w < 60 && h < 60 && w > 1 && toBar(x, y) < Math.hypot(w, h) / 2 + 5) {
        out.labels.push([x, y, w, h].map(round) as Pill)
      }
    }
    return out
  })
}

/** Route pills, all 85 x 42 or 81 x 40. */
function extractPills(page: Page): Promise<Pill[]> {
  return page.evaluate(() => {
    const svg = document.querySelector('svg')!
    const toWorld = svg.getScreenCTM()!.inverse()
    return [...svg.querySelectorAll<SVGPathElement>('path')].flatMap((el): Pill[] => {
      if (el.closest('defs, clipPath')) return []
      const box = el.getBBox()
      const m = toWorld.multiply(el.getScreenCTM()!)
      const w = box.width * Math.hypot(m.a, m.b)
      const h = box.height * Math.hypot(m.c, m.d)
      const [r, g, b] = (getComputedStyle(el).fill.match(/[\d.]+/g) ?? [255, 255, 255]).map(Number)
      if (w < 78 || w > 88 || h < 38 || h > 44 || Math.max(r, g, b) - Math.min(r, g, b) < 40) return []
      const p = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(m)
      return [[p.x, p.y, w, h].map(v => Math.round(v * 10) / 10) as Pill]
    })
  })
}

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
  const foundPills = new Map<string, Pill>()
  const interchanges = { bars: new Map<string, number[]>(), dots: new Map<string, number[]>(), triangles: new Map<string, number[]>(), labels: new Map<string, number[]>(), badges: new Map<string, number[]>() }
  try {
    await Promise.all(Array.from({ length: PAGES }, async (_, n) => {
      // A fresh page per tile: a reused one piles up DOM until it crashes.
      for (let i = n; i < tiles.length; i += PAGES) {
        const page = await browser.newPage()
        await page.addInitScript('globalThis.__name = fn => fn')
        await page.goto('file://' + path.join(TILE_DIR, tiles[i]))
        for (const roundel of await extract(page)) found.set(`${Math.round(roundel[0] / 3)}|${Math.round(roundel[1] / 3)}`, roundel)
        for (const pill of await extractPills(page)) foundPills.set(`${Math.round(pill[0] / 3)}|${Math.round(pill[1] / 3)}`, pill)
        for (const [kind, list] of Object.entries(await extractInterchanges(page)) as [keyof typeof interchanges, number[][]][]) {
          for (const item of list) interchanges[kind].set(item.slice(0, 4).map(v => Math.round(v / 2)).join('|'), item)
        }
        await page.close()
      }
    }))
  } finally {
    await browser.close()
  }
  const roundels = [...found.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  if (roundels.length < MIN_ROUNDELS) throw new Error(`only ${roundels.length} roundels (min ${MIN_ROUNDELS})`)
  const pills = [...foundPills.values()].sort((a, b) => a[1] - b[1] || a[0] - b[0])
  if (pills.length < MIN_PILLS) throw new Error(`only ${pills.length} route pills (min ${MIN_PILLS})`)
  const sorted = Object.fromEntries(Object.entries(interchanges).map(([kind, map]) =>
    [kind, [...map.entries()].sort(([a], [b]) => a < b ? -1 : 1).map(([, item]) => item)])) as Record<keyof typeof interchanges, number[][]>
  if (sorted.bars.length < MIN_BARS) throw new Error(`only ${sorted.bars.length} interchange bars (min ${MIN_BARS})`)
  if (sorted.badges.length < MIN_BADGES) throw new Error(`only ${sorted.badges.length} badges (min ${MIN_BADGES})`)
  const { version } = JSON.parse(readFileSync(path.join(TILE_DIR, 'manifest.json'), 'utf8'))
  writeFileSync(OUT_PATH, JSON.stringify({ version, roundels, pills, ...sorted }) + '\n')
  console.log(`[map-roundels] wrote ${roundels.length} roundels, ${pills.length} pills, ${Object.entries(sorted).map(([kind, list]) => `${list.length} ${kind}`).join(', ')} to ${path.relative(WEB_ROOT, OUT_PATH)}`)
}

void main()
