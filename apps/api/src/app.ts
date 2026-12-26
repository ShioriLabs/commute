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
 * Rate limiting binding. Optional: local dev and tests run without it, and the middleware then
 * fails open.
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

// Keep outermost, so errors and 429s stay out of the edge cache.
app.use('*', noStoreByDefault())

// Answer scanner probes before anything costs a read.
app.use('*', honeypot())

// Run early, so timing covers the whole request, 429s included.
app.use('*', requestLog())

// Open CORS: everything here is public. POST stays out on purpose. See docs/api-cors-policy.md.
app.use('*', cors({
  origin: '*',
  allowMethods: ['GET', 'OPTIONS'],
  // Let browsers read Server-Timing cross-origin.
  exposeHeaders: ['Server-Timing']
}))

// Run the limiter first. Register more specific paths later, so they win.
app.use('/stations/*', rateLimit('DEFAULT'), cacheControl(MAX_AGE.TOPOLOGY))
app.use('/stations/:operator/:stationCode/timetable/*', cacheControl(MAX_AGE.TIMETABLE, { dayScoped: true }))
app.use('/stations/:operator/:stationCode/density', cacheControl(MAX_AGE.TOPOLOGY, { dayScoped: true }))
app.use('/hubs/*', rateLimit('DEFAULT'), cacheControl(MAX_AGE.TOPOLOGY))
app.use('/lines/*', rateLimit('DEFAULT'), cacheControl(MAX_AGE.STATIC))
app.use('/operators', rateLimit('DEFAULT'), cacheControl(MAX_AGE.STATIC))
// Private: the answer depends on when it is asked.
app.use('/fares/*', rateLimit('FARE'), cacheControl(MAX_AGE.FARE, { shared: false }))
// Private: trips carry times resolved for one moment. The limiter only catches scrapers; our own
// origins are exempt.
app.use('/_internal/*', rateLimit('FARE'), cacheControl(MAX_AGE.FARE, { shared: false }))
app.use('/_internal/searchables', cacheControl(MAX_AGE.FARE))
// Headways change by the hour, so use the shorter FARE lifetime.
app.use('/stations/:operator/:stationCode/headway', observedFlag(), cacheControl(MAX_AGE.FARE, { shared: false }))
app.use('/_internal/trips/*', observedFlag())
app.use('/_internal/otw/*', observedFlag())
// Changes only on deploy, so cache for a day.
app.use('/_internal/track-shapes', rateLimit('DEFAULT'), cacheControl(MAX_AGE.STATIC))
// A write: no cacheControl, and a limiter that ignores the Origin exemption.
app.use('/uploads/*', rateLimit('UPLOAD'))

app.route('stations', stations)
app.route('hubs', hubs)
app.route('lines', lines)
app.route('fares', fares)
app.route('operators', operatorRoutes)

// Never mount routes/sync.ts without a shared secret: it takes no credentials. To invalidate
// caches, bump API_VERSION.
// For our own web app only. See routes/internal.ts.
app.route('_internal', internalRoutes)
// Anonymous trip logs from Android. See routes/uploads.ts.
app.route('uploads', uploads)

// Describe the public read API only.
app.get('/openapi.json', cacheControl(MAX_AGE.TOPOLOGY), openAPIRouteHandler(app, {
  documentation: {
    info: {
      // Becomes the class name in generated clients; renaming it is a breaking change.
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
      // The data's license, not the code's (MIT).
      license: { name: 'ODbL-1.0', identifier: 'ODbL-1.0' }
    },
    servers: [
      { url: 'https://api.commute.shiorilabs.id', description: 'Production' }
    ],
    // Declare empty: these endpoints take no credentials.
    security: [],
    tags: [
      { name: 'Stasiun', description: 'Stasiun, jadwalnya, dan transfer antar stasiun.' },
      { name: 'Lin', description: 'Struktur lin, termasuk percabangan dan loop.' },
      { name: 'Pumpunan Moda', description: 'Kompleks interchange yang menggabungkan beberapa stasiun.' },
      { name: 'Tarif', description: 'Tarif dan rute antara dua stasiun.' },
      { name: 'Operator', description: 'Operator transit dan lin yang mereka jalankan.' }
    ]
  },
  excludeStaticFile: true,
  // Keep these patterns, so mounting such a route never publishes it.
  exclude: [/^\/sync/, /^\/cache/, /^\/_internal/, /^\/uploads/]
}))

// The docs live at data.commute.shiorilabs.id/docs, built from /openapi.json.

export default app
