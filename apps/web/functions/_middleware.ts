import { matchTrap, trapResponse } from '@commute/constants'
import type { CompactGroupedTimetable, FareResult, Hub, Line, LineDetail, OperatorWithLines, Station } from '@commute/schemas'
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
import { formatRupiah } from '../utils/format'
import { timetableDestinations } from '../app/lib/timetable-directions'

/**
 * Pages Function middleware: crawler-facing SEO for the client-rendered SPA.
 *
 * The app is a client-rendered SPA (ssr: false), so every route serves the same
 * index.html shell: a spinner `<body>` plus the static tags from app/root.tsx.
 * Crawlers don't run JS, so:
 *   - Link-preview crawlers (Discord/WhatsApp/…) only ever see generic OG tags.
 *   - Search crawlers (Googlebot/Bingbot) see no indexable body content, so the
 *     deep station/line/hub pages never rank for queries like "jadwal krl".
 *
 * For crawler UAs this middleware serves the normal shell via ctx.next() and,
 * using HTMLRewriter, (1) rewrites the <head> title + description + OG/Twitter
 * tags and (2) appends a lightweight, text-only crawlable block plus JSON-LD to
 * the <body> - all from live API data (already KV-read-through with D1
 * fallback). Humans pass straight through untouched.
 *
 * It also serves /sitemap.xml (built from the API) for every UA.
 */

interface Env {
  API_BASE_URL: string
}

const SITE_ORIGIN = 'https://commute.shiorilabs.id'
// Prerendered per-item cards (see scripts/build-og-images.ts). Station files are
// keyed by station id (OPERATOR-CODE); hubs by slug.
const stationOgImage = (id: string) => `${SITE_ORIGIN}/img/og/stations/${id}.png`
const hubOgImage = (slug: string) => `${SITE_ORIGIN}/img/og/hubs/${slug}.png`
// Line files are keyed OPERATOR-LINECODE (e.g. KCI-C).
const lineOgImage = (operator: string, lineCode: string) => `${SITE_ORIGIN}/img/og/lines/${operator}-${lineCode}.png`
const DEFAULT_OG_IMAGE = `${SITE_ORIGIN}/img/og-image.png`
// Fare cards can't be prerendered (arbitrary station pairs); the commute-og
// worker generates them on demand from the two full station ids.
const OG_WORKER_ORIGIN = 'https://og.commute.shiorilabs.id'
const fareOgImage = (from: string, to: string) => `${OG_WORKER_ORIGIN}/fare/${encodeURIComponent(from)}/${encodeURIComponent(to)}`

// Lowercased substrings matched against the User-Agent of known crawlers (link
// previews, search engines, AI assistants). Humans never match, so they skip the API
// subrequest entirely.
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
  // AI assistants: search, page opened for a user, and training. None run JS.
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

// Per-operator vocabulary ("KRL", "Stasiun", ...) and the page titles live in
// app/lib/page-titles.ts, shared with the app: Google indexes the title the SPA
// sets after rendering, so the two must say the same thing.

interface OgData {
  title: string
  description: string
  image: string
  // Optional extra HTML injected into <body> for search crawlers: an <h1> +
  // text content + JSON-LD. Absent for link-preview-only pages.
  bodyHtml?: string
  /** Component embed JSON, sent to Discord only. */
  discordEmbed?: string
}

/*
 * Response subsets, derived from @commute/schemas rather than hand-declared.
 *
 * Only the fields this file renders are picked — a crawler needs a name and a
 * line list, not amenities or coordinates — but `Pick` ties them to the real
 * definitions, so a reshape that drops or renames one breaks the build here.
 * Hand-copied shapes did not: this file silently read `station.lines.map(l =>
 * l.name)` for a while after `lines` became a string array.
 *
 * The imports are type-only, so nothing is added to the bundle. (Wrangler
 * resolves them fine; an older comment here claimed a Pages Function could not
 * import from the workspace, which is no longer true.)
 */
type APILine = Pick<Line, 'name' | 'lineCode' | 'colorCode' | 'searchable'>

/** `officialName` is the operator's own spelling; kept as a search/SEO alias. */
type APIStation = Pick<Station, 'id' | 'name' | 'lines' | 'officialName' | 'searchable'>

type APIHub = Pick<Hub, 'name' | 'heroImage' | 'kind'> & {
  members: APIStation[]
}

/*
 * A `directional` hub is one TransJakarta halte split by direction, so its
 * copy talks about buses and a halte, never "stasiun terintegrasi" (crossing
 * sides needs a tap-out).
 */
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

/*
 * `KCI:C` -> `C`. Grouped timetables carry line keys; resolving them to full
 * names would mean fetching /operators on every crawl, and the bare code reads
 * fine in a heading a crawler consumes.
 */
function lineLabel(key: string): string {
  return key.split(':')[1] ?? key
}

/* The `?compact=1` grouped timetable. */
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

// Minimal HTML-escaping for text interpolated into injected markup. HTMLRewriter
// escapes attribute values (AttrSetter) and title text (TextSetter) for us, but
// bodyHtml is appended as raw HTML so it must be escaped here.
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// The compact timetable returns each departure as minutes since local midnight
// (e.g. 327 -> "05:27") for the crawlable markup and JSON-LD.
function departureTime(minute: number): string {
  const hours = Math.floor(minute / 60)
  const minutes = minute % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

// Build the crawlable body block + JSON-LD for a station. Kept text-only and
// visually hidden so it never affects the human SPA (which hydrates over it).
function buildStationBody(
  station: APIStation,
  operator: string,
  code: string,
  timetable: GroupedLineTimetable[] | null,
  // The full timetable page: every departure, under its own heading and URL.
  full = false
): string {
  const name = station.name
  const vocab = vocabFor(operator)
  // `lines` are operator-qualified keys (`KCI:C`); the bare code is what a
  // crawler needs, and resolving names would mean an extra /operators fetch.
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

/*
 * /fare copy, generic or for one station pair.
 *
 * People search "tarif KRL" far more than "Commuter Line", but both appear in
 * queries, so the generic copy carries "KRL Commuter Line". Without either in
 * the description Google built the snippet from the picker's UI text instead
 * ("DariPilih stasiun. KeTARawa Buaya..."). The generic title and description
 * come from page-titles.ts, shared with the app's meta(), which is what Google
 * indexes after rendering.
 *
 * A pair names its mode only when both ends share one ("Tarif KRL Bogor ke
 * Tebet"); a KRL-to-MRT pair has no single mode word that fits.
 */
interface FarePairEnd {
  name: string
  operator: string
}
interface FarePrice {
  /** What the rider boards, in order: ["KRL", "MRT"]. */
  modes: string[]
  peak: number
  offPeak: number
  legs?: FareResult['legs']
}
export function fareCopy(pair?: { from: FarePairEnd, to: FarePairEnd, price?: FarePrice | null }) {
  if (!pair) {
    return {
      title: FARE_PAGE_TITLE,
      heading: 'Cek Tarif KRL Commuter Line, MRT, LRT, dan TransJakarta',
      description: FARE_PAGE_DESCRIPTION,
      answer: null
    }
  }
  const { from, to, price } = pair
  const only = price?.modes.length === 1
    ? price.modes[0]
    : from.operator === to.operator ? vocabFor(from.operator).mode : null
  const mode = only ? `${only} ` : ''
  const copy = {
    title: `Cek Tarif ${mode}${from.name} ke ${to.name} - Commute`,
    heading: `Tarif ${mode}${from.name} ke ${to.name}`,
    description: `Cek tarif ${mode}dari ${from.name} ke ${to.name} kagak pake ribet, biar pas tap out kagak pake drama saldo kurang`,
    answer: null
  }
  if (!price) return copy

  const varies = price.peak !== price.offPeak
  const amount = varies
    ? `${formatRupiah(price.peak)} pas jam sibuk dan ${formatRupiah(price.offPeak)} di luar jam sibuk`
    : formatRupiah(price.peak)
  return {
    ...copy,
    description: `Tarif ${mode}dari ${from.name} ke ${to.name} ${amount}, jadi pas tap out kagak pake drama saldo kurang`,
    answer: `Tarif dari ${from.name} ke ${to.name} naik ${listModes(price.modes)}: ${amount}, sekali jalan pake kartu uang elektronik.`
      + (varies ? ' Jam sibuk LRT Jabodebek itu hari kerja jam 06.00-09.00 dan 16.00-20.00.' : '')
  }
}

const listModes = (modes: string[]) => modes.length > 1
  ? `${modes.slice(0, -1).join(', ')} lalu ${modes.at(-1)}`
  : modes.join('')

// An ordinary Tuesday, so the answer never depends on when a bot came by. Only
// LRT Jabodebek's fare cap reads the clock.
const PEAK_AT = '2026-12-08T08:00:00+07:00'
const OFF_PEAK_AT = '2026-12-08T12:00:00+07:00'

async function lookUpPrice(base: string, fromId: string, toId: string): Promise<FarePrice | null> {
  const [peak, offPeak] = await Promise.all([PEAK_AT, OFF_PEAK_AT].map(at =>
    fetchJson<FareResult>(`${base}/fares/${encodeURIComponent(fromId)}/${encodeURIComponent(toId)}?at=${encodeURIComponent(at)}`)
  ))
  if (peak?.totalFare == null || offPeak?.totalFare == null) return null
  const modes = peak.legs.flatMap(leg => leg.type === 'RIDE'
    ? [leg.line === 'KCI:A' ? 'KA Bandara' : vocabFor(leg.operator).mode]
    : [])
  // Walking distance: "Rp0" would read as a free train.
  if (modes.length === 0) return null
  return {
    modes: modes.filter((mode, i) => mode !== modes[i - 1]),
    peak: peak.totalFare,
    offPeak: offPeak.totalFare,
    legs: peak.legs
  }
}

// Crawlable body for /fare. Without it the only text a crawler finds is the
// station picker's UI, which is what ended up as the search snippet.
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
    // `<` escaped so a name can never close the script element early.
    + `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>`
  )
}

async function resolveOg(pathname: string, searchParams: URLSearchParams, env: Env): Promise<OgData | null> {
  // NOTE: the homepage "/" is intentionally not handled here. Under the current
  // deploy the static index.html shadows this middleware for "/", so a "/" case
  // would never run. Station/line/hub/fare paths have no shadowing asset and are
  // handled normally below. See the sitemap for how "/" is still discoverable.

  // Static pages need no API lookup - resolve before the API_BASE_URL guard.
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
        lookUpPrice(base, fromId, toId),
        fetchJson<OperatorWithLines[]>(`${base}/operators`)
      ])

      if (fromStation && toStation) {
        const copy = fareCopy({
          from: { name: fromStation.name, operator: fromOp },
          to: { name: toStation.name, operator: toOp },
          price
        })
        const lineNames = Object.fromEntries((operators ?? []).flatMap(operator =>
          operator.lines.map(line => [`${operator.code}:${line.lineCode}`, line.name])
        ))
        return {
          title: copy.title,
          description: copy.description,
          image: fareOgImage(fromId, toId),
          bodyHtml: buildFareBody(copy),
          discordEmbed: price?.legs && fareEmbed({
            from: { name: fromStation.name, url: `${SITE_ORIGIN}/stations/${encodeURIComponent(fromOp)}/${encodeURIComponent(fromCode)}` },
            to: { name: toStation.name },
            fareUrl: `${SITE_ORIGIN}${canonicalPath(pathname, searchParams.toString())}`,
            peak: price.peak,
            offPeak: price.offPeak,
            legs: price.legs,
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

/*
 * Whether an item is worth putting in front of a crawler.
 *
 * Routing-only items — TJ feeder stops, and the feeder lines they sit on —
 * carry `searchable: false`. Their pages resolve to nothing, so the SPA shell
 * answers under a 200 with its generic title; because that shell is identical
 * for every such path, a batch of them reads to Google as one page duplicated
 * many times rather than as many missing pages. Sixty-eight TJ lines were
 * indexed exactly that way.
 *
 * `=== false` rather than a truthiness check, because the flag is optional on
 * Line: producers that trim it (SearchableLine) leave it undefined, and reading
 * absent as unsearchable would drop those from the sitemap entirely. Stations
 * always carry it.
 */
export function isCrawlablePage(item: { searchable?: boolean }): boolean {
  return item.searchable !== false
}

/*
 * The sitemap's URL list, given already-fetched API data.
 *
 * Split from the fetching so the selection rules are testable without a
 * network: `stationLists` is positional, one entry per operator.
 */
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
      // station.id is OPERATOR-CODE; the route path is /stations/:operator/:code.
      // TJ halte codes contain hyphens, so only the first segment is dropped.
      const code = station.id.split('-').slice(1).join('-')
      urls.add(`${SITE_ORIGIN}/stations/${op.code}/${code}`)
      // TransJakarta runs on headways, and a station no line serves has an empty timetable.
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

// Build /sitemap.xml from live API data: core pages + every crawlable station,
// line, and hub. Cached in the Cloudflare edge cache since it fans out to
// several API calls and rarely changes.
async function buildSitemap(env: Env): Promise<string> {
  const base = env.API_BASE_URL

  let urls: string[] = sitemapUrls([], [], [])
  if (base) {
    const operators = await fetchJson<APIOperator[]>(`${base}/operators`) ?? []
    // Stations per operator + lines from the operator payload + hubs, fetched in parallel.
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

/*
 * Build output that must never be answered by the SPA fallback.
 *
 * `not_found_handling = "single-page-application"` turns a 404 for a missing
 * /assets/<hash>.js into a 200 text/html. On its own that only breaks the one
 * request — but public/_headers stamps /assets/* with
 * `max-age=2592000, immutable`, so Cloudflare's edge caches that HTML under a
 * JS URL for thirty days. Every later visitor to the same edge node then gets
 * HTML for a module, fails the strict MIME check, and the app never hydrates.
 *
 * That is not hypothetical: it happened to /assets/manifest-f354457b.js during
 * a deploy, when the shell went live a moment before its assets did. A request
 * landed in that window, the fallback answered, and the poisoned entry outlived
 * the deploy that caused it. Purging the cache was the only way out.
 *
 * The window is inherent to deploying — assets and the shell referencing them
 * cannot go live atomically — so the fix is to make the fallback uncacheable
 * for these paths rather than to try to close it.
 */
// Exported for app/lib/asset-fallback-guard.test.ts. Pages Functions have no
// test runner of their own here, and these two predicates are the whole
// decision — worth pinning even though the handler around them isn't covered.
export const HASHED_ASSET_PATH = /^\/assets\/.+\.(?:js|mjs|css|json|map)$/
export const HTML_CONTENT_TYPE = /^\s*text\/html/i

/** True when `next()` answered a hashed-asset request with the SPA fallback. */
export function isFallbackForAsset(pathname: string, contentType: string | null): boolean {
  return HASHED_ASSET_PATH.test(pathname) && HTML_CONTENT_TYPE.test(contentType ?? '')
}

// Exported for functions/_middleware.test.ts, same reasoning as above: the
// handler itself needs caches.default/HTMLRewriter (wrangler pages dev only),
// but the cache key and TTL it picks are plain functions worth pinning.

/** caches.default key for a crawler page's looked-up data, namespaced so it can never collide with a shell cached under the same URL. */
export function crawlerOgCacheKey(pathname: string, search: string): Request {
  return new Request(`${SITE_ORIGIN}/__crawler-data${pathname}${search}`)
}

/** Edge-cache TTL (seconds) for a crawler page, mirroring the API's own freshness classes (middleware/cache-control.ts MAX_AGE). */
export function crawlerOgMaxAge(pathname: string): number {
  return pathname === '/fare' ? 600 : 3600
}

/*
 * A 404 with `no-store`, in place of the SPA fallback's cacheable 200 HTML.
 *
 * 404 rather than a 5xx because the asset genuinely is not there, and it is
 * what the browser's module loader and the service worker's own
 * `isSpaFallbackPoison` check already expect. `no-store` is the load-bearing
 * part: it keeps this response out of the edge cache and the browser's, so the
 * next request after the deploy settles gets the real file.
 */
function assetNotFound(): Response {
  return new Response('', {
    status: 404,
    headers: {
      'cache-control': 'no-store, must-revalidate',
      'content-type': 'text/plain; charset=utf-8'
    }
  })
}

// Overwrite the `content` attribute of a matched <meta> element.
class AttrSetter {
  constructor(private readonly value: string) {}
  element(element: Element) {
    element.setAttribute('content', this.value)
  }
}

// Replace the text content of a matched element (e.g. <title>). `text: false`
// keeps the value plain text so names with & or < can't break markup.
class TextSetter {
  constructor(private readonly value: string) {}
  element(element: Element) {
    element.setInnerContent(this.value, { html: false })
  }
}

// Append raw HTML inside a matched element (used to inject crawlable body content).
class HtmlAppender {
  constructor(private readonly html: string) {}
  element(element: Element) {
    element.append(this.html, { html: true })
  }
}

export const onRequest: PagesFunction<Env> = async (ctx) => {
  const { request, next, env } = ctx
  const url = new URL(request.url)

  // Ahead of everything else: a content-hashed asset must never be answered
  // with the SPA fallback's cacheable HTML. Only the response is inspected, so
  // a real asset costs one comparison and is passed through untouched.
  if (HASHED_ASSET_PATH.test(url.pathname)) {
    const res = await next()
    return isFallbackForAsset(url.pathname, res.headers.get('content-type'))
      ? assetNotFound()
      : res
  }

  // Scanner probes get a fake page and a rickroll, never the SPA shell.
  const trap = matchTrap(url.pathname)
  if (trap) return trapResponse(trap, request.method)

  // Sitemap is served for every UA, built from the API and edge-cached.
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

  // Fast path: humans and non-crawlers get the untouched SPA shell.
  if (!isCrawler(request.headers.get('user-agent'))) {
    return next()
  }

  /*
   * What a page looks up is edge-cached, keyed on the URL. Without this, every
   * crawl of the same station/line/hub/fare page re-runs resolveOg()'s fetch()es
   * into the API worker, which was the actual source of a KV read spike (the API
   * has no cache ahead of its own KV reads).
   *
   * The looked-up data only, never the finished HTML: that names the build's
   * hashed assets, so for an hour after a deploy crawlers got a page whose
   * scripts were gone, stuck on the boot splash.
   */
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

  // Not a handled path, or the lookup failed - serve the defaults.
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

  // `<` escaped so a name can never close the script element early.
  if (og.discordEmbed && request.headers.get('user-agent')?.toLowerCase().includes('discordbot')) {
    const json = og.discordEmbed.replace(/</g, '\\u003c')
    rewriter = rewriter.on('head', new HtmlAppender(`<script id="discord:component-embed" type="application/json">${json}</script>`))
  }

  // The shell's own ETag says nothing about what was written into it.
  const rewritten = new Response(rewriter.transform(res).body, res)
  rewritten.headers.delete('etag')
  return rewritten
}
