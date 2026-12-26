import { matchTrap, securityTxtResponse, trapResponse } from '@commute/constants'
import type { CompactGroupedTimetable, Hub, Line, LineDetail, OperatorWithLines, Station } from '@commute/schemas'
import {
  FARE_PAGE_DESCRIPTION,
  FARE_PAGE_TITLE,
  MAP_PAGE_DESCRIPTION,
  MAP_PAGE_TITLE,
  hubHeading,
  hubPageDescription,
  hubPageTitle,
  linePageDescription,
  linePageTitle,
  stationPageDescription,
  stationPageTitle,
  timetablePageDescription,
  timetablePageTitle,
  vocabFor
} from '../app/lib/page-titles'
import { canonicalPath } from '../app/lib/canonical'
import { fareEmbed } from '../app/lib/discord-embed'
import { fetchSharedFare, modesOf, sharedFareParams, type SharedFare } from '../app/lib/shared-fare'
import { formatRupiah } from '../utils/format'
import { timetableDestinations } from '../app/lib/timetable-directions'

// SEO for the client-rendered app. Crawlers get the shell with real tags, a text block and JSON-LD
// from the API; people get it untouched. Also serves /sitemap.xml.

interface Env {
  API_BASE_URL: string
}

const SITE_ORIGIN = 'https://commute.shiorilabs.id'
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/img/og-image.png`
/** apps/opengraph draws these. */
const OG_WORKER_ORIGIN = 'https://og.commute.shiorilabs.id'
const stationOgImage = (id: string) => `${OG_WORKER_ORIGIN}/station/${encodeURIComponent(id)}?v=1`
const hubOgImage = (slug: string) => `${OG_WORKER_ORIGIN}/hub/${encodeURIComponent(slug)}?v=1`
const lineOgImage = (operator: string, lineCode: string) => `${OG_WORKER_ORIGIN}/line/${encodeURIComponent(operator)}/${encodeURIComponent(lineCode)}?v=1`
/** Raise `v` when the design changes; chat apps cache it. */
const fareOgImage = (from: string, to: string, search: URLSearchParams) =>
  `${OG_WORKER_ORIGIN}/fare/${encodeURIComponent(from)}/${encodeURIComponent(to)}?${new URLSearchParams([['v', '3'], ...sharedFareParams(search)])}`

/** In lowercase. People never match. Label new bots in @commute/constants' ua-class.ts too. */
const CRAWLER_UA = [
  'facebookexternalhit',
  'twitterbot',
  'slackbot',
  'discordbot',
  'whatsapp',
  'telegrambot',
  'googlebot',
  'bingbot',
  'linkedinbot',
  'pinterest',
  'redditbot',
  'embedly',
  'skypeuripreview',
  'applebot',
  'yandex',
  'duckduckbot',
  'baiduspider',
  // AI assistants. None run JS.
  'oai-searchbot',
  'chatgpt-user',
  'gptbot',
  'claude-searchbot',
  'claude-user',
  'claudebot',
  'perplexitybot',
  'perplexity-user',
  'meta-externalagent',
  'meta-externalfetcher'
]

// Titles are in app/lib/page-titles.ts, since Google indexes the app's title.

interface OgData {
  title: string
  description: string
  image: string
  /** An <h1>, text and JSON-LD for search crawlers. Absent for link previews. */
  bodyHtml?: string
  /** For Discord only. */
  discordEmbed?: string | null
}

/** Picked from @commute/schemas, so a changed field breaks the build. Import types only. */
type APILine = Pick<Line, 'name' | 'lineCode' | 'colorCode' | 'searchable'>

/** `officialName` is a search alias. */
type APIStation = Pick<Station, 'id' | 'name' | 'lines' | 'officialName' | 'searchable'>

type APIHub = Pick<Hub, 'name' | 'heroImage' | 'kind'> & {
  members: APIStation[]
}

/** A `directional` hub is a halte, never "stasiun terintegrasi". */
export function hubCopy(hub: Pick<APIHub, 'name' | 'kind'>, memberNames: string) {
  if (hub.kind === 'directional') {
    return {
      heading: hubHeading(hub.name, hub.kind),
      intro: `Halte ${hub.name}, dua arah dalam satu tempat.`,
      membersHeading: 'Sisi halte',
      schemaType: 'BusStation',
      description: hubPageDescription(hub.name, hub.kind, memberNames)
    }
  }
  return {
    heading: hubHeading(hub.name, hub.kind),
    intro: `Stasiun terintegrasi ${hub.name} di Jabodetabek.`,
    membersHeading: 'Stasiun terhubung',
    schemaType: 'TrainStation',
    description: hubPageDescription(hub.name, hub.kind, memberNames)
  }
}

type APILineDetail = Pick<LineDetail, 'operator' | 'line'> & {
  segments: { stations: { name?: string }[] }[]
}

/** `KCI:C` to `C`. Names would need another request. */
function lineLabel(key: string): string {
  return key.split(':')[1] ?? key
}

/** From `?compact=1`. */
type GroupedLineTimetable = Pick<CompactGroupedTimetable, 'line'> & {
  timetable: {
    label: string[]
    destinations: Pick<
      CompactGroupedTimetable['timetable'][number]['destinations'][number],
      'boundFor' | 'via' | 'schedules'
    >[]
  }[]
}

type APIOperator = Pick<OperatorWithLines, 'code' | 'name'> & { lines: APILine[] }

interface APIResponse<T> {
  status: number
  data?: T
  error?: { message: string, code: string }
}

function isCrawler(ua: string | null): boolean {
  if (!ua) return false
  const lower = ua.toLowerCase()
  return CRAWLER_UA.some(bot => lower.includes(bot))
}

/** Escape text for bodyHtml, which is added raw. HTMLRewriter escapes the rest. */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** Minutes since midnight to "05:27". */
function departureTime(minute: number): string {
  const hours = Math.floor(minute / 60)
  const minutes = minute % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** The hidden text and JSON-LD for a station. */
function buildStationBody(
  station: APIStation,
  operator: string,
  code: string,
  timetable: GroupedLineTimetable[] | null,
  // For the timetable page: every departure.
  full = false
): string {
  const name = station.name
  const vocab = vocabFor(operator)
  // `KCI:C` to `C`; names would need another request.
  const lineNames = station.lines.map(lineLabel)

  const lineItems = lineNames.map(n => `<li>${esc(n)}</li>`).join('')
  const linesSection = lineItems
    ? `<h2>Lin yang melayani ${vocab.stop} ${esc(name)}</h2><ul>${lineItems}</ul>`
    : ''

  let departuresSection = ''
  const scheduleLd: Record<string, unknown>[] = []
  if (timetable && timetable.length > 0) {
    const blocks: string[] = []
    for (const line of timetable) {
      const rows: string[] = []
      for (const group of line.timetable) {
        for (const dest of group.destinations) {
          const times = dest.schedules
            .map(s => departureTime(s[1]))
            .filter(Boolean)
          if (times.length === 0) continue
          const via = dest.via ? ` (via ${esc(dest.via)})` : ''
          rows.push(
            `<li>Arah ${esc(dest.boundFor)}${via}: ${esc((full ? times : times.slice(0, 8)).join(', '))}</li>`
          )
          for (const t of times.slice(0, 4)) {
            scheduleLd.push({
              '@type': 'Schedule',
              'scheduleTimezone': 'Asia/Jakarta',
              'name': `${lineLabel(line.line)} → ${dest.boundFor}`,
              'departureTime': t
            })
          }
        }
      }
      if (rows.length > 0) {
        blocks.push(`<h3>${esc(lineLabel(line.line))}</h3><ul>${rows.join('')}</ul>`)
      }
    }
    if (blocks.length > 0) {
      departuresSection = `<h2>${full ? 'Jam keberangkatan' : 'Jadwal keberangkatan berikutnya'}</h2>${blocks.join('')}`
    }
  }

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': operator === 'TJ' ? 'BusStation' : 'TrainStation',
    'name': `${vocab.stop} ${name}`,
    'identifier': `${operator}-${code}`,
    'url': `${SITE_ORIGIN}/stations/${operator}/${code}${full ? '/timetable' : ''}`,
    'address': { '@type': 'PostalAddress', 'addressRegion': 'Jabodetabek', 'addressCountry': 'ID' },
    ...(scheduleLd.length > 0 ? { event: scheduleLd } : {})
  }

  return (
    `<section aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">`
    + `<h1>Jadwal ${full ? 'Lengkap ' : ''}${vocab.mode} ${vocab.stop} ${esc(name)} (${esc(code)})</h1>`
    + `<p>Lihat jadwal dan jam keberangkatan ${vocab.vehicle} di ${vocab.stop} ${esc(name)} kagak pake ribet dan gratis di Commute.</p>`
    + linesSection
    + departuresSection
    + `</section>`
    + `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`
  )
}

function buildLineBody(detail: APILineDetail, stationCount: number): string {
  const stationNames: string[] = []
  for (const seg of detail.segments) {
    for (const s of seg.stations) {
      const n = s.name
      if (n) stationNames.push(n)
    }
  }
  const items = stationNames.map(n => `<li>${esc(n)}</li>`).join('')
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    'name': `Rute ${detail.line.name}`,
    'numberOfItems': stationCount,
    'itemListElement': stationNames.map((n, i) => ({
      '@type': 'ListItem',
      'position': i + 1,
      'name': `Stasiun ${n}`
    }))
  }
  return (
    `<section aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">`
    + `<h1>Jadwal ${esc(detail.line.name)}</h1>`
    + `<p>Rute, ${stationCount} stasiun, dan jam keberangkatan ${esc(detail.line.name)} (${esc(detail.operator.name)}).</p>`
    + (items ? `<h2>Stasiun yang dilalui</h2><ul>${items}</ul>` : '')
    + `</section>`
    + `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`
  )
}

function buildHubBody(hub: APIHub, slug: string, memberNames: string): string {
  const copy = hubCopy(hub, memberNames)
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': copy.schemaType,
    'name': hub.name,
    'url': `${SITE_ORIGIN}/hubs/${slug}`,
    'description': memberNames
      ? `${hub.kind === 'directional' ? 'Dua arah' : 'Stasiun terintegrasi'}: ${memberNames}`
      : undefined
  }
  const items = hub.members
    .map(m => m.name)
    .filter(Boolean)
    .map(n => `<li>${esc(n)}</li>`)
    .join('')
  return (
    `<section aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">`
    + `<h1>${esc(copy.heading)}</h1>`
    + `<p>${esc(copy.intro)}</p>`
    + (items ? `<h2>${esc(copy.membersHeading)}</h2><ul>${items}</ul>` : '')
    + `</section>`
    + `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`
  )
}

/**
 * /fare's copy, for all or one pair. Keep both "KRL" and "Commuter Line". Name the mode only when
 * both ends share it. The generic part is in page-titles.ts.
 */
interface FarePairEnd {
  name: string
  operator: string
}
const PAID_WITH: Record<string, string> = {
  JAKLINGKO: 'tarif integrasi JakLingko',
  QRIS_TAP: 'QRIS Tap'
}
export function fareCopy(pair?: { from: FarePairEnd, to: FarePairEnd, price?: SharedFare | null, paymentMethod?: string | null }) {
  if (!pair) {
    return {
      title: FARE_PAGE_TITLE,
      heading: 'Cek Tarif KRL Commuter Line, MRT, LRT, dan TransJakarta',
      description: FARE_PAGE_DESCRIPTION,
      answer: null
    }
  }
  const { from, to, price, paymentMethod } = pair
  const modes = modesOf(price?.rides ?? [])
  const only = modes.length === 1
    ? modes[0]
    : from.operator === to.operator ? vocabFor(from.operator).mode : null
  const mode = only ? `${only} ` : ''
  const copy = {
    title: `Cek Tarif ${mode}${from.name} ke ${to.name} - Commute`,
    heading: `Tarif ${mode}${from.name} ke ${to.name}`,
    description: `Cek tarif ${mode}dari ${from.name} ke ${to.name} kagak pake ribet, biar pas tap out kagak pake drama saldo kurang`,
    answer: null
  }
  if (!price) return copy
  if (price.fare === 0) {
    return {
      ...copy,
      description: `Naik ${listModes(modes)} dari ${from.name} ke ${to.name} gratis, jadi kagak pake drama saldo kurang`,
      answer: `Tarif dari ${from.name} ke ${to.name} naik ${listModes(modes)}: gratis.`
    }
  }

  const amount = price.peakFare === null
    ? formatRupiah(price.fare)
    : `${formatRupiah(price.peakFare)} pas jam sibuk dan ${formatRupiah(price.fare)} di luar jam sibuk`
  return {
    ...copy,
    description: `Tarif ${mode}dari ${from.name} ke ${to.name} ${amount}, jadi pas tap out kagak pake drama saldo kurang`,
    answer: `Tarif dari ${from.name} ke ${to.name} naik ${listModes(modes)}: ${amount}, sekali jalan pake ${PAID_WITH[paymentMethod ?? ''] ?? 'kartu uang elektronik'}.`
      + (price.peakFare === null ? '' : ' Jam sibuk LRT Jabodebek itu hari kerja jam 06.00-09.00 dan 16.00-20.00.')
  }
}

const listModes = (modes: string[]) => modes.length > 1
  ? `${modes.slice(0, -1).join(', ')} lalu ${modes.at(-1)}`
  : modes.join('')

/** Without it, Google quotes the station picker. */
export function buildFareBody(copy: ReturnType<typeof fareCopy>): string {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    'name': 'Commute',
    'url': `${SITE_ORIGIN}/fare`,
    'applicationCategory': 'TravelApplication',
    'operatingSystem': 'Web',
    'inLanguage': 'id',
    'description': copy.description,
    'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'IDR' }
  }
  return (
    `<section aria-hidden="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);">`
    + `<h1>${esc(copy.heading)}</h1>`
    + `<p>${esc(copy.answer ?? copy.description)}</p>`
    + `<p>Hitung tarif antarstasiun KRL Commuter Line Jabodetabek, MRT Jakarta, LRT Jakarta, LRT Jabodebek, dan TransJakarta. Cek dulu saldo kartu cukup sebelum tap in. Gratis di Commute.</p>`
    + `</section>`
    // Escape `<`, or a name could close the script.
    + `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`
  )
}

async function resolveOg(pathname: string, searchParams: URLSearchParams, env: Env): Promise<OgData | null> {
  // "/" never gets here; index.html answers it.

  // No API needed.
  if (pathname === '/map') {
    return {
      title: MAP_PAGE_TITLE,
      description: MAP_PAGE_DESCRIPTION,
      image: `${SITE_ORIGIN}/img/og-map.png`
    }
  }

  const base = env.API_BASE_URL
  if (!base) return null

  if (pathname === '/fare') {
    const fromId = searchParams.get('from')
    const toId = searchParams.get('to')

    if (fromId && toId) {
      const [fromOp, fromCode] = fromId.split('-')
      const [toOp, toCode] = toId.split('-')

      const [fromStation, toStation, price, operators] = await Promise.all([
        fetchJson<APIStation>(`${base}/stations/${encodeURIComponent(fromOp)}/${encodeURIComponent(fromCode)}`),
        fetchJson<APIStation>(`${base}/stations/${encodeURIComponent(toOp)}/${encodeURIComponent(toCode)}`),
        fetchSharedFare(base, fromId, toId, searchParams),
        fetchJson<OperatorWithLines[]>(`${base}/operators`)
      ])

      if (fromStation && toStation) {
        const copy = fareCopy({
          from: { name: fromStation.name, operator: fromOp },
          to: { name: toStation.name, operator: toOp },
          price,
          paymentMethod: searchParams.get('paymentMethod')
        })
        const lineNames = Object.fromEntries((operators ?? []).flatMap(operator =>
          operator.lines.map(line => [`${operator.code}:${line.lineCode}`, line.name])
        ))
        return {
          title: copy.title,
          description: copy.description,
          image: fareOgImage(fromId, toId, searchParams),
          bodyHtml: buildFareBody(copy),
          discordEmbed: price && fareEmbed({
            from: { name: fromStation.name, url: `${SITE_ORIGIN}/stations/${encodeURIComponent(fromOp)}/${encodeURIComponent(fromCode)}` },
            to: { name: toStation.name },
            fareUrl: `${SITE_ORIGIN}${pathname}?${searchParams}`,
            price,
            lineNames
          })
        }
      }
    }

    const copy = fareCopy()
    return {
      title: copy.title,
      description: copy.description,
      image: DEFAULT_OG_IMAGE,
      bodyHtml: buildFareBody(copy)
    }
  }

  const hubMatch = pathname.match(/^\/hubs\/([^/]+)$/)
  if (hubMatch) {
    const slug = decodeURIComponent(hubMatch[1])
    const hub = await fetchJson<APIHub>(`${base}/hubs/${encodeURIComponent(slug)}`)
    if (!hub) return null
    const memberNames = hub.members
      .map(m => m.name)
      .filter(Boolean)
      .join(', ')
    const copy = hubCopy(hub, memberNames)
    return {
      title: hubPageTitle(hub.name, hub.kind),
      description: copy.description,
      image: hub.heroImage || hubOgImage(slug),
      bodyHtml: buildHubBody(hub, slug, memberNames)
    }
  }

  const lineMatch = pathname.match(/^\/lines\/([^/]+)\/([^/]+)$/)
  if (lineMatch) {
    const operator = decodeURIComponent(lineMatch[1])
    const lineCode = decodeURIComponent(lineMatch[2])
    const detail = await fetchJson<APILineDetail>(
      `${base}/lines/${encodeURIComponent(operator)}/${encodeURIComponent(lineCode)}`
    )
    if (!detail) return null
    const stationCount = detail.segments.reduce((n, s) => n + s.stations.length, 0)
    return {
      title: linePageTitle(detail.operator.code, detail.line.lineCode, detail.line.name),
      description: linePageDescription(detail.line.name, detail.operator.name, stationCount),
      image: lineOgImage(detail.operator.code, detail.line.lineCode),
      bodyHtml: buildLineBody(detail, stationCount)
    }
  }

  const stationMatch = pathname.match(/^\/stations\/([^/]+)\/([^/]+)(\/timetable)?$/)
  if (stationMatch) {
    const operator = decodeURIComponent(stationMatch[1])
    const code = decodeURIComponent(stationMatch[2])
    const full = !!stationMatch[3]
    const [station, timetable] = await Promise.all([
      fetchJson<APIStation>(`${base}/stations/${encodeURIComponent(operator)}/${encodeURIComponent(code)}`),
      fetchJson<GroupedLineTimetable[]>(`${base}/stations/${encodeURIComponent(operator)}/${encodeURIComponent(code)}/timetable/grouped?compact=1`)
    ])
    if (!station) return null
    const name = station.name
    const destinations = full ? timetableDestinations(timetable ?? [], code) : []
    return {
      title: full ? timetablePageTitle(operator, name, code, destinations) : stationPageTitle(operator, name, code),
      description: full ? timetablePageDescription(operator, name, destinations) : stationPageDescription(operator, name),
      image: stationOgImage(station.id),
      bodyHtml: buildStationBody(station, operator, code, timetable, full)
    }
  }

  return null
}

async function fetchJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const body = await res.json() as APIResponse<T>
    return body.data ?? null
  } catch {
    return null
  }
}

/**
 * Leave out unsearchable pages, or Google sees many copies of one. `=== false`, since the flag is
 * optional.
 */
export function isCrawlablePage(item: { searchable?: boolean }): boolean {
  return item.searchable !== false
}

/** The sitemap's URLs. Apart from fetching, for tests. `stationLists` has one entry per operator. */
export function sitemapUrls(
  operators: APIOperator[],
  stationLists: (APIStation[] | null)[],
  hubs: { slug?: string, name?: string }[]
): string[] {
  const urls = new Set<string>([
    `${SITE_ORIGIN}/`,
    `${SITE_ORIGIN}/search`,
    `${SITE_ORIGIN}/fare`,
    `${SITE_ORIGIN}/map`
  ])

  operators.forEach((op, i) => {
    for (const line of op.lines ?? []) {
      if (!isCrawlablePage(line)) continue
      urls.add(`${SITE_ORIGIN}/lines/${op.code}/${line.lineCode}`)
    }
    for (const station of stationLists[i] ?? []) {
      if (!isCrawlablePage(station)) continue
      // OPERATOR-CODE; TJ codes have hyphens, so drop only the first part.
      const code = station.id.split('-').slice(1).join('-')
      urls.add(`${SITE_ORIGIN}/stations/${op.code}/${code}`)
      // TJ has no timetable, nor does a station without lines.
      if (op.code !== 'TJ' && station.lines.length > 0) {
        urls.add(`${SITE_ORIGIN}/stations/${op.code}/${code}/timetable`)
      }
    }
  })

  for (const hub of hubs) {
    if (hub.slug) urls.add(`${SITE_ORIGIN}/hubs/${encodeURIComponent(hub.slug)}`)
  }

  return [...urls]
}

/** /sitemap.xml from the API, cached at the edge. */
async function buildSitemap(env: Env): Promise<string> {
  const base = env.API_BASE_URL

  let urls: string[] = sitemapUrls([], [], [])
  if (base) {
    const operators = await fetchJson<APIOperator[]>(`${base}/operators`) ?? []
    /** In parallel. */
    const [stationLists, hubs] = await Promise.all([
      Promise.all(
        operators.map(op => fetchJson<APIStation[]>(`${base}/stations/${encodeURIComponent(op.code)}`))
      ),
      fetchJson<{ slug?: string, name?: string }[]>(`${base}/hubs`).then(h => h ?? [])
    ])
    urls = sitemapUrls(operators, stationLists, hubs)
  }

  const body = urls
    .map(u => `  <url><loc>${esc(u)}</loc></url>`)
    .join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`
}

// Never let the SPA fallback answer a missing asset. The edge would cache HTML as JS for 30 days
// and break the app.
/** Exported for app/lib/asset-fallback-guard.test.ts. */
export const HASHED_ASSET_PATH = /^\/assets\/.+\.(?:js|mjs|css|json|map)$/
export const HTML_CONTENT_TYPE = /^\s*text\/html/i

/** True when a missing asset got HTML. */
export function isFallbackForAsset(pathname: string, contentType: string | null): boolean {
  return HASHED_ASSET_PATH.test(pathname) && HTML_CONTENT_TYPE.test(contentType ?? '')
}

// Exported for functions/_middleware.test.ts.

/** The cache key for a crawler page's data. Namespaced, so it never clashes with a shell. */
export function crawlerOgCacheKey(pathname: string, search: string): Request {
  return new Request(`${SITE_ORIGIN}/__crawler-data${pathname}${search}`)
}

/** In seconds. Keep in step with MAX_AGE in the API's middleware/cache-control.ts. */
export function crawlerOgMaxAge(pathname: string): number {
  return pathname === '/fare' ? 600 : 3600
}

/** A 404 that is never cached. `no-store` is what matters. */
function assetNotFound(): Response {
  return new Response('', {
    status: 404,
    headers: {
      'cache-control': 'no-store, must-revalidate',
      'content-type': 'text/plain; charset=utf-8'
    }
  })
}

/** Sets a <meta>'s `content`. */
class AttrSetter {
  constructor(private readonly value: string) {}
  element(element: Element) {
    element.setAttribute('content', this.value)
  }
}

/** Sets an element's text. `text: false` escapes it. */
class TextSetter {
  constructor(private readonly value: string) {}
  element(element: Element) {
    element.setInnerContent(this.value, { html: false })
  }
}

/** Adds raw HTML inside an element. */
class HtmlAppender {
  constructor(private readonly html: string) {}
  element(element: Element) {
    element.append(this.html, { html: true })
  }
}

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, next, env } = ctx
  const url = new URL(request.url)

  // First. Real assets pass straight through.
  if (HASHED_ASSET_PATH.test(url.pathname)) {
    const res = await next()
    return isFallbackForAsset(url.pathname, res.headers.get('content-type'))
      ? assetNotFound()
      : res
  }

  // Scanners get a fake page.
  const trap = matchTrap(url.pathname)
  if (trap) return trapResponse(trap, request.method)

  const securityTxt = securityTxtResponse(url.pathname, request.method)
  if (securityTxt) return securityTxt

  // For everyone.
  if (url.pathname === '/sitemap.xml') {
    const cache = caches.default
    const cacheKey = new Request(`${SITE_ORIGIN}/sitemap.xml`)
    const cached = await cache.match(cacheKey)
    if (cached) return cached
    const xml = await buildSitemap(env)
    const res = new Response(xml, {
      headers: {
        'content-type': 'application/xml; charset=utf-8',
        'cache-control': 'public, max-age=3600'
      }
    })
    ctx.waitUntil(cache.put(cacheKey, res.clone()))
    return res
  }

  // People get the shell as it is.
  if (!isCrawler(request.headers.get('user-agent'))) {
    return next()
  }

  // Cache the data, never the page, which names a build's assets. Without it, every crawl reads KV.
  const ogCache = caches.default
  const ogCacheKey = crawlerOgCacheKey(url.pathname, url.search)
  const cachedOg = await ogCache.match(ogCacheKey)
  const og = cachedOg
    ? await cachedOg.json<OgData>()
    : await resolveOg(url.pathname, url.searchParams, env)
  if (og && !cachedOg) {
    ctx.waitUntil(ogCache.put(ogCacheKey, Response.json(og, {
      headers: { 'cache-control': `public, max-age=${crawlerOgMaxAge(url.pathname)}` }
    })))
  }

  const res = await next()
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.includes('text/html')) return res

  const canonical = `${SITE_ORIGIN}${canonicalPath(url.pathname, url.search)}`
  const head = new HTMLRewriter()
    .on('head', new HtmlAppender(`<link rel="canonical" href="${esc(canonical)}">`))

  // Not ours, or the lookup failed.
  if (!og) return head.transform(res)

  let rewriter = head
    .on('title', new TextSetter(og.title))
    .on('meta[name="description"]', new AttrSetter(og.description))
    .on('meta[property="og:title"]', new AttrSetter(og.title))
    .on('meta[property="og:description"]', new AttrSetter(og.description))
    .on('meta[property="og:image"]', new AttrSetter(og.image))
    .on('meta[property="og:url"]', new AttrSetter(url.href))
    .on('meta[name="twitter:title"]', new AttrSetter(og.title))
    .on('meta[name="twitter:description"]', new AttrSetter(og.description))
    .on('meta[name="twitter:image"]', new AttrSetter(og.image))

  if (og.bodyHtml) {
    rewriter = rewriter.on('body', new HtmlAppender(og.bodyHtml))
  }

  // Escape `<`, or a name could close the script.
  if (og.discordEmbed && request.headers.get('user-agent')?.toLowerCase().includes('discordbot')) {
    const json = og.discordEmbed.replace(/</g, '\\u003c')
    rewriter = rewriter.on('head', new HtmlAppender(`<script id="discord:component-embed" type="application/json">${json}</script>`))
  }

  // The shell's ETag no longer fits.
  const rewritten = new Response(rewriter.transform(res).body, res)
  rewritten.headers.delete('etag')
  return rewritten
}
