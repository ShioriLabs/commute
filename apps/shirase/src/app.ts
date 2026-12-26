import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { ArchiveNotFound, closeArchive, contentEncoding, getRawTile, openArchive } from './archive'
import { renderMapPage } from './map-page'
import { buildStyle, isTheme, type Theme } from './style'

// shirase, the basemap behind Peta Bus, named after the icebreaker in A Place Further than the
// Universe. Serves tiles, glyphs, sprites and styles from R2. Archives are versioned by filename;
// never replace one in place.

export interface Bindings {
  TILES: R2Bucket
  ALLOWED_ORIGINS: string
}

type AppContext = Context<{ Bindings: Bindings }>

const TILESET = /^[a-z0-9-]+$/
const TILE_FILE = /^(\d+)\.mvt$/
const TILEJSON_FILE = /^([a-z0-9-]+)\.json$/
/** One font per request. A joined stack is a style bug, so 404. */
const FONT_STACK = /^[A-Za-z0-9 -]+$/
const GLYPH_RANGE = /^\d+-\d+\.pbf$/
const SPRITE_FILE = /^[a-z0-9-]+(@2x)?\.(json|png)$/

/** Safe to cache long: a new archive has a new URL. */
const TILE_CACHE = 'public, max-age=86400, stale-while-revalidate=604800'
const ASSET_CACHE = 'public, max-age=2592000, immutable'
/** Short, so a new extract reaches the apps without a release. */
const STYLE_CACHE = 'public, max-age=300'
const STYLE_FILE = /^([a-z0-9-]+)\.json$/

const app = new Hono<{ Bindings: Bindings }>()

// Log errors; Hono's default doesn't.
app.onError((error, c) => {
  console.error(`${c.req.method} ${c.req.path}`, error)
  return c.text('Internal Server Error', 500)
})

app.use('*', async (c, next) => {
  const allowed = c.env.ALLOWED_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  return cors({ origin: allowed, allowMethods: ['GET', 'HEAD', 'OPTIONS'], maxAge: 86400 })(c, next)
})

/** Cache inside the CORS middleware, so one entry serves every origin. */
async function cached(c: AppContext, compute: () => Promise<Response>): Promise<Response> {
  const cache = typeof caches === 'undefined' ? undefined : caches.default
  const key = new Request(c.req.url, { method: 'GET' })
  const hit = await cache?.match(key)
  if (hit) return withRawBody(hit)

  const response = await compute()
  if (!cache || response.status !== 200 || c.req.method !== 'GET') return response

  // Never response.clone(): it drops `encodeBody: 'manual'` and the tile gets gzipped twice.
  const bytes = await response.arrayBuffer()
  c.executionCtx.waitUntil(cache.put(key, withRawBody(response, bytes)))
  return withRawBody(response, bytes)
}

/**
 * Send a body as given. The flag is lost on clone() and cache.match, so rebuild every encoded
 * response here.
 */
function withRawBody(response: Response, body: BodyInit | null = response.body): Response {
  return new Response(body, {
    status: response.status,
    headers: response.headers,
    encodeBody: response.headers.has('content-encoding') ? 'manual' : 'automatic'
  })
}

async function serveObject(c: AppContext, key: string, contentType: string): Promise<Response> {
  return cached(c, async () => {
    const object = await c.env.TILES.get(key)
    if (!object) return c.notFound()
    return new Response(object.body, {
      headers: {
        'content-type': contentType,
        'cache-control': ASSET_CACHE,
        'etag': object.httpEtag,
        'vary': 'Origin'
      }
    })
  })
}

app.get('/', c => c.text('shirase: basemap tiles for Commute\n'))

// Browsers ask for it on /map.
app.get('/favicon.ico', c => c.body(null, 204))

/** Basemaps end in their build date. Other archives must never count as the newest one. */
const BASEMAP_TILESET = /^[a-z0-9-]+-\d{8}$/

/** Every basemap archive, newest first. */
async function listTilesets(bucket: R2Bucket): Promise<string[]> {
  const listing = await bucket.list({ delimiter: '/' })
  return listing.objects
    .filter(o => o.key.endsWith('.pmtiles'))
    .map(o => o.key.replace(/\.pmtiles$/, ''))
    .filter(name => BASEMAP_TILESET.test(name))
    .sort((a, b) => b.localeCompare(a))
}

// A finished style for the newest tileset, or `?tileset=`. All URLs are absolute.
app.get('/styles/:file', async (c) => {
  const theme = STYLE_FILE.exec(c.req.param('file'))?.[1]
  if (!theme || !isTheme(theme)) return c.notFound()

  // Never cache locally, where the style code changes.
  const url = new URL(c.req.url)
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1'

  const build = async () => {
    const tilesets = await listTilesets(c.env.TILES)
    const requested = c.req.query('tileset')
    const tileset = requested ?? tilesets[0]
    if (!tileset || !tilesets.includes(tileset)) return c.notFound()

    const style = buildStyle({ origin: url.origin, tileset, theme })
    return new Response(JSON.stringify(style), {
      headers: { 'content-type': 'application/json', 'cache-control': local ? 'no-store' : STYLE_CACHE, 'vary': 'Origin' }
    })
  }
  return local ? build() : cached(c, build)
})

// A test map. Register before `/:file`, or the TileJSON route takes it.
app.get('/map', async (c) => {
  const tilesets = await listTilesets(c.env.TILES)
  const requested = c.req.query('tileset')
  const tileset = requested && tilesets.includes(requested) ? requested : tilesets[0] ?? ''
  const themeParam = c.req.query('theme') ?? ''
  const theme: Theme = isTheme(themeParam) ? themeParam : 'light'

  c.header('cache-control', 'no-store')
  return c.html(renderMapPage({ origin: new URL(c.req.url).origin, tilesets, tileset, theme }))
})

app.get('/fonts/:stack/:range', (c) => {
  const stack = c.req.param('stack')
  const range = c.req.param('range')
  if (!FONT_STACK.test(stack) || !GLYPH_RANGE.test(range)) return c.notFound()
  return serveObject(c, `fonts/${stack}/${range}`, 'application/x-protobuf')
})

app.get('/sprites/:file', (c) => {
  const file = c.req.param('file')
  if (!SPRITE_FILE.test(file)) return c.notFound()
  return serveObject(c, `sprites/${file}`, file.endsWith('.json') ? 'application/json' : 'image/png')
})

app.get('/:file', (c) => {
  const match = TILEJSON_FILE.exec(c.req.param('file'))
  if (!match) return c.notFound()
  const tileset = match[1]!
  return cached(c, async () => {
    try {
      const archive = openArchive(c.env.TILES, tileset)
      const origin = new URL(c.req.url).origin
      const tilejson = await archive.pmtiles.getTileJson(`${origin}/${tileset}`)
      return new Response(JSON.stringify(tilejson), {
        headers: { 'content-type': 'application/json', 'cache-control': TILE_CACHE, 'vary': 'Origin' }
      })
    } catch (error) {
      if (error instanceof ArchiveNotFound) {
        closeArchive(tileset)
        return c.notFound()
      }
      throw error
    }
  })
})

app.get('/:tileset/:z/:x/:file', (c) => {
  const { tileset, z, x, file } = c.req.param()
  const y = TILE_FILE.exec(file)?.[1]
  if (!TILESET.test(tileset) || !/^\d+$/.test(z) || !/^\d+$/.test(x) || y === undefined) return c.notFound()

  return cached(c, async () => {
    try {
      const { tile } = await getRawTile(openArchive(c.env.TILES, tileset), Number(z), Number(x), Number(y))
      // Nothing here, e.g. sea.
      if (!tile) return new Response(null, { status: 204, headers: { 'cache-control': TILE_CACHE } })

      const headers = new Headers({ 'content-type': 'application/x-protobuf', 'cache-control': TILE_CACHE, 'vary': 'Origin' })
      const encoding = contentEncoding(tile.compression)
      if (encoding) headers.set('content-encoding', encoding)
      // Already compressed; 'manual' stops a second pass.
      return new Response(tile.data, { headers, encodeBody: 'manual' })
    } catch (error) {
      if (error instanceof ArchiveNotFound) closeArchive(tileset)
      if (error instanceof ArchiveNotFound || error instanceof RangeError) return c.notFound()
      throw error
    }
  })
})

export default app
