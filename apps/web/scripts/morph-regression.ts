/*
 * Morph regression: drives the app's scroll- and drag-linked morphs at fixed
 * progress samples and records where every piece is. Needs the dev servers
 * already running (web :5173, API :3000); it never starts them.
 *
 *   pnpm test:morphs --record /tmp/morphs.json
 *   pnpm test:morphs --compare /tmp/morphs.json
 *
 * Elements are found by structure and text, not by morph attributes, so a
 * refactor that renames those can still be compared against an older baseline.
 * Baselines depend on live data: record and compare close together.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium, type BrowserContext, type Page } from 'playwright'

const BASE = process.env.MORPH_BASE_URL ?? 'http://localhost:5173'
const RECT_TOLERANCE = 0.5
const OPACITY_TOLERANCE = 0.01
// A daytime departure, so the fare answers exist whatever the hour.
const FARE_CRITERIA = { paymentMethod: 'STORED_VALUE', fareTime: departureToday(9), modes: 'all', walking: 'AVERAGE' }
// Opens Manggarai at the map's default camera.
const STATION_TAP = { x: 195, y: 422, name: 'Manggarai' }

interface Piece { rect: [number, number, number, number], opacity: number }
type Sample = Record<string, Piece | null>
type Scenario = Record<string, Sample>
type Snapshot = Record<string, Scenario>

function departureToday(hour: number): string {
  const at = new Date()
  // WIB is UTC+7; a time later today, or tomorrow once it has passed.
  at.setUTCHours(hour - 7, 0, 0, 0)
  if (at.getTime() < Date.now()) at.setUTCDate(at.getUTCDate() + 1)
  return at.toISOString()
}

// Runs in the page, as source text (tsx's name helpers don't exist there): each named
// element's rect and its effective opacity, ancestors included.
const COLLECT = `finders => {
  const out = {}
  for (const [key, element] of Object.entries(finders())) {
    if (!element) {
      out[key] = null
      continue
    }
    const box = element.getBoundingClientRect()
    let opacity = 1
    for (let node = element; node; node = node.parentElement) opacity *= parseFloat(getComputedStyle(node).opacity)
    out[key] = {
      rect: [box.left, box.top, box.width, box.height].map(v => Math.round(v * 10) / 10),
      opacity: Math.round(opacity * 1000) / 1000
    }
  }
  return out
}`

const sample = (page: Page, finders: string) => page.evaluate(`(${COLLECT})(${finders})`) as Promise<Sample>

async function newContext(browser: Awaited<ReturnType<typeof chromium.launch>>): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
  await context.addInitScript(criteria => localStorage.setItem('fare-criteria', criteria), JSON.stringify(FARE_CRITERIA))
  return context
}

async function touchDriver(context: BrowserContext, page: Page, x: number) {
  const cdp = await context.newCDPSession(page)
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
}

/* ---------- A: Temukan's Dari/Ke card folding into the O/D summary ---------- */

const FOLD_FINDERS = `() => {
  const folded = document.querySelector('button[aria-label^="Ubah rute:"]')
  const root = folded?.parentElement
  if (!root) return {}
  const expanded = [...root.children].find(child => child !== folded && !child.matches('[aria-hidden]'))
  const names = expanded ? [...expanded.querySelectorAll('b')] : []
  const leaf = text => [...folded.querySelectorAll('span')].find(span => span.children.length === 0 && span.textContent === text)
  const label = text => expanded && [...expanded.querySelectorAll('span')].find(span => span.textContent === text)
  const host = root.closest('.sticky')
  const svgs = folded.querySelectorAll('svg')
  return {
    fromName: names[0], toName: names[1],
    fromTwin: names[0] && leaf(names[0].textContent), toTwin: names[1] && leaf(names[1].textContent),
    labelDari: label('Dari'), markFrom: label('Dari')?.nextElementSibling, markTo: label('Ke')?.nextElementSibling,
    controls: document.querySelector('[aria-label="Tukar stasiun asal dan tujuan"]')?.parentElement,
    criteria: expanded?.firstElementChild?.lastElementChild,
    arrow: svgs[0]?.parentElement, caret: svgs[svgs.length - 1],
    settings: [...folded.querySelectorAll('span')].find(span => span.textContent?.startsWith('KUE')),
    frame: [...root.children].find(child => child.matches('[aria-hidden]')),
    hostBackground: host && [...host.children].find(child => child.matches('[aria-hidden]'))
  }
}`

async function fold(browser: Awaited<ReturnType<typeof chromium.launch>>): Promise<Scenario> {
  const context = await newContext(browser)
  const page = await context.newPage()
  await page.goto(`${BASE}/search`, { waitUntil: 'networkidle' })
  await page.click('[aria-label="Cari rute"]')
  for (const name of ['Lebak Bulus', 'Blok A']) {
    await page.keyboard.type(name)
    await page.waitForTimeout(900)
    await page.locator('section li button', { hasText: name }).first().click()
    await page.waitForTimeout(800)
  }
  await page.waitForSelector('button[aria-label^="Ubah rute:"]', { state: 'attached', timeout: 15000 })
  // The fold snaps to an end once scrolling stops; this samples it mid-flight.
  await page.evaluate(() => document.documentElement.setAttribute('data-no-collapse-snap', ''))
  await page.waitForTimeout(2000)
  const delta = await page.evaluate(() => {
    const host = document.querySelector('button[aria-label^="Ubah rute:"]')?.closest<HTMLElement>('.sticky')
    return host ? parseFloat(getComputedStyle(host).getPropertyValue('--od-delta')) : 0
  })
  if (!(delta > 0)) throw new Error(`fold: no collapse distance (${delta}); is there an answer to scroll?`)
  const scenario: Scenario = {}
  for (const at of [0, 0.25, 0.5, 0.75, 0.999, 1, 1.5]) {
    await page.evaluate((top) => {
      document.querySelector('section')!.scrollTop = top
    }, delta * at)
    await page.waitForTimeout(150)
    scenario[`p=${at}`] = await sample(page, FOLD_FINDERS)
  }
  await context.close()
  return scenario
}

/* ---------- B + C: a map station sheet rising into its page ---------- */

const STATION_FINDERS = `() => {
  const out = {}
  const header = document.querySelector('[data-floating-header]')
  const title = document.querySelector('[data-sheet-page-title]')
  for (const piece of header?.querySelectorAll('[data-morph]') ?? []) out['header:' + piece.dataset.morph] = piece
  for (const piece of title?.querySelectorAll('[data-morph]') ?? []) out['page:' + piece.dataset.morph] = piece
  const row = document.querySelector('[data-docked-page-row]')
  out.mapPill = document.querySelector('.map-chrome-enter button[aria-label^="OTW"]')
  out.dockPin = document.querySelector('[data-dock-pin]')
  out.rowOtw = row?.querySelector('[data-dock-morph="otw"]')
  out.rowPin = row?.querySelector('[data-dock-morph="pin"]')
  return out
}`

async function station(browser: Awaited<ReturnType<typeof chromium.launch>>): Promise<Scenario> {
  const context = await newContext(browser)
  const page = await context.newPage()
  await page.goto(`${BASE}/map`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)
  await page.touchscreen.tap(STATION_TAP.x, STATION_TAP.y)
  await page.waitForTimeout(1800)
  const opened = await page.evaluate(() => document.querySelector('[data-sheet-page-title]')?.textContent ?? '')
  if (!opened.includes(STATION_TAP.name)) throw new Error(`station: expected ${STATION_TAP.name}, opened "${opened.slice(0, 40)}"; did the map's camera change?`)
  const touch = await touchDriver(context, page, 195)
  const scenario: Scenario = {}
  let y = 670
  await touch('touchStart', y)
  for (const offset of [0, 150, 300, 450, 560, 610]) {
    while (y > 670 - offset) {
      y -= 5
      await touch('touchMove', y)
      await page.waitForTimeout(8)
    }
    await page.waitForTimeout(250)
    scenario[`drag=${offset}`] = await sample(page, STATION_FINDERS)
  }
  for (let i = 0; i < 10; i++) {
    y -= 20
    await touch('touchMove', y)
    await page.waitForTimeout(16)
  }
  await touch('touchEnd')
  await page.waitForTimeout(1500)
  // The drag past full scrolls the page; the morph lands against its unscrolled top.
  await page.evaluate(() => {
    for (const scroller of document.querySelectorAll('[role=dialog] .overflow-y-auto')) scroller.scrollTop = 0
  })
  await page.waitForTimeout(400)
  scenario.full = await sample(page, STATION_FINDERS)
  await context.close()
  return scenario
}

/* ---------- D: the map fare chip as the OTW sheet's collapsed state ---------- */

const CHIP_FINDERS = `() => ({
  chip: document.querySelector('[aria-label="Hapus rute dari peta"]')?.closest('.touch-none'),
  ghostCard: document.querySelector('[data-open-ghost-card]'),
  ghostPair: document.querySelector('[data-open-ghost-pair]'),
  twinCard: document.querySelector('[data-open-twin="card"]'),
  twinPair: document.querySelector('[data-open-twin="pair"]')
})`

async function chip(browser: Awaited<ReturnType<typeof chromium.launch>>): Promise<Scenario> {
  const context = await newContext(browser)
  const page = await context.newPage()
  await page.goto(`${BASE}/map?from=KCI-MRI&to=KCI-BOO`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(3500)
  const close = page.locator('[aria-label="Tutup cek tarif"]')
  if (await close.count()) {
    await close.first().click()
    await page.waitForTimeout(1500)
  }
  const box = await page.locator('[aria-label="Hapus rute dari peta"]').boundingBox()
  if (!box) throw new Error('chip: no fare chip on the map')
  // Right half: the dev-only map debug panel covers the chip's left half.
  const touch = await touchDriver(context, page, 280)
  const scenario: Scenario = {}
  const y0 = box.y + 60
  let y = y0
  await touch('touchStart', y)
  for (const offset of [30, 100, 180, 250]) {
    while (y > y0 - offset) {
      y -= 10
      await touch('touchMove', y)
      await page.waitForTimeout(16)
    }
    await page.waitForTimeout(200)
    scenario[`up=${offset}`] = await sample(page, CHIP_FINDERS)
  }
  await touch('touchEnd')
  await page.waitForTimeout(1500)
  scenario.peek = await sample(page, CHIP_FINDERS)
  const top = await page.evaluate(() => document.querySelector('[role=dialog]')!.getBoundingClientRect().top)
  y = top + 120
  await touch('touchStart', y)
  for (let i = 0; i < 12; i++) {
    y += 30
    await touch('touchMove', y)
    await page.waitForTimeout(16)
  }
  await page.waitForTimeout(150)
  scenario.down = await sample(page, CHIP_FINDERS)
  await touch('touchEnd')
  await page.waitForTimeout(1500)
  scenario.back = await sample(page, CHIP_FINDERS)
  await context.close()
  return scenario
}

/* ---------- invariants and comparison ---------- */

const near = (a: Piece | null | undefined, b: Piece | null | undefined, keys: number[] = [0, 1, 2, 3]) =>
  !!a && !!b && keys.every(i => Math.abs(a.rect[i]! - b.rect[i]!) <= RECT_TOLERANCE)

function invariants(snapshot: Snapshot): string[] {
  const failures: string[] = []
  const fold = snapshot.fold
  if (fold) {
    for (const key of ['p=0.999', 'p=1']) {
      for (const end of ['from', 'to']) {
        if (!near(fold[key]?.[`${end}Name`], fold[key]?.[`${end}Twin`])) failures.push(`fold ${key}: ${end} name does not land on its twin`)
      }
    }
    const xs = ['p=0', 'p=0.25', 'p=0.5', 'p=0.75', 'p=1'].map(key => fold[key]?.fromName?.rect[0] ?? NaN)
    if (xs.some((x, i) => i > 0 && !(x <= xs[i - 1]!))) failures.push(`fold: origin name does not move left steadily (${xs.join(', ')})`)
  }
  const full = snapshot.station?.full
  if (full) {
    for (const key of Object.keys(full).filter(key => key.startsWith('header:'))) {
      const twin = full[`page:${key.slice(7)}`]
      if (twin && !near(full[key], twin, [0, 1])) failures.push(`station full: ${key} not on its page twin`)
    }
    if (full.rowPin && !near(full.dockPin, full.rowPin)) failures.push('station full: dock pin not on the row pin')
    if (full.rowOtw && full.mapPill && !near(full.mapPill, full.rowOtw)) failures.push('station full: map OTW pill not on the row OTW')
  }
  const chip = snapshot.chip
  if (chip) {
    const ys = ['up=30', 'up=100', 'up=180', 'up=250'].map(key => chip[key]?.ghostPair?.rect[1] ?? NaN)
    if (ys.some((value, i) => i > 0 && !(value <= ys[i - 1]! + RECT_TOLERANCE))) failures.push(`chip: names do not rise steadily (${ys.join(', ')})`)
  }
  return failures
}

function compare(baseline: Snapshot, current: Snapshot): string[] {
  const failures: string[] = []
  for (const [scenarioName, scenario] of Object.entries(baseline)) {
    for (const [sampleName, pieces] of Object.entries(scenario)) {
      for (const [key, before] of Object.entries(pieces)) {
        const after = current[scenarioName]?.[sampleName]?.[key]
        const where = `${scenarioName} ${sampleName} ${key}`
        if (!before || !after) {
          if (!before !== !after) failures.push(`${where}: ${before ? 'missing now' : 'new'}`)
          continue
        }
        if (!near(before, after)) failures.push(`${where}: rect ${before.rect.join(',')} → ${after.rect.join(',')}`)
        if (Math.abs(before.opacity - after.opacity) > OPACITY_TOLERANCE) failures.push(`${where}: opacity ${before.opacity} → ${after.opacity}`)
      }
    }
  }
  return failures
}

async function main() {
  const [mode, file] = process.argv.slice(2)
  if ((mode !== '--record' && mode !== '--compare') || !file) {
    console.error('usage: morph-regression --record <file> | --compare <file>')
    process.exit(2)
  }
  const browser = await chromium.launch()
  const snapshot: Snapshot = {}
  try {
    snapshot.fold = await fold(browser)
    snapshot.station = await station(browser)
    snapshot.chip = await chip(browser)
  } finally {
    await browser.close()
  }

  const failures = invariants(snapshot)
  if (mode === '--record') {
    writeFileSync(file, JSON.stringify(snapshot, null, 2))
    console.log(`recorded ${Object.values(snapshot).reduce((n, s) => n + Object.keys(s).length, 0)} samples to ${file}`)
  } else {
    failures.push(...compare(JSON.parse(readFileSync(file, 'utf8')) as Snapshot, snapshot))
  }
  for (const failure of failures) console.error(`✗ ${failure}`)
  if (failures.length) process.exit(1)
  console.log('✓ morphs hold')
}

void main()
