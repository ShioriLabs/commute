/*
 * One command for a new FDTJ map edition: tiles, skeleton, palette, points, labels,
 * lines, tests, then a report of what changed and what still needs a human.
 *
 *   pnpm map:update "2026-12 Peta Integrasi Jakarta FDTJ Web.pdf"
 *     [--from=<step>] [--only=<step>] [--api=<url>] [--version=<v>] [--resnapshot]
 *
 * Never commits, never touches git, never deploys. See docs/map-update.md.
 */

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { buildLabelPoints } from './build-label-points'
import { syncConstants, type ConstantChange } from './lib/map-constants'
import { findDiscs, webpTileSource } from './lib/map-discs'
import { paletteFiles, pairPalette, rewriteHexes } from './lib/map-palette'
import { cellRenderer, openMap, type MapPdf } from './lib/map-pdf'
import { applyMoves, refitPoints, type MapPoint, type Outcome } from './lib/map-points-refit'
import { fetchStationNumbers, fetchStations, PROD_API } from './lib/map-stations'
import { changedRegions, labelDiff, pointSheets } from './lib/map-update-report'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(SCRIPT_DIR, '..')
const REPO_ROOT = path.resolve(WEB_ROOT, '..', '..')
const TILE_DIR = path.join(WEB_ROOT, 'public', 'maps', 'fdtj')
const DATA_DIR = path.join(WEB_ROOT, 'app', 'data')
const DATA_FILES = ['map-skeleton.json', 'map-corridors.json', 'map-roundels.json', 'points.json', 'label-points.json', 'map-lines.json']
const MAP_TESTS = [
  'utils/map-skeleton-order.test.ts',
  'utils/label-points-geometry.test.ts',
  'utils/map-morph-camera.test.ts',
  'app/lib/map-lines-data.test.ts',
  'app/lib/map-corridors.test.ts',
  'app/lib/map-corridor-colour.test.ts',
  'app/lib/map-line-trace.test.ts',
  'app/lib/map-dark.test.ts',
  'app/lib/map-dark-svg.test.ts'
]

const STEPS = ['preflight', 'tiles', 'skeleton', 'palette', 'points', 'labels', 'lines', 'verify'] as const
type Step = (typeof STEPS)[number]

function log(msg: string) {
  console.log(`[map-update] ${msg}`)
}

function fail(msg: string): never {
  console.error(`[map-update] ${msg}`)
  process.exit(1)
}

function parseArgs(argv: string[]) {
  const flags = new Map<string, string>()
  const positional: string[] = []
  for (const a of argv) {
    const m = /^--([a-z]+)(?:=(.*))?$/.exec(a)
    if (m) flags.set(m[1], m[2] ?? 'true')
    else positional.push(a)
  }
  return { flags, positional }
}

function resolvePdf(arg: string): string {
  const tries = path.isAbsolute(arg) ? [arg] : [path.resolve(process.env.INIT_CWD ?? process.cwd(), arg), path.resolve(REPO_ROOT, arg)]
  const hit = tries.find(p => existsSync(p))
  if (!hit) fail(`no such PDF: ${arg}`)
  return hit
}

function run(cmd: string, args: string[], env: Record<string, string> = {}, capture = false): string {
  const res = spawnSync(cmd, args, {
    cwd: WEB_ROOT,
    env: { ...process.env, ...env },
    stdio: capture ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8'
  })
  if (capture) {
    process.stdout.write(res.stdout ?? '')
    process.stderr.write(res.stderr ?? '')
  }
  if (res.status !== 0) fail(`${cmd} ${args.join(' ')} exited ${res.status}`)
  return capture ? `${res.stdout ?? ''}${res.stderr ?? ''}` : ''
}

const readJson = (p: string) => JSON.parse(readFileSync(p, 'utf8'))

interface Report {
  version: string
  pdf: string
  timings: [string, number][]
  manifest?: { build: string, viewBox: number[] }
  palette?: { mapping: [string, string][], conflicts: string[], files: { file: string, count: number }[], pairs: number }
  points?: { outcomes: Outcome[], sheets: Map<string, string>, constants: ConstantChange[], missing: string[] }
  labels?: ReturnType<typeof labelDiff> & { unmatched: string[], spanFallbacks: string[], written: number, total: number }
  lines?: string[]
  tests?: { ok: boolean, summary: string }
  regions?: Awaited<ReturnType<typeof changedRegions>>
}

function snapshot(dir: string) {
  mkdirSync(path.join(dir, 'tiles'), { recursive: true })
  for (const f of readdirSync(TILE_DIR)) {
    if (/@(1|2)x\.webp$/.test(f) || f === 'manifest.json') copyFileSync(path.join(TILE_DIR, f), path.join(dir, 'tiles', f))
  }
  for (const f of DATA_FILES) copyFileSync(path.join(DATA_DIR, f), path.join(dir, f))
}

async function main() {
  const { flags, positional } = parseArgs(process.argv.slice(2))
  if (positional.length !== 1) fail('usage: pnpm map:update "<edition>.pdf" [--from=<step>] [--only=<step>] [--api=<url>]')
  const pdfPath = resolvePdf(positional[0])
  const version = flags.get('version') ?? /^(\d{4}-\d{2}[a-z]?)\b/.exec(path.basename(pdfPath))?.[1]
  if (!version) fail(`cannot read an edition from "${path.basename(pdfPath)}"; pass --version=2026-12`)
  const api = flags.get('api') ?? PROD_API

  const only = flags.get('only') as Step | undefined
  const from = (flags.get('from') as Step | undefined) ?? only ?? 'preflight'
  for (const s of [only, from]) if (s && !STEPS.includes(s)) fail(`unknown step "${s}"; one of ${STEPS.join(', ')}`)
  const todo = only ? [only] : STEPS.slice(STEPS.indexOf(from))

  const outDir = path.join(REPO_ROOT, 'scratch', 'map-update', version)
  const beforeDir = path.join(outDir, 'before')
  const reportPath = path.join(outDir, 'report.json')
  if (flags.has('resnapshot') && existsSync(beforeDir)) rmSync(beforeDir, { recursive: true })
  if (!existsSync(beforeDir)) {
    if (from !== 'preflight' && from !== 'tiles') fail(`no snapshot at ${beforeDir}; start from preflight`)
    snapshot(beforeDir)
    log(`snapshot of the current edition -> ${path.relative(REPO_ROOT, beforeDir)}`)
  } else {
    log(`reusing snapshot ${path.relative(REPO_ROOT, beforeDir)} (--resnapshot to retake)`)
  }

  const report: Report = { version, pdf: path.basename(pdfPath), timings: [] }
  const beforeManifest = readJson(path.join(beforeDir, 'tiles', 'manifest.json'))
  const grid = {
    rows: beforeManifest.grid.rows,
    cols: beforeManifest.grid.cols,
    tileW: beforeManifest.tileSize.w,
    tileH: beforeManifest.tileSize.h
  }
  let pdf: MapPdf | null = null
  const getPdf = () => (pdf ??= openMap(pdfPath))

  for (const step of todo) {
    const t0 = Date.now()
    log(`== ${step}`)
    switch (step) {
      case 'preflight': {
        if (spawnSync('which', ['pdf2svg']).status !== 0) fail('pdf2svg is not on PATH (apt install pdf2svg)')
        if (!existsSync(chromium.executablePath())) fail('Chromium missing: pnpm exec playwright install chromium')
        const mb = getPdf().mediaBox
        const vb = beforeManifest.viewBox
        if (mb.some((v, i) => Math.abs(v - vb[i]) > 0.01)) fail(`MediaBox ${mb.join(' ')} != viewBox ${vb.join(' ')}: every point coordinate is invalid, stop and re-plot`)
        log(`MediaBox matches (${mb.join(' ')}), edition ${version}`)
        break
      }
      case 'tiles':
        run('pnpm', ['exec', 'tsx', 'scripts/build-map-tiles.ts'], { MAP_PDF: pdfPath, MAP_VERSION: version })
        break
      case 'skeleton':
        run('pnpm', ['exec', 'tsx', 'scripts/build-map-skeleton.ts'])
        run('pnpm', ['exec', 'tsx', 'scripts/build-map-roundels.ts'])
        run('pnpm', ['exec', 'tsx', 'scripts/build-map-dark.ts'])
        break
      case 'palette': {
        const shift = pairPalette(readJson(path.join(beforeDir, 'map-corridors.json')).corridors, readJson(path.join(DATA_DIR, 'map-corridors.json')).corridors)
        const files = shift.conflicts.length ? [] : rewriteHexes(paletteFiles(WEB_ROOT), shift.mapping)
        report.palette = { mapping: [...shift.mapping], conflicts: shift.conflicts, files, pairs: shift.pairs }
        log(`${shift.pairs} strokes paired, ${shift.mapping.size} hexes shifted, ${files.length} files rewritten`)
        for (const c of shift.conflicts) log(`CONFLICT ${c} (nothing rewritten)`)
        break
      }
      case 'points': {
        const pointsPath = path.join(DATA_DIR, 'points.json')
        const doc = readJson(pointsPath)
        const beforePoints: MapPoint[] = readJson(path.join(beforeDir, 'points.json')).points
        const points: MapPoint[] = doc.points
        const before = webpTileSource(path.join(beforeDir, 'tiles'), grid)
        const cells = cellRenderer(getPdf(), 4, 1200, 300)
        const numbers = await fetchStationNumbers(api)
        const outcomes = await refitPoints({
          points,
          before: async r => findDiscs(await before(r), 240),
          after: r => findDiscs(cells.clip(r)),
          words: getPdf().words(),
          numbers,
          visitKey: p => cells.cellOf((p.ax + p.bx) / 2, (p.ay + p.by) / 2)
        })
        const changed = applyMoves(points, outcomes)
        doc.version = version
        writeFileSync(pointsPath, JSON.stringify(doc, null, 2) + '\n')
        const preview = readJson(path.join(TILE_DIR, 'manifest.json')).preview
        const { changes, missing } = syncConstants(WEB_ROOT, beforePoints, points, preview)
        const sheets = await pointSheets(path.join(outDir, 'points'), outcomes, new Map(points.map(p => [p.id, p.r])), before, getPdf())
        report.points = { outcomes, sheets, constants: changes, missing }
        const count = (s: string) => outcomes.filter(o => o.status === s).length
        log(`${count('unchanged')} unchanged, ${changed.length} moved, ${count('manual')} manual, ${count('not-checkable')} not checkable`)
        break
      }
      case 'labels': {
        const stations = await fetchStations(api)
        const beforeLabels = readJson(path.join(beforeDir, 'label-points.json')).points
        const res = buildLabelPoints(getPdf(), new Map([...stations].map(([id, s]) => [id, s.name])), version)
        const afterLabels = readJson(path.join(DATA_DIR, 'label-points.json')).points
        report.labels = { ...labelDiff(beforeLabels, afterLabels), unmatched: res.unmatched, spanFallbacks: res.spanFallbacks, written: res.written, total: res.points }
        break
      }
      case 'lines': {
        const out = run('pnpm', ['exec', 'tsx', 'scripts/build-map-lines.ts'], { API_BASE_URL: api }, true)
        report.lines = out.split('\n').filter(l => /traced \d+\/|ink audit|SKIPPED|\s\d{1,2}%\s/.test(l)).map(l => l.replace('[build-map-lines] ', '').trim())
        break
      }
      case 'verify': {
        const res = spawnSync('pnpm', ['exec', 'vitest', 'run', ...MAP_TESTS], { cwd: WEB_ROOT, encoding: 'utf8' })
        const text = `${res.stdout}${res.stderr}`.replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
        process.stdout.write(text)
        const summary = text.split('\n').filter(l => /^\s*(Test Files|Tests)\s/.test(l)).map(l => l.trim()).join('; ')
        report.tests = { ok: res.status === 0, summary }
        report.regions = await changedRegions(path.join(beforeDir, 'tiles'), TILE_DIR, grid)
        break
      }
    }
    report.timings.push([step, Math.round((Date.now() - t0) / 100) / 10])
  }

  const manifest = readJson(path.join(TILE_DIR, 'manifest.json'))
  report.manifest = { build: manifest.build, viewBox: manifest.viewBox }
  const prior = existsSync(reportPath) ? readJson(reportPath) : {}
  const merged = { ...prior, ...report, points: report.points ? { ...report.points, sheets: [...report.points.sheets] } : prior.points, timings: report.timings }
  writeFileSync(reportPath, JSON.stringify(merged, null, 2))
  const md = renderReport(merged, outDir, beforeManifest.build)
  writeFileSync(path.join(outDir, 'report.md'), md)
  log(`report: ${path.join(outDir, 'report.md')}`)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function renderReport(r: any, outDir: string, oldBuild: string): string {
  const L: string[] = []
  const rel = (p: string) => path.relative(outDir, p)
  L.push(`# FDTJ map update ${r.version}`, '')
  L.push(`- Source: \`${r.pdf}\``)
  if (r.manifest) L.push(`- Build: \`${oldBuild}\` -> \`${r.manifest.build}\`, viewBox ${r.manifest.viewBox.join(' ')}`)
  L.push(`- Steps: ${r.timings.map(([s, t]: [string, number]) => `${s} ${t}s`).join(', ')}`, '')

  const attention: string[] = []
  if (r.palette?.conflicts.length) attention.push(`Palette conflicts: ${r.palette.conflicts.join('; ')}`)
  const manual = (r.points?.outcomes ?? []).filter((o: Outcome) => o.status === 'manual')
  for (const o of manual) attention.push(`Point \`${o.id}\` needs a hand fit (${o.note})`)
  for (const m of r.points?.missing ?? []) attention.push(`Constant not found to sync: ${m}`)
  if (r.tests && !r.tests.ok) attention.push(`Map tests FAILED: ${r.tests.summary}`)
  if (r.labels?.retext.length) attention.push(`Labels re-matched to different text: ${r.labels.retext.length}`)
  L.push('## Needs attention', '', ...(attention.length ? attention.map(a => `- ${a}`) : ['Nothing.']), '')

  if (r.palette) {
    L.push('## Palette', '', `${r.palette.pairs} strokes paired by position.`)
    if (r.palette.mapping.length) L.push('', ...r.palette.mapping.map(([a, b]: string[]) => `- \`${a}\` -> \`${b}\``))
    if (r.palette.files.length) L.push('', 'Rewritten: ' + r.palette.files.map((f: { file: string, count: number }) => `\`${path.basename(f.file)}\` (${f.count})`).join(', '))
    L.push('')
  }
  if (r.points) {
    const os: Outcome[] = r.points.outcomes
    const n = (s: string) => os.filter(o => o.status === s).length
    const sheets = new Map<string, string>(r.points.sheets)
    L.push('## Points', '', `${n('unchanged')} unchanged, ${n('moved')} moved, ${n('manual')} manual, ${n('not-checkable')} not checkable.`, '')
    const moved = os.filter(o => o.status === 'moved' || o.status === 'manual')
    if (moved.length) {
      L.push('| point | result | rule | to | note | crop |', '|---|---|---|---|---|---|')
      for (const o of moved) {
        L.push(`| \`${o.id}\` | ${o.status} | ${o.rule ?? ''} | ${o.to?.join(', ') ?? ''} | ${o.note ?? ''} | ${sheets.has(o.id) ? `[png](${rel(sheets.get(o.id)!)})` : ''} |`)
      }
      L.push('')
    }
    L.push(`Not checkable (no white disc in either edition): ${os.filter(o => o.status === 'not-checkable').map(o => o.id).join(', ') || 'none'}`, '')
    if (r.points.constants.length) L.push('Constants synced:', '', ...r.points.constants.map((c: ConstantChange) => `- ${c.what}: \`${c.from}\` -> \`${c.to}\``), '')
  }
  if (r.labels) {
    const lb = r.labels
    L.push('## Labels', '', `${lb.written} targets for ${lb.total} points. No drawn name: ${lb.unmatched.join(', ') || 'none'}. Span fallbacks: ${lb.spanFallbacks.join(', ') || 'none'}.`, '')
    if (lb.added.length) L.push(`New: ${lb.added.join(', ')}`, '')
    if (lb.gone.length) L.push(`Gone: ${lb.gone.join(', ')}`, '')
    if (lb.retext.length) L.push('Text changed:', '', ...lb.retext.map((t: string) => `- ${t}`), '')
    if (lb.moved.length) L.push(`Moved >3u (${lb.moved.length}): ${lb.moved.join(', ')}`, '')
  }
  if (r.lines) L.push('## Lines', '', ...r.lines.map((l: string) => `- ${l}`), '')
  if (r.regions) {
    L.push('## Changed regions (@1x pixel diff)', '')
    L.push(...(r.regions.length ? r.regions.map((g: { tile: string, px: number, rect: number[] }) => `- tile ${g.tile}: ${g.px < 0 ? 'size changed' : `${g.px}px`} in x ${g.rect[0]}-${g.rect[2]}, y ${g.rect[1]}-${g.rect[3]}`) : ['None.']), '')
  }
  if (r.tests) L.push('## Tests', '', `${r.tests.ok ? 'PASS' : 'FAIL'}: ${r.tests.summary}`, '')
  return L.join('\n')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
