import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { renderFareCard, renderLineCard, renderStopCard, type ChainLine } from './render'
import type { OperatorWithLines, Station } from '@commute/schemas'
import { vocabFor } from '../../web/app/lib/page-titles'
import { sortLineKeysForDisplay } from '../../web/app/utils/lines'
import { fetchSharedFare } from '../../web/app/lib/shared-fare'
import { formatFare, formatRupiah } from '../../web/utils/format'

export interface Bindings {
  API_URL: string
  KV: KVNamespace
}

interface StandardResponse<T = unknown> {
  status: number
  data?: T
  error?: {
    message: string
    code: string
  }
}

// Generic branded fallback served whenever we can't render a real fare card.
// Crawlers must always get a valid image, never a 4xx/5xx.
const DEFAULT_OG_IMAGE = 'https://commute.shiorilabs.id/img/og-image.png'

// Full station IDs look like OPERATOR-CODE (e.g. KCI-BOO, MRTJ-BLA). Cheap
// shape guard before hitting the API; real existence is checked by the fares call.
const STATION_ID = /^[A-Z0-9]+-[A-Z0-9-]+$/

const stationPath = (id: string) => {
  const [operator, ...code] = id.split('-')
  return `/stations/${operator}/${code.join('-')}`
}

const app = new Hono<{ Bindings: Bindings }>()

// Same substrings as CRAWLER_UA in apps/web/functions/_middleware.ts / the
// classifier in apps/api/src/middleware/request-log.ts, kept inline rather
// than shared: one route in this worker, not worth a cross-app dependency.
// This worker exists purely to serve OG images to link-preview bots, so which
// bot it is matters more here than almost anywhere else in the system.
const UA_CLASSES: [label: string, needle: string][] = [
  ['facebook', 'facebookexternalhit'],
  ['twitter', 'twitterbot'],
  ['slack', 'slackbot'],
  ['discord', 'discordbot'],
  ['whatsapp', 'whatsapp'],
  ['telegram', 'telegrambot'],
  ['googlebot', 'googlebot'],
  ['bingbot', 'bingbot'],
  ['linkedin', 'linkedinbot'],
  ['pinterest', 'pinterest'],
  ['reddit', 'redditbot'],
  ['embedly', 'embedly'],
  ['skype', 'skypeuripreview'],
  ['applebot', 'applebot'],
  ['yandex', 'yandex']
]

function classifyUa(ua: string | undefined): string {
  if (!ua) return 'none'
  const lower = ua.toLowerCase()
  for (const [label, needle] of UA_CLASSES) {
    if (lower.includes(needle)) return label
  }
  return lower.includes('mozilla/') ? 'browser' : 'other'
}

/*
 * One structured log line per request: path, status, timing, and who sent it.
 * Same reasoning as apps/api/src/middleware/request-log.ts (written after a
 * KV read spike turned out to be crawler traffic hitting a chain with no
 * cache in front of it) - this worker sits downstream of the same crawlers,
 * so it gets the same treatment.
 */
app.use('*', async (c, next) => {
  const start = performance.now()
  await next()
  try {
    const ua = c.req.header('User-Agent')
    const cf = c.req.raw.cf as IncomingRequestCfProperties | undefined
    console.log(JSON.stringify({
      path: c.req.path,
      status: c.res.status,
      ua: ua ?? null,
      uaClass: classifyUa(ua),
      referer: c.req.header('Referer') ?? null,
      colo: cf?.colo ?? null,
      country: cf?.country ?? null,
      ms: Math.round((performance.now() - start) * 100) / 100
    }))
  } catch {
    // Logging must never affect the response.
  }
})

app.use('*', cors({
  origin(origin) {
    if (
      origin === 'http://localhost:3000'
      || origin === 'http://localhost:5173'
      || origin === 'https://commute.shiorilabs.id'
      || origin === 'https://dev.commute.shiorilabs.id'
    ) {
      return origin
    }

    return null
  },
  allowMethods: ['GET', 'POST', 'OPTIONS']
}))

// Short-cache redirect to the generic image. Kept brief so a transient API/render
// outage doesn't get cached for a week.
function fallback(): Response {
  return new Response(null, {
    status: 302,
    headers: {
      'location': DEFAULT_OG_IMAGE,
      'cache-control': 'public, max-age=300'
    }
  })
}

type Ctx = Context<{ Bindings: Bindings }>
type Get = <T>(path: string) => Promise<T | null>

const DAY = 86400

/** Draws once per URL, then serves it from the edge; `draw` returns null when there is nothing to draw. */
async function picture(ctx: Ctx, draw: (get: Get) => Promise<{ png: Uint8Array, maxAge: number } | null>): Promise<Response> {
  const cache = caches.default
  const cacheKey = new Request(ctx.req.url)
  const hit = await cache.match(cacheKey)
  if (hit) return hit

  try {
    const drawn = await draw(async <T>(path: string) => {
      const res = await fetch(new URL(path, ctx.env.API_URL), { headers: { Origin: 'https://commute.shiorilabs.id' } })
      return res.ok ? (await res.json<StandardResponse<T>>()).data ?? null : null
    })
    if (!drawn) return fallback()
    const image = new Response(drawn.png, {
      headers: { 'content-type': 'image/png', 'cache-control': `public, max-age=${drawn.maxAge}` }
    })
    ctx.executionCtx.waitUntil(cache.put(cacheKey, image.clone()))
    return image
  } catch (error) {
    console.error(error)
    return fallback()
  }
}

async function lineResolver(get: Get): Promise<(key: string) => ChainLine> {
  const operators = await get<OperatorWithLines[]>('/operators')
  const colors = new Map((operators ?? []).flatMap(({ code, lines }) => lines.map(line => [`${code}:${line.lineCode}`, line.colorCode])))
  return (key) => {
    const [operator = '', code = ''] = key.split(':')
    // The app's own fallback for a line it doesn't know.
    return { operator, code, color: colors.get(key) ?? '#888888' }
  }
}

app.get('/fare/:from/:to', (ctx) => {
  const { from, to } = ctx.req.param()
  if (!STATION_ID.test(from) || !STATION_ID.test(to) || from === to) return fallback()

  return picture(ctx, async (get) => {
    const [fromStation, toStation, fare, line] = await Promise.all([
      get<Station>(stationPath(from)),
      get<Station>(stationPath(to)),
      fetchSharedFare(ctx.env.API_URL, from, to, new URL(ctx.req.url).searchParams),
      lineResolver(get)
    ])
    if (!fromStation || !toStation) return null
    const png = await renderFareCard({
      from: fromStation.name,
      to: toStation.name,
      chain: (fare?.rides ?? []).map(ride => ride.lines.map(line)),
      price: fare && formatFare(fare.fare),
      detail: fare && fare.peakFare !== null ? `${formatRupiah(fare.peakFare)} pas jam sibuk` : null
    })
    // A day, as the fare can change; minutes when it couldn't be looked up.
    return { png, maxAge: fare ? DAY : 300 }
  })
})

app.get('/station/:id', (ctx) => {
  const id = ctx.req.param('id')
  if (!STATION_ID.test(id)) return fallback()

  return picture(ctx, async (get) => {
    const [station, line] = await Promise.all([get<{ name: string, operator: string | { code: string }, lines: string[] }>(stationPath(id)), lineResolver(get)])
    if (!station) return null
    const operator = id.split('-')[0] ?? ''
    const png = await renderStopCard({
      heading: `Cek Jadwal ${vocabFor(operator).stop}`,
      name: station.name,
      lines: sortLineKeysForDisplay(station.lines, operator).map(line)
    })
    return { png, maxAge: 7 * DAY }
  })
})

app.get('/hub/:slug', ctx => picture(ctx, async (get) => {
  const [hub, line] = await Promise.all([
    get<{ name: string, kind: string, lines: string[] }>(`/hubs/${encodeURIComponent(ctx.req.param('slug'))}`),
    lineResolver(get)
  ])
  if (!hub) return null
  const isBus = (key: string) => key.startsWith('TJ:')
  const png = await renderStopCard({
    heading: `Cek Jadwal ${hub.kind === 'directional' ? 'Halte' : 'Stasiun'}`,
    name: hub.name,
    lines: [...hub.lines.filter(key => !isBus(key)), ...sortLineKeysForDisplay(hub.lines.filter(isBus), 'TJ')].map(line)
  })
  return { png, maxAge: 7 * DAY }
}))

app.get('/line/:operator/:code', ctx => picture(ctx, async (get) => {
  const { operator, code } = ctx.req.param()
  const detail = await get<{ line: { name: string, colorCode: string } }>(`/lines/${encodeURIComponent(operator)}/${encodeURIComponent(code)}`)
  if (!detail) return null
  const png = await renderLineCard({ line: { operator, code, color: detail.line.colorCode }, name: operator === 'APCGK' ? 'Kalayang Soetta' : detail.line.name })
  return { png, maxAge: 7 * DAY }
}))

export default app
