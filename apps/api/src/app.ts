import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { openAPIRouteHandler } from 'hono-openapi'

import stations from './routes/stations'
import hubs from './routes/hubs'
import lines from './routes/lines'
import fares from './routes/fares'
import operatorRoutes from './routes/operators'
import internalRoutes from './routes/internal'
import uploads from './routes/uploads'
import { cacheControl, MAX_AGE, noStoreByDefault } from './middleware/cache-control'
import { rateLimit } from './middleware/rate-limit'
import { requestLog } from './middleware/request-log'
import { observedFlag } from './middleware/observed-flag'
import { honeypot } from './middleware/honeypot'

/**
 * Cloudflare's rate limiting binding. Optional because local `wrangler dev` and
 * the test harness run without the namespace; the middleware fails open when it
 * is absent rather than rejecting everything.
 */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

export interface Bindings {
  DB: D1Database
  KV: KVNamespace
  API_VERSION: string
  KCI_API_TOKEN: string
  RATE_LIMIT_DEFAULT?: RateLimiter
  RATE_LIMIT_FARE?: RateLimiter
  RATE_LIMIT_UPLOAD?: RateLimiter
  TRIP_LOGS: R2Bucket
}

const app = new Hono<{ Bindings: Bindings }>()

// Outermost, so errors, 429s and new routes stay out of the edge cache.
app.use('*', noStoreByDefault())

// Scanner probes (/wp-admin, /.env, ...) get a rickroll before anything costs a read.
app.use('*', honeypot())

/*
 * Ahead of the real work, so its timing covers the whole request including a
 * 429 from rateLimit() below. Edge cache hits never reach it.
 * See middleware/request-log.ts.
 */
app.use('*', requestLog())

/*
 * Open CORS, deliberately. Every mounted route is read-only public data. See
 * docs/api-cors-policy.md for why an allowlist was rejected.
 *
 * This is not access control — routes/sync.ts is unmounted precisely because
 * CORS would not have protected it. Abuse is bounded by
 * rateLimit() below, which is origin-independent.
 *
 * `GET` and `OPTIONS` only. The one mounted write, `POST /uploads/trips`, is
 * anonymous by design and bounded by validation and its own limiter rather than
 * by credentials (see routes/uploads.ts). Leaving POST out of this list is part
 * of that: the native app never preflights, and a third-party page cannot get
 * past the preflight to upload from its visitors' browsers. Any other mutating
 * route must carry its own credentials rather than inherit trust from an
 * origin header a client controls.
 */
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'OPTIONS'],
  // Without this the browser hides Server-Timing from every cross-origin
  // caller, which is all of them. The network panel shows the header arriving
  // and still refuses to surface it.
  exposeHeaders: ['Server-Timing']
}))

/*
 * Caching and the abuse backstop, applied per group so each states its own
 * freshness rather than inheriting one global guess. Order matters: the limiter
 * runs first, so a rejected request never reaches a handler, and a 304 is
 * cheap for the caller precisely because the limiter already let it through.
 *
 * `/stations` carries the topology TTL rather than the timetable one even
 * though timetables hang beneath it — the tighter value is applied on those
 * subpaths below, and a more specific `app.use` wins by running second.
 */
app.use('/stations/*', rateLimit('DEFAULT'), cacheControl(MAX_AGE.TOPOLOGY))
app.use('/stations/:operator/:stationCode/timetable/*', cacheControl(MAX_AGE.TIMETABLE, { dayScoped: true }))
app.use('/stations/:operator/:stationCode/density', cacheControl(MAX_AGE.TOPOLOGY, { dayScoped: true }))
app.use('/hubs/*', rateLimit('DEFAULT'), cacheControl(MAX_AGE.TOPOLOGY))
app.use('/lines/*', rateLimit('DEFAULT'), cacheControl(MAX_AGE.STATIC))
app.use('/operators', rateLimit('DEFAULT'), cacheControl(MAX_AGE.STATIC))
// Private: the answer depends on when it is asked (`at` defaults to now).
app.use('/fares/*', rateLimit('FARE'), cacheControl(MAX_AGE.FARE, { shared: false }))
/*
 * `/_internal` is not public, but it is as reachable as everything else, and
 * `/_internal/trips` runs findRoutes — strictly more work than the findRoute
 * behind `/fares`. It went un-shaped only while nothing linked to it, and it is
 * now what every fare surface in the app calls.
 *
 * The limiter is the weaker half here. Our own front ends are exempt by origin
 * (see EXEMPT_ORIGINS in middleware/rate-limit.ts), and one of them is the
 * TransportForJakarta embed — precisely the surface newly pointed at this
 * endpoint. So the limiter shapes scrapers, and KV spares the search.
 *
 * Private by default: a trip carries departure times resolved for the moment it
 * was asked, so one rider's answer must not be served to the next.
 */
app.use('/_internal/*', rateLimit('FARE'), cacheControl(MAX_AGE.FARE, { shared: false }))
app.use('/_internal/searchables', cacheControl(MAX_AGE.FARE))
/*
 * Headways depend on the hour of day, so the halte page's frequency answer can
 * go stale on an hour boundary rather than on a data change: the FARE lifetime
 * (10 min) instead of /stations' hour, and private. Registered after the broad group so the
 * more specific value wins, the same way timetables get theirs above.
 *
 * `observedFlag` refreshes the kill switch for the two surfaces that read
 * headways (the planner behind /_internal/trips and /_internal/otw, and this endpoint).
 */
app.use('/stations/:operator/:stationCode/headway', observedFlag(), cacheControl(MAX_AGE.FARE, { shared: false }))
app.use('/_internal/trips/*', observedFlag())
app.use('/_internal/otw/*', observedFlag())
/*
 * Compiled into the worker like lines.ts, so it changes only on a deploy: a
 * day at the edge, and the app revalidates with the ETag for a bodyless 304.
 * DEFAULT rather than FARE limiting, since it does no routing work.
 */
app.use('/_internal/track-shapes', rateLimit('DEFAULT'), cacheControl(MAX_AGE.STATIC))
// A write: no cacheControl, and a limiter that ignores the Origin exemption.
app.use('/uploads/*', rateLimit('UPLOAD'))

app.route('stations', stations)
app.route('hubs', hubs)
app.route('lines', lines)
app.route('fares', fares)
app.route('operators', operatorRoutes)

/*
 * routes/sync.ts is NOT mounted.
 *
 * It is operational tooling — re-importing an operator's stations and
 * timetables — and it was reachable by anyone with curl, taking no credentials
 * at all. CORS does nothing here; it restrains browsers, not clients.
 *
 * The handlers stay in the repo because the work they do is still needed. To
 * run a sync, mount it again for as long as it takes, or give it a shared
 * secret first (KCI_API_TOKEN is the pattern already in this worker). Leaving
 * it mounted and unauthenticated was the one option worth ruling out.
 *
 * There are no KV bust routes: an API_VERSION bump is how every cached family
 * is invalidated, and the admin app owns anything finer-grained than that.
 */
// Shaped for commute.shiorilabs.id only — see routes/internal.ts.
app.route('_internal', internalRoutes)
// Anonymous trip-log uploads from the Android app — see routes/uploads.ts.
app.route('uploads', uploads)

/*
 * Exported because a second document is built from it: the internal one, with
 * the `/_internal` routes left in, that Commute's own clients generate their
 * models from (see openapi-internal.ts). That one is written to a file by a
 * script and is never served.
 */
export const documentation = {
  info: {
    /*
     * One brand line: `Commute` is the rider app, `Commute Data Platform` is
     * the site this document is published on, and this is its interface. The
     * shared "Data" is what separates it from the consumer product — plain
     * `Commute API` read like a description rather than a name, and named
     * nothing in a generated client.
     *
     * This is public API surface: it becomes the class or namespace name in
     * every generated client, so changing it later is a breaking change for
     * anyone who has generated against it.
     */
    title: 'Commute Data API',
    version: '1.0.0',
    description: [
      'Data transit Jakarta dan Jabodetabek: stasiun, lin, pumpunan moda, jadwal, dan tarif dari Commuter Line (KCI), MRT Jakarta, LRT Jakarta, LRT Jabodebek, dan TransJakarta.',
      '',
      '### Bentuk response',
      'Semua response dibungkus object yang sama, baik berhasil maupun gagal. `status` mengikuti HTTP status code-nya. Kalau berhasil, yang terisi `data`. Kalau gagal, yang terisi `error`, lengkap dengan `code` yang bisa dibaca program.',
      '',
      '```json',
      '{ "status": 200, "data": { } }',
      '{ "status": 404, "error": { "code": "NOT_FOUND", "message": "Not found" } }',
      '```',
      '',
      '### Identifier',
      'Station ID bentuknya `{operatorCode}-{stationCode}`, misalnya `KCI-AC`. Kode stasiun cuma unik di dalam satu operator, jadi kebanyakan endpoint minta operator dan kodenya terpisah. Khusus buat cek tarif, pakai ID yang lengkap.',
      '',
      '### Autentikasi dan stabilitas',
      'Semua endpoint yang ada di sini tidak butuh autentikasi. Yang tidak didokumentasikan di sini bukan bagian dari API publik, terutama yang ada di bawah `/_internal`. Itu dibuat khusus buat commute.shiorilabs.id dan bisa berubah sewaktu-waktu tanpa pemberitahuan.',
      '',
      '### Lisensi',
      'Datanya pakai [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/): bebas dipakai dan diolah, asal sumbernya tetap dicantumkan dan hasil olahannya dibagi dengan lisensi yang sama. Kode aplikasinya sendiri MIT.',
      '',
      '### Baca versi web-nya',
      'Versi yang lebih enak dibaca ada di [data.commute.shiorilabs.id/docs](https://data.commute.shiorilabs.id/docs).'
    ].join('\n'),
    contact: { name: 'Commute', url: 'https://commute.shiorilabs.id' },
    /*
     * ODbL, not MIT.
     *
     * Strictly, info.license describes the API DESCRIPTION DOCUMENT rather
     * than the data it returns — but the thing a consumer of this API needs
     * to know is what they may do with Jakarta transit data, and that is
     * ODbL: attribute the source, share derived databases alike. The code in
     * this repo stays MIT (see LICENSE.md); the Lisensi section above states
     * both so the distinction is not left to inference.
     */
    license: { name: 'ODbL-1.0', identifier: 'ODbL-1.0' }
  },
  servers: [
    { url: 'https://api.commute.shiorilabs.id', description: 'Production' }
  ],
  // Declared empty on purpose: the documented read endpoints take no
  // credentials. Stating that beats leaving it unsaid.
  security: [],
  tags: [
    { name: 'Stasiun', description: 'Stasiun, jadwalnya, dan transfer antar stasiun.' },
    { name: 'Lin', description: 'Struktur lin, termasuk percabangan dan loop.' },
    { name: 'Pumpunan Moda', description: 'Kompleks interchange yang menggabungkan beberapa stasiun.' },
    { name: 'Tarif', description: 'Tarif dan rute antara dua stasiun.' },
    { name: 'Operator', description: 'Operator transit dan lin yang mereka jalankan.' }
  ]
}

/*
 * Machine-readable description of the public read API.
 *
 * Only the read routes are described. `/_internal` is deliberately absent: it is
 * shaped around one consumer's screen and its response may change without
 * notice. The sync routes are not merely undocumented — they are not mounted at
 * all (see above).
 */
app.get('/openapi.json', cacheControl(MAX_AGE.TOPOLOGY), openAPIRouteHandler(app, {
  documentation,
  excludeStaticFile: true,
  // Mutations and internal endpoints stay out of the published surface.
  // sync is unmounted rather than excluded, and /cache no longer exists, but the
  // patterns stay: they cost nothing and mean remounting or adding such routes
  // cannot silently publish mutating endpoints into the public document.
  exclude: [/^\/sync/, /^\/cache/, /^\/_internal/, /^\/uploads/]
}))

/*
 * There is no /docs route here on purpose.
 *
 * The human-readable reference lives at data.commute.shiorilabs.id/docs, built
 * from this same document at deploy time. It replaced a Scalar page that pulled
 * 3.55 MB of JavaScript from a third-party CDN to render a 45 KB spec; the
 * static version ships ~0.5 KB and needs no CDN at all.
 *
 * This worker still serves /openapi.json, which is what tooling and client
 * generators want.
 */

export default app
