/*
 * Navigation regression: walks home's sheets (phone), its pane (desktop) and the
 * direct loads, checking the URL, what shows, that home stayed mounted under
 * them and its scroll. Needs the dev servers already running (web :5173, API
 * :3000); it never starts them.
 *
 *   pnpm test:nav
 */
import { chromium, type Browser, type Page } from 'playwright'

const BASE = process.env.NAV_BASE_URL ?? 'http://localhost:5173'
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
const DESKTOP = { viewport: { width: 1280, height: 800 } }
const SAVED = ['KCI-MRI', 'KCI-CUK', 'KCI-BOO']
const FEED_SCROLL = 300

const failures: string[] = []

type Check = (name: string, ok: boolean, detail?: unknown) => void

async function scenario(browser: Browser, name: string, options: object, run: (page: Page, check: Check) => Promise<void>) {
  const context = await browser.newContext(options)
  await context.addInitScript((saved) => {
    localStorage.setItem('saved-stations', saved)
    localStorage.setItem('is-install-banner-dismissed', 'true')
  }, JSON.stringify(SAVED))
  context.setDefaultTimeout(8000)
  const page = await context.newPage()
  page.on('pageerror', error => failures.push(`${name}: page error: ${error.message}`))
  const check: Check = (what, ok, detail) => {
    if (!ok) failures.push(`${name}: ${what}${detail === undefined ? '' : ` (${JSON.stringify(detail)})`}`)
  }
  try {
    await run(page, check)
  } catch (error) {
    failures.push(`${name}: stopped: ${(error as Error).message.split('\n')[0]}`)
  } finally {
    await context.close()
  }
}

const path = (page: Page) => new URL(page.url()).pathname
const settle = (page: Page) => page.waitForTimeout(600)
const card = (page: Page, title: 'Mau ke mana?' | 'Pengaturan') => page.locator('main button', { hasText: title }).first()
const temukan = (page: Page) => page.locator('#search-input')
const settingsRow = (page: Page, name: string) => page.getByRole('link', { name })
const closeSheet = (page: Page) => page.getByRole('button', { name: /^Tutup halaman/ })

async function until(page: Page, expected: string) {
  await page.waitForURL(url => url.pathname === expected, { timeout: 4000 }).catch(() => {})
  await settle(page)
}

// Home, scrolled, with its <main> marked: gone or replaced means home was unmounted.
async function openHome(page: Page) {
  await page.goto(BASE)
  await page.locator('main h1').first().waitFor()
  await page.waitForTimeout(1500)
  await page.evaluate((y) => {
    window.scrollTo(0, y)
    document.querySelector('main')!.dataset.navProbe = ''
  }, FEED_SCROLL)
  await page.waitForTimeout(200)
}

async function checkFeed(page: Page, check: Check, when: string, mounted = true) {
  // The shrink back into the card, on however busy a machine.
  await page.locator('[role=dialog]').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
  check(`${when}: at /`, path(page) === '/', path(page))
  check(`${when}: no sheet left`, await page.locator('[role=dialog]').count() === 0)
  if (!mounted) return
  check(`${when}: home stayed mounted`, await page.locator('main[data-nav-probe]').count() === 1)
  const y = await page.evaluate(() => window.scrollY)
  check(`${when}: feed scroll`, Math.abs(y - FEED_SCROLL) <= 1, y)
}

// Distinct sizes the sheet takes while it closes. One or two means it vanished instead of shrinking.
const WATCH_CLOSE = `(async () => {
  const sizes = new Set()
  const end = performance.now() + 1500
  while (performance.now() < end) {
    await new Promise(resolve => requestAnimationFrame(resolve))
    const panel = document.querySelector('[role=dialog] [id*="dialog-panel"]')
    if (panel) sizes.add(Math.round(panel.getBoundingClientRect().width))
    else if (sizes.size > 0) break
  }
  return sizes.size
})()`

async function phoneSheet(page: Page, check: Check) {
  await openHome(page)
  const before = await page.evaluate(() => history.length)
  await card(page, 'Mau ke mana?').evaluate((el: HTMLElement) => {
    el.click()
    el.click()
  })
  await until(page, '/search')
  check('Temukan: URL', path(page) === '/search', path(page))
  check('Temukan: shown', await temukan(page).isVisible())
  check('Temukan: a double tap adds one entry', await page.evaluate(() => history.length) === before + 1)
  const shrinkX = page.evaluate(WATCH_CLOSE)
  await closeSheet(page).click()
  check('X: shrinks into the card', Number(await shrinkX) > 3, await shrinkX)
  await until(page, '/')
  await checkFeed(page, check, 'X')

  await card(page, 'Mau ke mana?').click()
  await until(page, '/search')
  const shrinkBack = page.evaluate(WATCH_CLOSE)
  await page.goBack()
  check('browser back: shrinks into the card', Number(await shrinkBack) > 3, await shrinkBack)
  await checkFeed(page, check, 'browser back')
  await page.goForward()
  await settle(page)
  check('forward: reopens over the feed', path(page) === '/search' && await temukan(page).isVisible() && await page.locator('main[data-nav-probe]').count() === 1)
  await page.goBack()
  await settle(page)
  await checkFeed(page, check, 'back again')

  await card(page, 'Mau ke mana?').evaluate((el: HTMLElement) => el.click())
  await page.locator('[role=dialog]').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(1200)
  await checkFeed(page, check, 'closed mid-open')
}

async function phoneSettings(page: Page, check: Check) {
  await openHome(page)
  await card(page, 'Pengaturan').evaluate((el: HTMLElement) => el.click())
  await until(page, '/settings')
  check('Pengaturan: URL', path(page) === '/settings', path(page))
  await settingsRow(page, 'Tentang').click()
  await until(page, '/settings/about')
  check('Tentang: its own page', path(page) === '/settings/about' && await page.locator('[role=dialog]').count() === 0, path(page))
  await page.getByRole('button', { name: 'Kembali' }).click()
  await until(page, '/settings')
  check('chevron: back on Pengaturan', path(page) === '/settings' && await settingsRow(page, 'Tentang').isVisible(), path(page))
  check('chevron: over the feed', await page.locator('main h1').count() > 0)
  await closeSheet(page).click()
  await until(page, '/')
  await checkFeed(page, check, 'X after a page', false)

  await card(page, 'Pengaturan').evaluate((el: HTMLElement) => el.click())
  await until(page, '/settings')
  await page.reload()
  await settingsRow(page, 'Tentang').waitFor()
  await settle(page)
  await closeSheet(page).click()
  await until(page, '/')
  await checkFeed(page, check, 'X after a reload', false)
}

async function phoneStation(page: Page, check: Check) {
  await openHome(page)
  await card(page, 'Mau ke mana?').click()
  await until(page, '/search')
  await temukan(page).fill('Cikini')
  await page.locator('[role=dialog] a[href="/stations/KCI/CKI"]').first().click()
  await until(page, '/stations/KCI/CKI')
  check('station: URL', path(page) === '/stations/KCI/CKI', path(page))
  await page.goBack()
  await until(page, '/')
  await checkFeed(page, check, 'back from a station', false)
}

async function desktopPane(page: Page, check: Check) {
  await openHome(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  await card(page, 'Pengaturan').click()
  await until(page, '/settings/saved-stations')
  check('pane: opens on Disimpan', path(page) === '/settings/saved-stations', path(page))
  await settingsRow(page, 'Legal').click()
  await until(page, '/settings/legal')
  await settingsRow(page, 'Kebijakan Privasi').click()
  await until(page, '/settings/legal/privacy-policy')
  await page.getByRole('button', { name: 'Kembali' }).click()
  await until(page, '/settings/legal')
  check('pane: chevron steps back', path(page) === '/settings/legal', path(page))
  await page.keyboard.press('Escape')
  await until(page, '/')
  check('pane: Escape leaves to the feed', path(page) === '/' && await page.locator('main[data-nav-probe]').count() === 1, path(page))
  await card(page, 'Mau ke mana?').click()
  await until(page, '/search')
  check('pane: Temukan', path(page) === '/search' && await temukan(page).isVisible())
  await page.goBack()
  await until(page, '/')
  check('pane: back from Temukan', path(page) === '/', path(page))
}

// Loaded directly there is nothing behind the page: its way out goes up instead of doing nothing.
const DIRECT = [
  { from: '/search', button: /^Tutup halaman/, to: '/' },
  { from: '/settings', button: /^Tutup halaman/, to: '/' },
  { from: '/settings/about', button: 'Kembali', to: '/settings' },
  { from: '/settings/saved-stations', button: 'Kembali', to: '/settings' },
  { from: '/settings/legal/privacy-policy', button: 'Kembali', to: '/settings/legal' }
]

async function direct(page: Page, check: Check) {
  for (const { from, button, to } of DIRECT) {
    // A new tab each: the point is an empty history.
    const tab = await page.context().newPage()
    await tab.goto(BASE + from)
    await tab.getByRole('button', { name: button }).first().click({ timeout: 8000 }).catch(() => {})
    await until(tab, to)
    check(`direct ${from}: closes to ${to}`, path(tab) === to, path(tab))
    await tab.close()
  }
}

async function main() {
  const browser = await chromium.launch()
  await Promise.all([
    scenario(browser, 'phone sheet', PHONE, phoneSheet),
    scenario(browser, 'phone settings', PHONE, phoneSettings),
    scenario(browser, 'phone station', PHONE, phoneStation),
    scenario(browser, 'desktop pane', DESKTOP, desktopPane),
    scenario(browser, 'phone direct', PHONE, direct),
    scenario(browser, 'desktop direct', DESKTOP, direct)
  ])
  await browser.close()
  if (failures.length > 0) {
    console.error(failures.map(line => `✗ ${line}`).join('\n'))
    process.exit(1)
  }
  console.log('✓ navigation holds')
}

void main()
