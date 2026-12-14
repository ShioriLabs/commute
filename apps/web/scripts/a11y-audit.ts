/*
 * WCAG audit: opens every page, pane and sheet on phone and desktop, runs axe
 * on each, and writes a report grouped by rule. Needs the dev servers already
 * running (web :5173, API :3000); it never starts them.
 *
 *   pnpm test:a11y                          all scenarios, both viewports
 *   pnpm test:a11y --only station --viewport phone
 *   pnpm test:a11y --out /tmp/a11y --fail-on critical --headed
 *
 * Writes <out>/report.md (read this) and <out>/report.json (raw axe results).
 * Exits 1 when any violation at or above --fail-on (default serious) remains.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright'

// axe-core's own types aren't a direct dependency under pnpm; take them from the builder.
type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>
type Result = AxeResults['violations'][number]
type ImpactValue = NonNullable<Result['impact']>

const BASE = process.env.A11Y_BASE_URL ?? 'http://localhost:5173'
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']
const IMPACTS: ImpactValue[] = ['critical', 'serious', 'moderate', 'minor']
const FARE_CRITERIA = { paymentMethod: 'STORED_VALUE', fareTime: departureToday(9), modes: 'all', walking: 'AVERAGE' }
const SAVED = ['KCI-MRI', 'MRTJ-DKA', { type: 'ROUTE', from: 'KCI-MRI', to: 'KCI-BOO' }]

type Viewport = 'phone' | 'desktop'
interface Scenario {
  name: string
  viewports: Viewport[]
  path: string
  // Brings the page into the state to audit; throws when it can't.
  open?: (page: Page, context: BrowserContext) => Promise<void>
  // Also audits this subtree alone, so a sheet's findings aren't buried in the page's.
  scope?: string | Partial<Record<Viewport, string>>
}
interface Run {
  scenario: string
  viewport: Viewport
  scope: string
  setupError?: string
  results?: Pick<AxeResults, 'violations' | 'incomplete'>
}

function departureToday(hour: number): string {
  const at = new Date()
  at.setUTCHours(hour - 7, 0, 0, 0)
  if (at.getTime() < Date.now()) at.setUTCDate(at.getUTCDate() + 1)
  return at.toISOString()
}

async function tapMap(page: Page, viewport: Viewport) {
  await page.waitForTimeout(2500)
  // The map opens centred on the Manggarai pill.
  const size = page.viewportSize()!
  if (viewport === 'phone') await page.touchscreen.tap(195, 422)
  else await page.mouse.click(size.width / 2, size.height / 2)
  await page.waitForTimeout(1800)
  const text = await page.locator('body').innerText()
  if (!text.includes('Manggarai')) throw new Error('map tap opened no Manggarai sheet; did the camera change?')
}

async function dragSheetFull(page: Page, context: BrowserContext) {
  const cdp = await context.newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 195, y }] })
  let y = 670
  await touch('touchStart', y)
  while (y > 40) {
    y -= 10
    await touch('touchMove', y)
    await page.waitForTimeout(8)
  }
  await touch('touchEnd')
  await page.waitForTimeout(1500)
}

async function clickButton(page: Page, name: string | RegExp) {
  await page.getByRole('button', { name }).or(page.getByRole('link', { name })).first().click({ timeout: 8000 })
  await page.waitForTimeout(1200)
}

async function pickRoute(page: Page) {
  await page.click('[aria-label="Cari rute"]', { timeout: 8000 })
  for (const name of ['Lebak Bulus', 'Blok A']) {
    await page.keyboard.type(name)
    await page.waitForTimeout(900)
    await page.locator('section li button', { hasText: name }).first().click()
    await page.waitForTimeout(800)
  }
  await page.waitForSelector('button[aria-label^="Ubah rute:"]', { state: 'attached', timeout: 15000 })
  await page.waitForTimeout(1500)
}

const settingsPages = [
  'saved-stations', 'manage-data', 'installation', 'legal', 'legal/privacy-policy', 'legal/terms-conditions',
  'legal/oss-attributions', 'legal/creative-assets-attributions', 'legal/data-attributions', 'about', 'support',
  'android-closed-test'
]
// Home's right column while a pane page shows in it (the feed beside it is hidden).
const DESKTOP_PANE = 'main > div > div.flex-1:not(.hidden)'
const BOTH: Viewport[] = ['phone', 'desktop']

const SCENARIOS: Scenario[] = [
  { name: 'home', viewports: BOTH, path: '/' },
  { name: 'home-empty', viewports: BOTH, path: '/' },
  { name: 'search', viewports: BOTH, path: '/search' },
  { name: 'search-route', viewports: ['phone'], path: '/search', open: pickRoute },
  { name: 'settings', viewports: BOTH, path: '/settings' },
  ...settingsPages.map(sub => ({ name: `settings/${sub}`, viewports: BOTH, path: `/settings/${sub}` })),
  { name: 'fare', viewports: BOTH, path: '/fare?from=KCI-MRI&to=KCI-BOO' },
  { name: 'station', viewports: BOTH, path: '/stations/KCI/MRI' },
  { name: 'timetable', viewports: BOTH, path: '/stations/KCI/MRI/timetable' },
  { name: 'hub', viewports: BOTH, path: '/hubs/manggarai' },
  { name: 'line', viewports: BOTH, path: '/lines/KCI/B' },
  { name: 'not-found', viewports: BOTH, path: '/this-page-does-not-exist' },
  { name: 'map', viewports: BOTH, path: '/map' },
  { name: 'map-station-sheet', viewports: BOTH, path: '/map', open: page => tapMap(page, viewportOf(page)), scope: '[role=dialog]' },
  {
    name: 'map-station-sheet-full',
    viewports: ['phone'],
    path: '/map',
    open: async (page, context) => {
      await tapMap(page, 'phone')
      await dragSheetFull(page, context)
    },
    scope: '[role=dialog]'
  },
  {
    name: 'map-fare-chip',
    viewports: BOTH,
    path: '/map?from=KCI-MRI&to=KCI-BOO',
    open: async (page) => {
      await page.waitForTimeout(3500)
      const close = page.locator('[aria-label="Tutup cek tarif"]')
      if (await close.count()) {
        await close.first().click()
        await page.waitForTimeout(1500)
      }
      if (!await page.locator('[aria-label="Hapus rute dari peta"]').count()) throw new Error('no fare chip on the map')
    }
  },
  {
    name: 'map-fare-sheet',
    viewports: BOTH,
    path: '/map?from=KCI-MRI&to=KCI-BOO',
    open: async (page) => {
      await page.waitForTimeout(3500)
      const chip = page.locator('.touch-none', { has: page.locator('[aria-label="Hapus rute dari peta"]') }).first()
      const box = await chip.boundingBox()
      if (!box) throw new Error('no fare chip to open')
      // Right of centre: the chip's left holds the remove button.
      await page.mouse.click(box.x + box.width * 0.7, box.y + box.height / 2)
      await page.waitForTimeout(1800)
    },
    scope: '[role=dialog]'
  },
  {
    name: 'home-temukan-pane',
    viewports: BOTH,
    path: '/',
    open: page => clickButton(page, 'Cari stasiun, rute, dan tarif'),
    scope: { phone: '[role=dialog]', desktop: DESKTOP_PANE }
  },
  {
    name: 'home-settings-pane',
    viewports: ['desktop'],
    path: '/',
    open: page => clickButton(page, 'Pengaturan aplikasi'),
    scope: DESKTOP_PANE
  },
  {
    name: 'home-settings-legal-pane',
    viewports: ['desktop'],
    path: '/',
    open: async (page) => {
      await clickButton(page, 'Pengaturan aplikasi')
      await clickButton(page, /Legal & Atribusi/)
    },
    scope: DESKTOP_PANE
  }
]

const viewports = new WeakMap<Page, Viewport>()
const viewportOf = (page: Page) => viewports.get(page) ?? 'phone'

async function newContext(browser: Browser, viewport: Viewport, empty: boolean): Promise<BrowserContext> {
  const context = viewport === 'phone'
    ? await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    : await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(([criteria, saved]) => {
    localStorage.setItem('fare-criteria', criteria!)
    if (saved) localStorage.setItem('saved-stations', saved)
  }, [JSON.stringify(FARE_CRITERIA), empty ? '' : JSON.stringify(SAVED)])
  return context
}

async function audit(page: Page, scope?: string) {
  let builder = new AxeBuilder({ page }).withTags(TAGS)
  if (scope) builder = builder.include(scope)
  const { violations, incomplete } = await builder.analyze()
  return { violations, incomplete }
}

async function runScenario(browser: Browser, scenario: Scenario, viewport: Viewport): Promise<Run[]> {
  const context = await newContext(browser, viewport, scenario.name === 'home-empty')
  const page = await context.newPage()
  viewports.set(page, viewport)
  const base = { scenario: scenario.name, viewport }
  try {
    await page.goto(`${BASE}${scenario.path}`, { waitUntil: 'networkidle', timeout: 30000 })
    await page.waitForTimeout(1200)
    if (scenario.open) await scenario.open(page, context)
    const runs: Run[] = [{ ...base, scope: 'page', results: await audit(page) }]
    const scope = typeof scenario.scope === 'object' ? scenario.scope[viewport] : scenario.scope
    if (scope) {
      if (await page.locator(scope).count()) runs.push({ ...base, scope, results: await audit(page, scope) })
      else runs.push({ ...base, scope, setupError: `${scope} not found` })
    }
    return runs
  } catch (error) {
    return [{ ...base, scope: 'page', setupError: (error as Error).message.split('\n')[0] }]
  } finally {
    await context.close()
  }
}

/* ---------- report ---------- */

interface RuleSummary {
  id: string
  impact: ImpactValue
  help: string
  helpUrl: string
  tags: string[]
  where: Map<string, Set<string>>
  nodes: number
  examples: Map<string, string>
}

function summarise(runs: Run[], kind: 'violations' | 'incomplete') {
  const rules = new Map<string, RuleSummary>()
  for (const run of runs) {
    // A scoped pass repeats a subset of its page pass; count nodes from page passes only.
    for (const result of run.results?.[kind] ?? [] as Result[]) {
      const rule = rules.get(result.id) ?? {
        id: result.id, impact: result.impact ?? 'minor', help: result.help, helpUrl: result.helpUrl,
        tags: result.tags.filter((tag: string) => tag.startsWith('wcag') || tag === 'best-practice'),
        where: new Map(), nodes: 0, examples: new Map()
      }
      const seen = rule.where.get(run.scenario) ?? new Set<string>()
      seen.add(run.viewport + (run.scope === 'page' ? '' : ' sheet'))
      rule.where.set(run.scenario, seen)
      if (run.scope === 'page') rule.nodes += result.nodes.length
      for (const node of result.nodes) {
        const selector = node.target.join(' ')
        if (rule.examples.size < 3 && !rule.examples.has(selector)) rule.examples.set(selector, node.html.slice(0, 200))
      }
      rules.set(result.id, rule)
    }
  }
  return [...rules.values()].sort((a, b) => IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact) || b.nodes - a.nodes)
}

const MANUAL = [
  'Keyboard: every sheet, pane and the map reachable and operable without a pointer; drag-only sheets have a key path',
  'Focus: visible focus ring everywhere; order follows reading order; focus moves into opened sheets/panes and back on close; Esc closes',
  'Reflow: 320 CSS px wide / 400% zoom without two-way scrolling (1.4.10)',
  'Text spacing override (1.4.12) does not clip text',
  'prefers-reduced-motion respected beyond the pane/sheet keyframes (morphs, map camera, staggers)',
  'Colour-only signals: line colours, density bars, "Udahan" carry a non-colour cue (1.4.1)',
  'Contrast on tinted surfaces (line-tint headers, station backdrops, aura wash): axe skips many of these; measure rendered pixels, also check APCA for thin grey text',
  'Live departures: changes announced politely (aria-live) without spamming',
  'Screen reader pass (TalkBack / VoiceOver): roundel decks, O/D pair, timetable grid read sensibly'
]

function report(runs: Run[]): string {
  const violations = summarise(runs, 'violations')
  const incomplete = summarise(runs, 'incomplete')
  const lines: string[] = [`# WCAG audit`, '', `${new Date().toISOString()} · ${BASE} · tags: ${TAGS.join(', ')}`, '']

  const failed = runs.filter(run => run.setupError)
  if (failed.length) {
    lines.push('## Setup failed', '')
    for (const run of failed) lines.push(`- **${run.scenario}** (${run.viewport}, ${run.scope}): ${run.setupError}`)
    lines.push('')
  }

  lines.push('## Violations by rule', '')
  if (!violations.length) lines.push('None.', '')
  for (const rule of violations) {
    lines.push(`### ${rule.impact.toUpperCase()} · ${rule.id} · ${rule.nodes} nodes`, '')
    lines.push(`${rule.help} ([docs](${rule.helpUrl}))  `, `Tags: ${rule.tags.join(', ')}  `, `In: ${[...rule.where].map(([name, seen]) => `${name} (${[...seen].join(', ')})`).join('; ')}`, '')
    for (const [selector, html] of rule.examples) lines.push(`- \`${selector}\``, `  \`\`\`html`, `  ${html.replace(/\n/g, ' ')}`, '  ```')
    lines.push('')
  }

  lines.push('## Per scenario', '', '| scenario | viewport | scope | critical | serious | moderate | minor | needs review |', '|---|---|---|---|---|---|---|---|')
  for (const run of runs) {
    if (run.setupError) {
      lines.push(`| ${run.scenario} | ${run.viewport} | ${run.scope} | SETUP FAILED | | | | |`)
      continue
    }
    const count = (impact: ImpactValue) => run.results!.violations.filter((v: Result) => v.impact === impact).length
    lines.push(`| ${run.scenario} | ${run.viewport} | ${run.scope} | ${IMPACTS.map(count).join(' | ')} | ${run.results!.incomplete.length} |`)
  }
  lines.push('')

  lines.push('## Needs manual review (axe incomplete)', '')
  for (const rule of incomplete) lines.push(`- **${rule.id}** (${rule.impact}): ${rule.help}, in ${rule.where.size} scenario(s), e.g. \`${[...rule.examples.keys()][0] ?? ''}\``)
  lines.push('', '## Manual checklist (axe cannot check these)', '', ...MANUAL.map(item => `- [ ] ${item}`), '')
  return lines.join('\n')
}

/* ---------- main ---------- */

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function main() {
  const only = arg('only')
  const viewportArg = arg('viewport') as Viewport | undefined
  const out = resolve(arg('out') ?? '.a11y')
  const failOn = (arg('fail-on') ?? 'serious') as ImpactValue
  if (!IMPACTS.includes(failOn)) throw new Error(`--fail-on must be one of ${IMPACTS.join(', ')}`)

  const scenarios = SCENARIOS.filter(scenario => !only || scenario.name.includes(only))
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') })
  const runs: Run[] = []
  try {
    for (const scenario of scenarios) {
      for (const viewport of scenario.viewports.filter(v => !viewportArg || v === viewportArg)) {
        const result = await runScenario(browser, scenario, viewport)
        for (const run of result) {
          const status = run.setupError ? `SETUP FAILED: ${run.setupError}` : `${run.results!.violations.length} rules violated`
          console.log(`${run.scenario.padEnd(34)} ${run.viewport.padEnd(8)} ${run.scope === 'page' ? '' : 'sheet  '}${status}`)
        }
        runs.push(...result)
      }
    }
  } finally {
    await browser.close()
  }

  mkdirSync(out, { recursive: true })
  writeFileSync(`${out}/report.json`, JSON.stringify(runs, null, 2))
  writeFileSync(`${out}/report.md`, report(runs))

  const rules = summarise(runs, 'violations')
  console.log('')
  for (const impact of IMPACTS) {
    const hit = rules.filter(rule => rule.impact === impact)
    if (hit.length) console.log(`${impact.padEnd(9)} ${hit.map(rule => `${rule.id}(${rule.nodes})`).join(', ')}`)
  }
  const setupFailures = runs.filter(run => run.setupError).length
  if (setupFailures) console.log(`${setupFailures} run(s) failed to open`)
  console.log(`report: ${out}/report.md`)

  const blocking = rules.filter(rule => IMPACTS.indexOf(rule.impact) <= IMPACTS.indexOf(failOn))
  if (blocking.length || setupFailures) process.exit(1)
}

void main()
