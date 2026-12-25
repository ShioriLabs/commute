import { describe, expect, it } from 'vitest'
import { buildFareBody, crawlerOgCacheKey, crawlerOgMaxAge, fareCopy, hubCopy, isCrawlablePage, sitemapUrls } from './_middleware'

/*
 * The sitemap advertises what Google should crawl, so a URL in it that answers
 * with the bare SPA shell is worse than no URL at all: the shell is
 * byte-identical for every unresolvable path, so a batch of them lands in
 * Search Console as one duplicate cluster ("Duplicate without user-selected
 * canonical"). That is what 68 topology-less TJ feeder lines did.
 *
 * `searchable` is the API's word for "exists for routing, not for discovery" —
 * already true of TJ feeder stops, now also of the feeder lines themselves.
 */

type Operators = Parameters<typeof sitemapUrls>[0]
type Stations = Parameters<typeof sitemapUrls>[1]

const line = (lineCode: string, searchable?: boolean) => ({
  name: `Lin ${lineCode}`,
  lineCode,
  colorCode: '#000000' as const,
  ...(searchable === undefined ? {} : { searchable })
})

const operator = (code: 'TJ' | 'KCI', lines: ReturnType<typeof line>[]): Operators =>
  [{ code, name: code, lines }]

// Stations always carry the flag; the API selects the column unconditionally.
const station = (id: string, searchable: boolean) => ({
  id,
  name: id,
  officialName: id,
  lines: [],
  searchable
})

const stations = (...list: ReturnType<typeof station>[]): Stations => [list]

describe('isCrawlablePage', () => {
  it('accepts an item with no flag', () => {
    expect(isCrawlablePage({})).toBe(true)
  })

  it('accepts a searchable item', () => {
    expect(isCrawlablePage({ searchable: true })).toBe(true)
  })

  it('rejects an unsearchable item', () => {
    expect(isCrawlablePage({ searchable: false })).toBe(false)
  })

  /*
   * The `=== false` shape, pinned deliberately: `searchable` is optional on
   * Line, so a producer that trims it leaves it undefined. Reading absent as
   * unsearchable would drop every such line from the sitemap.
   */
  it('treats an absent flag as crawlable, not as false', () => {
    expect(isCrawlablePage({ searchable: undefined })).toBe(true)
  })
})

describe('sitemapUrls', () => {
  const ORIGIN = 'https://commute.shiorilabs.id'

  it('always includes the core pages', () => {
    const urls = sitemapUrls([], [], [])
    expect(urls).toContain(`${ORIGIN}/`)
    expect(urls).toContain(`${ORIGIN}/search`)
    expect(urls).toContain(`${ORIGIN}/fare`)
    expect(urls).toContain(`${ORIGIN}/map`)
  })

  it('drops unsearchable lines and keeps searchable ones', () => {
    const urls = sitemapUrls(operator('TJ', [line('1', true), line('2C', false)]), [[]], [])
    expect(urls).toContain(`${ORIGIN}/lines/TJ/1`)
    expect(urls).not.toContain(`${ORIGIN}/lines/TJ/2C`)
  })

  it('drops unsearchable stations and keeps searchable ones', () => {
    const urls = sitemapUrls(
      operator('TJ', []),
      stations(station('TJ-BLOKM', true), station('TJ-FEEDER1', false)),
      []
    )
    expect(urls).toContain(`${ORIGIN}/stations/TJ/BLOKM`)
    expect(urls).not.toContain(`${ORIGIN}/stations/TJ/FEEDER1`)
  })

  // Station ids are OPERATOR-CODE, but TJ halte codes contain hyphens of their
  // own, so only the first segment is the operator.
  it('keeps hyphens inside a station code when splitting off the operator', () => {
    const urls = sitemapUrls(operator('TJ', []), stations(station('TJ-B-01-P', true)), [])
    expect(urls).toContain(`${ORIGIN}/stations/TJ/B-01-P`)
  })

  it('lists timetables only where there is one to show', () => {
    const served = { ...station('KCI-DAR', true), lines: ['KCI:R'] }
    const unserved = station('KCI-YK', true)
    const urls = sitemapUrls(operator('KCI', []), [[served, unserved]], [])
    expect(urls).toContain(`${ORIGIN}/stations/KCI/DAR/timetable`)
    expect(urls).toContain(`${ORIGIN}/stations/KCI/YK`)
    expect(urls).not.toContain(`${ORIGIN}/stations/KCI/YK/timetable`)

    const halte = { ...station('TJ-BLOKM', true), lines: ['TJ:1'] }
    expect(sitemapUrls(operator('TJ', []), [[halte]], [])).not.toContain(`${ORIGIN}/stations/TJ/BLOKM/timetable`)
  })

  it('includes hubs by slug and skips slugless ones', () => {
    const urls = sitemapUrls([], [], [{ slug: 'dukuh-atas' }, { name: 'no slug' }])
    expect(urls).toContain(`${ORIGIN}/hubs/dukuh-atas`)
    expect(urls.filter(u => u.includes('/hubs/'))).toHaveLength(1)
  })

  it('keeps lines whose flag is absent, as a trimmed producer leaves it', () => {
    const urls = sitemapUrls(operator('KCI', [line('C'), line('B')]), [[]], [])
    expect(urls).toContain(`${ORIGIN}/lines/KCI/C`)
    expect(urls).toContain(`${ORIGIN}/lines/KCI/B`)
  })

  it('does not repeat a url', () => {
    const urls = sitemapUrls(operator('KCI', [line('C'), line('C')]), [[]], [])
    expect(urls.filter(u => u === `${ORIGIN}/lines/KCI/C`)).toHaveLength(1)
  })
})

// Repeat crawls of the same page must not re-hit the API/KV. These two
// helpers are what onRequest uses to key and expire that edge cache; the
// handler itself needs caches.default/HTMLRewriter and is only exercisable
// under wrangler pages dev, so this is the layer worth pinning here.
describe('crawlerOgCacheKey', () => {
  it('is stable for the same path and query', () => {
    const a = crawlerOgCacheKey('/stations/KCI/BOO', '')
    const b = crawlerOgCacheKey('/stations/KCI/BOO', '')
    expect(a.url).toBe(b.url)
  })

  it('differs by path', () => {
    const a = crawlerOgCacheKey('/stations/KCI/BOO', '')
    const b = crawlerOgCacheKey('/stations/KCI/JAKK', '')
    expect(a.url).not.toBe(b.url)
  })

  it('differs by query, so /fare?from=&to= pairs get distinct entries', () => {
    const a = crawlerOgCacheKey('/fare', '?from=KCI-BOO&to=KCI-JAKK')
    const b = crawlerOgCacheKey('/fare', '?from=KCI-JAKK&to=KCI-BOO')
    expect(a.url).not.toBe(b.url)
  })

  it('is namespaced away from a plain URL, so it cannot collide with an unrelated cache entry for the same page', () => {
    const key = crawlerOgCacheKey('/stations/KCI/BOO', '')
    expect(key.url).not.toBe('https://commute.shiorilabs.id/stations/KCI/BOO')
    expect(key.url).toContain('/__crawler-data/stations/KCI/BOO')
  })
})

describe('crawlerOgMaxAge', () => {
  it('gives /fare the tighter fare TTL, since it depends on a peak/off-peak time bucket', () => {
    expect(crawlerOgMaxAge('/fare')).toBe(600)
  })

  it('gives station/line/hub pages the longer topology TTL', () => {
    expect(crawlerOgMaxAge('/stations/KCI/BOO')).toBe(3600)
    expect(crawlerOgMaxAge('/lines/KCI/C')).toBe(3600)
    expect(crawlerOgMaxAge('/hubs/dukuh-atas')).toBe(3600)
  })
})

/*
 * A `directional` hub is one TJ halte split by direction; crossing sides needs
 * a tap-out, so its crawler copy must never call it an integrated station.
 */
describe('hubCopy', () => {
  it('talks about a halte and buses for a directional hub', () => {
    const copy = hubCopy({ name: 'Tebet Eco Park', kind: 'directional' }, 'Tebet Eco Park Arah Barat, Tebet Eco Park Arah Timur')
    expect(copy.heading).toBe('Jadwal Bus Halte Tebet Eco Park')
    expect(copy.schemaType).toBe('BusStation')
    expect(JSON.stringify(copy).toLowerCase()).not.toContain('terintegrasi')
  })

  it('keeps the rail copy for integrated and hub kinds', () => {
    expect(hubCopy({ name: 'Juanda', kind: 'integrated' }, '').heading).toBe('Jadwal Kereta Juanda')
    expect(hubCopy({ name: 'Dukuh Atas', kind: 'hub' }, '').schemaType).toBe('TrainStation')
  })
})

/*
 * Google showed /fare as "Cek Tarif - Commute" with a snippet scraped from the
 * picker UI. The copy has to carry the words people search: "KRL" first, and
 * "Commuter Line" as well.
 */
describe('fareCopy', () => {
  it('names both KRL and Commuter Line in the generic copy', () => {
    const copy = fareCopy()
    expect(copy.title).toContain('KRL')
    expect(copy.description).toContain('KRL Commuter Line')
    expect(copy.heading).toContain('KRL Commuter Line')
  })

  it('names the mode when both ends share an operator', () => {
    expect(fareCopy({ from: { name: 'Bogor', operator: 'KCI' }, to: { name: 'Tebet', operator: 'KCI' } }).title)
      .toBe('Cek Tarif KRL Bogor ke Tebet - Commute')
    expect(fareCopy({ from: { name: 'Lebak Bulus', operator: 'MRTJ' }, to: { name: 'Bundaran HI', operator: 'MRTJ' } }).title)
      .toBe('Cek Tarif MRT Lebak Bulus ke Bundaran HI - Commute')
  })

  it('drops the mode word for a cross-operator pair', () => {
    const copy = fareCopy({ from: { name: 'Bogor', operator: 'KCI' }, to: { name: 'Bundaran HI', operator: 'MRTJ' } })
    expect(copy.title).toBe('Cek Tarif Bogor ke Bundaran HI - Commute')
    expect(copy.description).toBe('Cek tarif dari Bogor ke Bundaran HI kagak pake ribet, biar pas tap out kagak pake drama saldo kurang')
  })
})

describe('fareCopy with a price', () => {
  const cikini = { name: 'Cikini', operator: 'KCI' }
  const price = (fare: number, lines: string[], peakFare: number | null = null) => ({
    fare,
    peakFare,
    rides: lines.map(line => ({ line, lines: [line], operator: line.split(':')[0]!, from: '', to: '', headsign: null }))
  })

  it('states the fare', () => {
    const copy = fareCopy({ from: cikini, to: { name: 'Gondangdia', operator: 'KCI' }, price: price(3000, ['KCI:B', 'KCI:C']) })
    expect(copy.description).toContain('Tarif KRL dari Cikini ke Gondangdia Rp3.000')
    expect(copy.answer).toBe('Tarif dari Cikini ke Gondangdia naik KRL: Rp3.000, sekali jalan pake kartu uang elektronik.')
    expect(buildFareBody(copy)).toContain('Rp3.000')
  })

  it('gives both fares when rush hour costs more', () => {
    const lrt = (name: string) => ({ name, operator: 'LRTJBDB' })
    const copy = fareCopy({ from: lrt('Dukuh Atas'), to: lrt('Jatimulya'), price: price(10000, ['LRTJBDB:BK'], 20000) })
    expect(copy.description).toContain('Rp20.000 pas jam sibuk dan Rp10.000 di luar jam sibuk')
    expect(copy.answer).toContain('06.00-09.00 dan 16.00-20.00')
  })

  it('names what the rider boards, not the station operator', () => {
    const copy = fareCopy({ from: cikini, to: { name: 'Bandara', operator: 'KCI' }, price: price(85000, ['KCI:A']) })
    expect(copy.title).toBe('Cek Tarif KA Bandara Cikini ke Bandara - Commute')
    expect(fareCopy({ from: cikini, to: { name: 'Blok A', operator: 'MRTJ' }, price: price(1, ['KCI:B', 'TJ:9', 'TJ:13B', 'MRTJ:M']) }).answer)
      .toContain('naik KRL, TransJakarta lalu MRT')
  })

  it('says a free ride is free, not Rp0', () => {
    const terminal = (name: string) => ({ name, operator: 'APCGK' })
    const copy = fareCopy({ from: terminal('Terminal 1'), to: terminal('Terminal 3'), price: price(0, ['APCGK:KLB']) })
    expect(copy.description).toBe('Naik Kalayang dari Terminal 1 ke Terminal 3 gratis, jadi kagak pake drama saldo kurang')
    expect(copy.answer).toBe('Tarif dari Terminal 1 ke Terminal 3 naik Kalayang: gratis.')
  })

  it('says how the shared price is paid', () => {
    expect(fareCopy({ from: cikini, to: { name: 'Blok A', operator: 'MRTJ' }, price: price(1, ['KCI:B']), paymentMethod: 'QRIS_TAP' }).answer).toContain('pake QRIS Tap.')
  })
})

describe('buildFareBody', () => {
  it('renders a heading and WebApplication JSON-LD', () => {
    const html = buildFareBody(fareCopy())
    expect(html).toContain('<h1>Cek Tarif KRL Commuter Line, MRT, LRT, dan TransJakarta</h1>')
    expect(html).toContain('"@type":"WebApplication"')
  })

  it('escapes station names', () => {
    const html = buildFareBody(fareCopy({ from: { name: 'A<b>', operator: 'KCI' }, to: { name: 'C&D', operator: 'KCI' } }))
    expect(html).toContain('<h1>Tarif KRL A&lt;b&gt; ke C&amp;D</h1>')
    expect(html).not.toContain('<b>')
  })
})

describe('scanner honeypot', () => {
  it('answers a probe path before the SPA shell, and leaves real paths alone', async () => {
    const { onRequest } = await import('./_middleware')
    const ctx = (path: string) => ({
      request: new Request(`https://commute.shiorilabs.id${path}`),
      next: async () => new Response('shell'),
      env: {},
      waitUntil: () => {}
    }) as unknown as Parameters<typeof onRequest>[0]

    const trap = await onRequest(ctx('/wp-admin'))
    expect(trap.status).toBe(200)
    expect(await trap.text()).toContain('dQw4w9WgXcQ')

    const real = await onRequest(ctx('/settings'))
    expect(await real.text()).toBe('shell')
  })
})
