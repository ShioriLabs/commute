/**
 * Generate src/wordmark.ts from the logo in index.html. Run `node scripts/generateWordmark.mjs` and
 * commit the output. Uses a real browser for the curves.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.join(here, '..')

/** Playwright belongs to apps/web, so resolve it from there. */
const require = createRequire(path.join(root, '../web/package.json'))
const { chromium } = require('playwright')

/** Lattice size. Smaller closes the counters in C, o and e. */
const COLS = 100
const ROWS = 17
/** How much of a cell must be covered to light it. */
const COVERAGE = 0.5
/** Samples per cell side. */
const SS = 8

function readWordmark() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  const svg = html.match(/<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*?)<\/svg>/)
  if (!svg) throw new Error('no <svg> with a viewBox found in index.html')
  const [, , vbW, vbH] = svg[1].split(/\s+/).map(Number)
  const paths = [...svg[2].matchAll(/<path d="([^"]+)"/g)].map(m => m[1])
  if (paths.length === 0) throw new Error('no <path d> found in the wordmark svg')
  return { vbW, vbH, paths }
}

const { vbW, vbH, paths } = readWordmark()

const browser = await chromium.launch()
const page = await browser.newPage()
const { cells, preview } = await page.evaluate(
  ({ paths, vbW, vbH, cols, rows, ss, coverage }) => {
    const canvas = document.createElement('canvas')
    canvas.width = cols * ss
    canvas.height = rows * ss
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#fff'
    ctx.setTransform(canvas.width / vbW, 0, 0, canvas.height / vbH, 0, 0)
    for (const d of paths) ctx.fill(new Path2D(d))

    const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const cells = []
    const preview = []
    for (let row = 0; row < rows; row++) {
      let line = ''
      for (let col = 0; col < cols; col++) {
        let hits = 0
        for (let y = 0; y < ss; y++) {
          for (let x = 0; x < ss; x++) {
            const i = ((row * ss + y) * canvas.width + (col * ss + x)) * 4
            if (px[i] > 127) hits++
          }
        }
        const lit = hits / (ss * ss) >= coverage
        if (lit) cells.push([col, row])
        line += lit ? '#' : '.'
      }
      preview.push(line)
    }
    return { cells, preview }
  },
  { paths, vbW, vbH, cols: COLS, rows: ROWS, ss: SS, coverage: COVERAGE }
)
await browser.close()

const out = `/**
 * GENERATED, re-run \`node scripts/generateWordmark.mjs\` when the logo changes. The Commute wordmark
 * as lattice cells.
 */

/** Lit cells as [col, row], from the wordmark's top left. */
export const WORDMARK_CELLS: readonly (readonly [number, number])[] = [
${cells.map(([c, r]) => `  [${c}, ${r}]`).join(',\n')}
]

/** Size in cells. */
export const WORDMARK_SIZE = { cols: ${COLS}, rows: ${ROWS} } as const
`

fs.writeFileSync(path.join(root, 'src/wordmark.ts'), out)
console.log(`wrote src/wordmark.ts — ${cells.length} lit cells, ${COLS}x${ROWS}`)
console.log(preview.join('\n'))
