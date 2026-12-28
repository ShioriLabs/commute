/**
 * Walk home's sheets (phone), its pane (desktop) and direct loads, checking the URL, what shows and
 * home's scroll. Needs the dev servers running. `pnpm test:nav`.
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
    // Only at first, so edits outlive a load.
    if (!localStorage.getItem('saved-stations')) localStorage.setItem('saved-stations', saved)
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

/** Marks <main>, to see whether home stayed mounted. */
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

async function checkFeed(page: Page, check: Check, when: string, mounted = true, scroll = FEED_SCROLL) {
  // The shrink back into the card.
  await page.locator('[role=dialog]').waitFor({ state: 'detached', timeout: 3000 }).catch(() => {})
  check(`${when}: at /`, path(page) === '/', path(page))
  check(`${when}: no sheet left`, await page.locator('[role=dialog]').count() === 0)
  if (!mounted) return
  check(`${when}: home stayed mounted`, await page.locator('main[data-nav-probe]').count() === 1)
  const y = await page.evaluate(() => window.scrollY)
  check(`${when}: feed scroll`, Math.abs(y - scroll) <= 1, y)
}

/** How many sizes the sheet takes while closing. One or two means it just vanished. */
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

/** Several options, so its detail has a way back to the list. */
const ROUTE = { type: 'ROUTE', from: 'KCI-MRI', to: 'TJ-H00014P' }
const answerShown = (page: Page) => page.getByRole('button', { name: 'Tutup rute' })

async function openHomeWithRoute(page: Page) {
  await page.addInitScript(saved => localStorage.setItem('saved-stations', saved), JSON.stringify([ROUTE, ...SAVED]))
  await openHome(page)
}

/** Dari Sini and Ke Sini, on a station's page. Back returns to it. */
async function stationEnds(page: Page, check: Check) {
  for (const [label, filled, asked] of [['Dari Sini', 'Dari', 'Ke'], ['Ke Sini', 'Ke', 'Dari']]) {
    await page.goto(`${BASE}/stations/KCI/CKI`)
    await page.getByRole('button', { name: 'OTW', exact: true }).first().click()
    await page.getByRole('link', { name: label }).click()
    await until(page, '/search')
    check(`${label}: opens Temukan`, path(page) === '/search', page.url())
    // Once the station list is in.
    await answerShown(page).waitFor().catch(() => {})
    check(`${label}: fills ${filled}`, await page.getByRole('button', { name: new RegExp(`^${filled}[^]*Cikini`) }).count() === 1)
    check(`${label}: asks for ${asked}`, await page.evaluate(() => document.activeElement?.closest('label')?.querySelector('span')?.textContent?.trim()) === asked)
    await page.keyboard.type('sudirman')
    await page.locator('section li button', { hasText: 'Sudirman' }).first().click()
    const answer = page.getByRole('button', { name: 'Simpan ke beranda' })
    await answer.waitFor().catch(() => {})
    check(`${label}: shows the route`, await answer.isVisible())
    await page.goBack()
    await until(page, '/stations/KCI/CKI')
    check(`${label}: back on the station`, path(page) === '/stations/KCI/CKI', path(page))
  }
}

/** A saved route opens over home, on the train that was tapped. */
async function savedRoute(page: Page, check: Check) {
  await openHomeWithRoute(page)
  const list = page.getByRole('list', { name: /^Keberangkatan berikutnya dari Manggarai/ })
  await list.waitFor()
  // Read at the tap. Desktop's feed can be too short for FEED_SCROLL, and shrinks while loading.
  const scroll = await page.evaluate(() => window.scrollY)
  check('saved route: starts scrolled', scroll > 0, scroll)
  const boards = /\d{2}[.:]\d{2}/.exec(await list.getByRole('button').first().innerText())?.[0] ?? 'no time'
  await list.getByRole('button').first().evaluate((el: HTMLElement) => el.click())
  await until(page, '/search')
  check('saved route: opens Temukan', path(page) === '/search', page.url())
  const detail = page.locator('article', { hasText: 'Rincian perjalanan' }).last()
  await detail.waitFor().catch(() => {})
  check('saved route: on the tapped train', await detail.isVisible() && (await detail.innerText()).includes(boards), boards)
  check('saved route: home stays mounted', await page.locator('main[data-nav-probe]').count() === 1)
  await page.goBack()
  await until(page, '/')
  await checkFeed(page, check, 'saved route: back', true, scroll)

  await page.locator('main h1 a', { hasText: 'Manggarai' }).first().evaluate((el: HTMLElement) => el.click())
  await until(page, '/search')
  const options = page.getByText(/pilihan rute/)
  await options.waitFor().catch(() => {})
  check('saved route: its title opens the options', path(page) === '/search' && await options.isVisible(), page.url())
  await page.goBack()
  await until(page, '/')
  await checkFeed(page, check, 'saved route title: back', true, scroll)

  const [tab] = await Promise.all([
    page.context().waitForEvent('page'),
    page.locator('main h1 a', { hasText: 'Manggarai' }).first().click({ modifiers: ['ControlOrMeta'] })
  ])
  check('saved route: a new tab gets the shareable page', new URL(tab.url()).pathname === '/fare' || await tab.waitForURL(/\/fare\?/, { timeout: 5000 }).then(() => true, () => false), tab.url())
}

/** A card for now asks Temukan for now, whatever time is stored there. The stored one stays. */
async function storedTime(page: Page, check: Check) {
  const later = new Date(Date.now() + 26 * 3_600_000)
  later.setMinutes(0, 0, 0)
  const stored = later.toISOString()
  await page.addInitScript((criteria) => {
    if (!localStorage.getItem('fare-criteria')) localStorage.setItem('fare-criteria', criteria)
  }, JSON.stringify({ fareTime: stored, timeMode: 'depart' }))
  await openHomeWithRoute(page)
  const storedNow = () => page.evaluate(() => (JSON.parse(localStorage.getItem('fare-criteria')!) as { fareTime: string }).fareTime)
  const time = page.getByRole('button', { name: /^Berangkat / }).and(page.locator('[aria-haspopup=dialog]'))

  const list = page.getByRole('list', { name: /^Keberangkatan berikutnya dari Manggarai/ })
  await list.getByRole('button').first().evaluate((el: HTMLElement) => el.click())
  await until(page, '/search')
  await time.first().waitFor({ state: 'attached' })
  check('stored time: the card asks for now', await time.first().getAttribute('aria-label') === 'Berangkat sekarang', await time.first().getAttribute('aria-label'))
  check('stored time: stays stored', await storedNow() === stored, await storedNow())

  // Picking a time, then going back to now, is the rider's choice.
  await time.first().evaluate((el: HTMLElement) => el.click())
  await page.getByRole('button', { name: '+1 jam' }).click()
  await page.getByRole('button', { name: 'Atur', exact: true }).click()
  await settle(page)
  const picked = await storedNow()
  check('stored time: a picked time is stored', picked !== stored && picked !== 'now', picked)
  await time.first().evaluate((el: HTMLElement) => el.click())
  await page.getByRole('button', { name: 'Sekarang', exact: true }).click()
  await settle(page)
  check('stored time: so is going back to now', await storedNow() === 'now', await storedNow())
}

const commuteCard = (page: Page) => page.locator('main article', { has: page.getByRole('button', { name: 'Balik arah' }) })

/** The arrive-by request fails and the trip for now is late: the card still says so, and opens on now. */
async function lateCommute(page: Page, check: Check) {
  const wib = new Date(Date.now() + 7 * 3_600_000)
  const startsAt = (wib.getUTCHours() * 60 + wib.getUTCMinutes() + 12) % 1440
  await page.addInitScript((places) => {
    localStorage.setItem('commute-places', places)
    localStorage.setItem('fare-criteria', JSON.stringify({ fareTime: new Date(Date.now() + 26 * 3_600_000).toISOString(), timeMode: 'depart' }))
  }, JSON.stringify({
    home: { stationId: 'KCI-BOO', minutes: 5 },
    other: { stationId: 'KCI-MRI', minutes: 5 },
    startsAt,
    endsAt: (startsAt + 480) % 1440,
    days: [0, 1, 2, 3, 4, 5, 6],
    holidays: true
  }))
  await page.route(/arriveBy=/, route => route.abort())
  await openHome(page)
  const plan = commuteCard(page).locator('button', { hasText: 'Tiba' })
  await plan.waitFor()
  const text = await plan.innerText()
  check('late commute: warns', text.includes('Udah gak keburu'), text)
  await plan.evaluate((el: HTMLElement) => el.click())
  await until(page, '/search')
  const time = page.locator('[aria-haspopup=dialog][aria-label^="Berangkat "]').first()
  await time.waitFor({ state: 'attached' })
  check('late commute: opens on now', await time.getAttribute('aria-label') === 'Berangkat sekarang', await time.getAttribute('aria-label'))
}

const pair = (from: string, to: string) => ({ type: 'ROUTE', from, to })
const COMMUTE_SAVED = [pair('KCI-SUD', 'KCI-DP'), pair('KCI-XXX', 'KCI-DP'), pair('KCI-DP', 'KCI-SUD')]

/** A commute set up before it saved its pairs. */
async function seedCommute(page: Page, days: number[]) {
  await page.addInitScript(([places, saved]) => {
    if (localStorage.getItem('commute-places')) return
    localStorage.setItem('commute-places', places!)
    localStorage.setItem('saved-stations', saved!)
  }, [JSON.stringify({
    home: { stationId: 'KCI-CTA', minutes: 15 },
    other: { stationId: 'KCI-SUD', minutes: 5 },
    label: 'KANTOR',
    days,
    holidays: true
  }), JSON.stringify(COMMUTE_SAVED)])
}

const savedList = (page: Page) => page.evaluate(() => localStorage.getItem('saved-stations'))
const pulangRow = (page: Page) => page.getByRole('button', { name: /^Pulang/ })

/** Open Pulang and pick Sudirman to Depok from the saved routes. Leaves the sheet open. */
async function fillPulang(page: Page, check: Check) {
  await pulangRow(page).click()
  const sheet = page.getByRole('dialog').filter({ hasText: 'Atur' }).first()
  await sheet.getByRole('button', { name: 'Isi dari rute tersimpan' }).click()
  const list = page.getByRole('dialog').filter({ hasText: 'Rute tersimpan' }).last()
  await list.getByRole('button', { name: 'Sudirman ke Depok' }).waitFor()
  check('a missing station is not offered', await list.getByRole('listitem').count() === 4, await list.getByRole('listitem').count())
  await list.getByRole('button', { name: 'Sudirman ke Depok' }).click()
  await sheet.getByRole('button', { name: 'Ke Depok' }).waitFor()
  await settle(page)
  return sheet
}

/** The commute's pairs are saved routes: added, swapped, removed and brought back. */
async function commuteRoutes(page: Page, check: Check) {
  await seedCommute(page, [0, 1, 2, 3, 4, 5, 6])
  const row = pulangRow(page)
  await page.goto(`${BASE}/settings/commute-places`)
  await row.filter({ hasText: 'Citayam' }).waitFor()
  check('Pulang starts reversed', /Sudirman[^]*Citayam/.test(await row.innerText()), await row.innerText())
  const upgraded = JSON.stringify([...COMMUTE_SAVED, pair('KCI-CTA', 'KCI-SUD'), pair('KCI-SUD', 'KCI-CTA')])
  check('an older commute saves its pairs', await savedList(page) === upgraded, await savedList(page))

  await fillPulang(page, check)
  await page.keyboard.press('Escape')
  await settle(page)
  check('closing the sheet changes nothing', (await row.innerText()).includes('Citayam') && await savedList(page) === upgraded, await savedList(page))
  await page.waitForTimeout(700)
  await (await fillPulang(page, check)).getByRole('button', { name: 'Atur', exact: true }).click()
  await row.filter({ hasText: 'Depok' }).waitFor()
  const final = JSON.stringify([...COMMUTE_SAVED, pair('KCI-CTA', 'KCI-SUD')])
  check('the reversed pair goes, the rest stays', await savedList(page) === final, await savedList(page))

  const feed = page.locator('main li.home-enter')
  const home = async () => {
    await page.goto(BASE)
    await feed.first().waitFor()
    return { commute: await commuteCard(page).count(), items: await feed.count() }
  }
  let shown = await home()
  check('home shows each trip once', shown.commute === 1 && shown.items === 3, shown)

  await page.goto(`${BASE}/settings/saved-stations`)
  const remove = page.getByRole('button', { name: 'Hapus rute Citayam ke Sudirman' })
  await remove.waitFor()
  check('Disimpan names the commute', await page.getByText('Rute Berangkat').count() === 1 && await page.getByText('Rute Pulang').count() === 1)
  let asked = ''
  page.once('dialog', (dialog) => {
    asked = dialog.message()
    void dialog.dismiss()
  })
  await remove.click()
  check('removing asks first', asked.includes('Berangkat') && await remove.isVisible(), asked)
  page.once('dialog', dialog => void dialog.accept())
  await remove.click()
  await page.getByRole('button', { name: /^Urungkan/ }).waitFor()
  await page.getByRole('button', { name: 'Kembali' }).click()
  await settle(page)
  check('only that pair is removed', await savedList(page) === JSON.stringify(COMMUTE_SAVED), await savedList(page))
  shown = await home()
  check('without its pair, no commute card', shown.commute === 0 && shown.items === 3, shown)
  check('a removed pair stays removed', await savedList(page) === JSON.stringify(COMMUTE_SAVED), await savedList(page))

  await page.goto(`${BASE}/settings/commute-places`)
  await page.getByRole('button', { name: /^Berangkat/ }).filter({ hasText: 'Udah dihapus dari Disimpan' }).click()
  await page.getByRole('button', { name: 'Atur', exact: true }).click()
  await settle(page)
  check('Atur saves it again', await savedList(page) === final, await savedList(page))
  shown = await home()
  check('and the card is back', shown.commute === 1 && shown.items === 3, shown)

  await page.evaluate(() => {
    const places = JSON.parse(localStorage.getItem('commute-places')!) as object
    localStorage.setItem('commute-places', JSON.stringify({ ...places, days: [] }))
  })
  shown = await home()
  check('a day off shows both saved cards', shown.commute === 0 && shown.items === 4, shown)
}

/** Home stays mounted behind the pane, and hears the edit. */
async function commutePane(page: Page, check: Check) {
  await seedCommute(page, [])
  await page.goto(BASE)
  const feed = page.locator('main li.home-enter')
  await feed.first().waitFor()
  check('starts with the older pairs saved', await feed.count() === 5, await feed.count())
  await page.locator('main').first().evaluate(el => el.setAttribute('data-nav-probe', ''))
  await page.getByRole('button', { name: /^Pengaturan/ }).first().click()
  await page.getByRole('link', { name: 'Rumah & Tujuan' }).click()
  await until(page, '/settings/commute-places')
  await pulangRow(page).filter({ hasText: 'Citayam' }).waitFor()
  await (await fillPulang(page, check)).getByRole('button', { name: 'Atur', exact: true }).click()
  await settle(page)
  check('home follows the edit without a reload', await feed.count() === 4 && await page.locator('main[data-nav-probe]').count() === 1, await feed.count())
}

const consoleInput = (page: Page) => page.getByRole('combobox', { name: 'Cari stasiun, halte, lin, atau rute' })

async function openConsole(page: Page) {
  await page.keyboard.press('Control+k')
  await consoleInput(page).waitFor()
}

/** Ctrl+K: over any page, back where it was, and the map opens places in place. */
async function desktopConsole(page: Page, check: Check) {
  await openHome(page)
  const scrollY = () => page.evaluate(() => window.scrollY)
  const before = await scrollY()
  const closed = async () => {
    await settle(page)
    return await consoleInput(page).count() === 0
  }
  await openConsole(page)
  await page.keyboard.press('Control+k')
  check('console: Ctrl+K closes it', await closed())
  await openConsole(page)
  await page.keyboard.type('blok')
  await page.keyboard.press('Control+k')
  await page.keyboard.press('Control+k')
  await page.waitForTimeout(100)
  check('console: reopened while closing, it starts empty', await consoleInput(page).inputValue() === '' && await consoleInput(page).evaluate(el => el === document.activeElement))
  await page.mouse.click(640, 700)
  check('console: a click outside closes it', await closed())
  check('console: leaves the feed alone', path(page) === '/' && await scrollY() === before && await page.locator('main[data-nav-probe]').count() === 1)

  await card(page, 'Mau ke mana?').click()
  await until(page, '/search')
  await openConsole(page)
  await page.keyboard.press('Escape')
  check('console: Escape leaves the pane open', await closed() && path(page) === '/search', path(page))

  await openConsole(page)
  // No pause, so Enter beats the deferred rows.
  await page.keyboard.type('lin bogor')
  await page.keyboard.press('Enter')
  await until(page, '/lines/KCI/B')
  check('console: opens a line', path(page) === '/lines/KCI/B', path(page))

  const answer = page.getByRole('button', { name: 'Tutup rute' })
  for (const [pair, where] of [['cikini gondangdia', 'from a page'], ['kcisud mrtblm', 'over an open route']]) {
    await openConsole(page)
    await page.keyboard.type(pair)
    await page.keyboard.press('Enter')
    await until(page, '/search')
    check(`console: a route ${where} opens in Temukan`, path(page) === '/search' && await answer.isVisible(), path(page))
  }
  check('console: the second route replaces the first', await page.getByText('Blok M BCA').first().isVisible())
  await page.goBack()
  await until(page, '/lines/KCI/B')
  check('console: back from a route', path(page) === '/lines/KCI/B', path(page))

  await page.goto(`${BASE}/map`)
  await page.waitForTimeout(4000)
  for (const [name, cardName] of [['Blok M BCA', 'Detail stasiun'], ['Lin Bogor', 'Detail lin']]) {
    await openConsole(page)
    await page.keyboard.type(name)
    await page.waitForTimeout(300)
    await page.keyboard.press('Enter')
    const opened = page.getByRole('dialog', { name: cardName })
    await opened.waitFor({ timeout: 5000 }).catch(() => {})
    check(`console on the map: opens ${name} there`, path(page) === '/map' && await opened.isVisible(), path(page))
  }
  await openConsole(page)
  await page.keyboard.type('kcisud mrtblm')
  await page.keyboard.press('Enter')
  await settle(page)
  check('console on the map: draws a route there', new URL(page.url()).pathname + new URL(page.url()).search === '/map?from=KCI-SUD&to=MRTJ-BLM', page.url())
}

/**
 * Dialogs closed while sliding in. Headless UI misses the end when React commits a few frames late,
 * so make it late. See hooks/dialog-key.ts.
 */
async function closedMidOpening(page: Page, check: Check) {
  await page.addInitScript(`{
    window.__late = 0
    const post = MessagePort.prototype.postMessage
    MessagePort.prototype.postMessage = function (...args) {
      if (window.__late) setTimeout(() => post.apply(this, args), window.__late)
      else post.apply(this, args)
    }
  }`)
  // Not getByRole, which skips the page behind a stuck one.
  const dialogs = page.locator('[role="dialog"]')
  /** `open` runs in the page, for exact timing. */
  const stuck = async (open: string) => {
    const before = await dialogs.count()
    let count = 0
    for (const [wait, late] of [[25, 40], [50, 70], [100, 40], [125, 70], [175, 40], [200, 70]]) {
      await page.evaluate(`(async () => {
        const sleep = ms => new Promise(done => setTimeout(done, ms))
        const press = (target, init) => target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
        ;${open}
        while (document.querySelectorAll('[role="dialog"]').length <= ${before}) await new Promise(requestAnimationFrame)
        await sleep(${wait})
        press(document.activeElement, { key: 'Escape', code: 'Escape' })
        window.__late = ${late}
        await sleep(500)
        window.__late = 0
      })()`)
      await page.waitForTimeout(900)
      if (await dialogs.count() > before) {
        count++
        await page.keyboard.press('Escape')
        await settle(page)
      }
    }
    return count
  }
  await page.goto(`${BASE}/fare`)
  await page.waitForTimeout(2000)
  for (const [name, button] of [
    ['station picker', `[...document.querySelectorAll('button')].find(el => el.textContent.startsWith('Dari'))`],
    ['route options', `document.querySelector('button[aria-haspopup="dialog"][aria-label^="Pengaturan tarif"]')`],
    ['departure time', `document.querySelector('button[aria-haspopup="dialog"]:not([aria-label^="Pengaturan tarif"])')`]
  ]) {
    const count = await stuck(`${button}.click()`)
    check(`${name}: closed while opening, it goes away`, count === 0, `${count} of 6 stuck`)
  }
  await page.setViewportSize(DESKTOP.viewport)
  await page.goto(BASE)
  await page.waitForTimeout(2500)
  const count = await stuck(`press(document.body, { key: 'k', code: 'KeyK', ctrlKey: true })`)
  check('console: closed while opening, it goes away', count === 0, `${count} of 6 stuck`)
}

/** One Escape closes one thing, the last opened. */
async function escapeOrder(page: Page, check: Check) {
  const options = page.locator('button[aria-haspopup="dialog"][aria-label^="Pengaturan tarif"]').first()
  const dialogs = page.locator('[role="dialog"]')
  const escape = async () => {
    await page.keyboard.press('Escape')
    await page.waitForTimeout(1000)
  }

  await openHome(page)
  await card(page, 'Mau ke mana?').click()
  await until(page, '/search')
  await page.waitForTimeout(1000)
  await openConsole(page)
  await page.keyboard.type('cikini gondangdia')
  await page.keyboard.press('Enter')
  await options.click()
  await settle(page)
  await escape()
  check('Esc: options over Temukan', path(page) === '/search' && await dialogs.count() === 0, path(page))
  await escape()
  check('Esc: then Temukan', path(page) === '/', path(page))

  await page.goto(`${BASE}/map`)
  await page.waitForTimeout(4000)
  const otw = page.getByRole('dialog', { name: 'Cek tarif' })
  await page.getByLabel('OTW: cek rute dan tarif').click()
  await options.click()
  await settle(page)
  await escape()
  check('Esc: options over OTW on the map', await otw.isVisible() && await dialogs.count() === 1, `${await dialogs.count()} dialogs`)
  await escape()
  check('Esc: then OTW', await dialogs.count() === 0)

  await openConsole(page)
  await page.keyboard.type('mrtblm')
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  const station = page.getByRole('dialog', { name: 'Detail stasiun' })
  await station.waitFor()
  await settle(page)
  const credits = page.getByLabel('Lihat atribusi peta')
  await credits.click()
  await settle(page)
  await escape()
  check('Esc: credits over a station', await station.isVisible() && await credits.getAttribute('aria-expanded') === 'false')
  await escape()
  check('Esc: then the station', await dialogs.count() === 0)
}

/** M: opens the map and closes it, back where it was. Never while typing or when off. */
async function mapHotkey(page: Page, check: Check) {
  await openHome(page)
  await page.waitForTimeout(1500)
  const press = async (to: string) => {
    await page.keyboard.press('m')
    await until(page, to)
    await settle(page)
    return path(page) === to
  }
  check('M: opens the map', await press('/map'), path(page))
  await page.waitForTimeout(3000)
  check('M: closes the map', await press('/'), path(page))

  await openConsole(page)
  await page.keyboard.type('m')
  await settle(page)
  check('M: types in the console', path(page) === '/' && await consoleInput(page).inputValue() === 'm', path(page))
  await page.keyboard.press('Escape')
  await settle(page)

  await page.keyboard.down('m')
  for (let i = 0; i < 20; i++) await page.keyboard.down('m')
  await page.keyboard.up('m')
  await until(page, '/map')
  await page.waitForTimeout(3000)
  check('M: held down, it opens once', path(page) === '/map', path(page))
  check('M: closes it after that', await press('/'), path(page))

  await openConsole(page)
  await page.keyboard.type('lin bogor')
  await page.keyboard.press('Enter')
  await until(page, '/lines/KCI/B')
  await settle(page)
  check('M: opens the map from a pane', await press('/map'), path(page))
  await page.waitForTimeout(3000)
  check('M: goes back to the pane', await press('/lines/KCI/B'), path(page))

  await page.goto(`${BASE}/map`)
  await page.waitForTimeout(4000)
  check('M: closes a map opened directly', await press('/'), path(page))

  await page.goto(`${BASE}/settings/shortcuts`)
  await page.getByRole('switch').uncheck()
  await page.waitForTimeout(1500)
  await page.keyboard.press('m')
  await page.waitForTimeout(800)
  check('M: does nothing when off', path(page) === '/settings/shortcuts', path(page))
  await page.getByRole('switch').check()
  // Focus stays on the switch, which is not a text field.
  check('M: works again when on', await press('/map'), path(page))
}

/** With nothing behind it, the way out goes up. */
const DIRECT = [
  { from: '/search', button: /^Tutup halaman/, to: '/' },
  { from: '/settings', button: /^Tutup halaman/, to: '/' },
  { from: '/settings/about', button: 'Kembali', to: '/settings' },
  { from: '/settings/saved-stations', button: 'Kembali', to: '/settings' },
  { from: '/settings/legal/privacy-policy', button: 'Kembali', to: '/settings/legal' }
]

async function direct(page: Page, check: Check) {
  for (const { from, button, to } of DIRECT) {
    // A new tab, for an empty history.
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
    scenario(browser, 'phone station ends', PHONE, stationEnds),
    scenario(browser, 'desktop station ends', DESKTOP, stationEnds),
    scenario(browser, 'phone saved route', PHONE, savedRoute),
    scenario(browser, 'desktop saved route', DESKTOP, savedRoute),
    scenario(browser, 'phone stored time', PHONE, storedTime),
    scenario(browser, 'desktop stored time', DESKTOP, storedTime),
    scenario(browser, 'late commute', PHONE, lateCommute),
    scenario(browser, 'commute routes', PHONE, commuteRoutes),
    scenario(browser, 'commute pane', DESKTOP, commutePane),
    scenario(browser, 'desktop console', DESKTOP, desktopConsole),
    scenario(browser, 'map hotkey', DESKTOP, mapHotkey),
    scenario(browser, 'escape order', DESKTOP, escapeOrder),
    scenario(browser, 'closed mid-opening', PHONE, closedMidOpening),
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
