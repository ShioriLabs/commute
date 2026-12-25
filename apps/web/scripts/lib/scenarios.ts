/*
 * The pages, panes and sheets the browser checks open (a11y-audit.ts,
 * theme-regression.ts), and how to bring each one up. Needs the dev servers running.
 */
import type { Browser, BrowserContext, Page } from 'playwright'

export type Viewport = 'phone' | 'desktop'
export interface Scenario {
  name: string
  viewports: Viewport[]
  path: string
  // Brings the page into the state to audit; throws when it can't.
  open?: (page: Page, context: BrowserContext) => Promise<void>
  // Also audits this subtree alone, so a sheet's findings aren't buried in the page's.
  scope?: string | Partial<Record<Viewport, string>>
}

function departureToday(hour: number, now: Date): string {
  const at = new Date(now)
  at.setUTCHours(hour - 7, 0, 0, 0)
  if (at.getTime() < now.getTime()) at.setUTCDate(at.getUTCDate() + 1)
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
  // The drag past full scrolls the page by whatever momentum was left.
  await page.evaluate(() => {
    for (const scroller of document.querySelectorAll('[role=dialog] .overflow-y-auto')) scroller.scrollTop = 0
  })
  await page.waitForTimeout(400)
}

async function clickButton(page: Page, name: string | RegExp) {
  await page.getByRole('button', { name }).or(page.getByRole('link', { name })).first().click({ timeout: 8000 })
  await page.waitForTimeout(1200)
}

async function pickRoute(page: Page) {
  await page.click('[aria-label="OTW, cari rute"]', { timeout: 8000 })
  for (const name of ['Lebak Bulus', 'Blok A']) {
    await page.keyboard.type(name)
    await page.waitForTimeout(900)
    await page.locator('section li button', { hasText: name }).first().click()
    await page.waitForTimeout(800)
  }
  await page.waitForSelector('button[aria-pressed]', { state: 'attached', timeout: 15000 })
  await page.waitForTimeout(1500)
}

const settingsPages = [
  'saved-stations', 'appearance', 'manage-data', 'installation', 'legal', 'legal/privacy-policy', 'legal/terms-conditions',
  'legal/oss-attributions', 'legal/creative-assets-attributions', 'legal/data-attributions', 'about', 'support',
  'android-prereg'
]
// Home's right column while a pane page shows in it (the feed beside it is hidden).
const DESKTOP_PANE = 'main > div > div.flex-1:not(.hidden)'
const BOTH: Viewport[] = ['phone', 'desktop']

export const SCENARIOS: Scenario[] = [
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
    open: page => clickButton(page, /Cari stasiun/),
    scope: { phone: '[role=dialog]', desktop: DESKTOP_PANE }
  },
  {
    name: 'home-settings-pane',
    viewports: ['desktop'],
    path: '/',
    open: page => clickButton(page, /Pengaturan/),
    scope: DESKTOP_PANE
  },
  {
    name: 'home-settings-legal-pane',
    viewports: ['desktop'],
    path: '/',
    open: async (page) => {
      await clickButton(page, /Pengaturan/)
      await clickButton(page, /Legal & Atribusi/)
    },
    scope: DESKTOP_PANE
  }
]

const fareCriteria = (now: Date) => ({ paymentMethod: 'STORED_VALUE', fareTime: departureToday(9, now), modes: 'all', walking: 'AVERAGE' })
const SAVED = ['KCI-MRI', 'MRTJ-DKA', { type: 'ROUTE', from: 'KCI-MRI', to: 'KCI-BOO' }]

const viewports = new WeakMap<Page, Viewport>()
const viewportOf = (page: Page) => viewports.get(page) ?? 'phone'

// `now` is the page's idea of today, for a caller that freezes its clock.
export async function newContext(browser: Browser, viewport: Viewport, scenario: Scenario, now = new Date(), theme = 'light'): Promise<BrowserContext> {
  const empty = scenario.name === 'home-empty'
  const context = viewport === 'phone'
    ? await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true })
    : await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(([criteria, saved, theme]) => {
    localStorage.setItem('commute:theme', theme!)
    localStorage.setItem('fare-criteria', criteria!)
    if (saved) localStorage.setItem('saved-stations', saved)
  }, [JSON.stringify(fareCriteria(now)), empty ? '' : JSON.stringify(SAVED), theme])
  return context
}

/*
 * Waits out sheet and morph motion before anything is measured: no finite
 * animation or transition still running, and every dialog, tab and pane holding
 * still for three frames. Sampling a sheet mid-fade reads text blended with the
 * scrim, which APCA then reports as a failure the settled page doesn't have.
 * Looping animations (pulses, skeletons) never end, so they don't count.
 */
async function settle(page: Page, timeoutMs = 8000) {
  // Source text, like APCA_COLLECT: tsx's name helpers don't exist in the page.
  await page.evaluate(`(async (limit) => {
    const started = performance.now()
    const frame = () => new Promise(resolve => requestAnimationFrame(() => resolve()))
    const signature = () => [...document.querySelectorAll('[role=dialog], [role=tabpanel], aside, [data-sheet]')]
      .map(el => {
        const r = el.getBoundingClientRect()
        return r.x.toFixed(1) + ',' + r.y.toFixed(1) + ',' + r.width.toFixed(1) + ',' + r.height.toFixed(1)
      })
      .join('|')
    const running = () => document.getAnimations().some(a => {
      if (a.playState !== 'running') return false
      const timing = a.effect && a.effect.getComputedTiming()
      return !!timing && timing.iterations !== Infinity
    })
    let last = signature()
    let still = 0
    while (performance.now() - started < limit && still < 3) {
      await frame()
      const now = signature()
      still = now === last && !running() ? still + 1 : 0
      last = now
    }
  })(${timeoutMs})`)
}

/** Opens the scenario on a fresh page and waits until it holds still. Throws when it can't be reached. */
export async function openScenario(context: BrowserContext, page: Page, scenario: Scenario, viewport: Viewport, base: string) {
  viewports.set(page, viewport)
  await page.goto(`${base}${scenario.path}`, { waitUntil: 'networkidle', timeout: 30000 })
  await page.waitForTimeout(1200)
  if (scenario.open) await scenario.open(page, context)
  await settle(page)
}
