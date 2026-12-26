import { Hono } from 'hono'
import { Bindings } from 'app'
import { wibIsoString } from 'utils/fare'
import { BadRequest, LengthRequired, PayloadTooLarge, ServiceUnavailable, UnsupportedMediaType } from 'utils/response'

/**
 * Anonymous trip logs from Android, safe without a credential: the server picks the key, caps the
 * size, checks for zstd and limits by IP. Open with `wrangler kv key put --binding KV
 * config:trip-uploads open --remote`, close with `key delete`. Never store or log anything that
 * identifies the uploader. A bucket lifecycle rule on `trips/` deletes objects.
 */
const app = new Hono<{ Bindings: Bindings }>()

/** One trip compresses to well under this. */
export const MAX_TRIP_LOG_BYTES = 1_048_576

/** Only what the client is told; the bucket's lifecycle rule enforces it. */
export const TRIP_LOG_RETENTION_DAYS = 7

const DAY_MS = 86_400_000

/** RFC 8878 §3.1.1. */
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd]

/** Uploads need this KV key to be exactly `open`. */
export const UPLOADS_FLAG_KEY = 'config:trip-uploads'

/** Cache the flag for a minute, so a burst costs one read. */
const UPLOADS_FLAG_CACHE_TTL = 60

const APP_VERSION_PATTERN = /^[\w.+-]{1,32}$/

/** `trips/YYYY/MM/DD/<id>.ndjson.zst`, by Jakarta date. */
export function tripLogKey(date: Date, id: string): string {
  const [y, m, d] = wibIsoString(date).slice(0, 10).split('-')
  return `trips/${y}/${m}/${d}/${id}.ndjson.zst`
}

/** Read at most `limit` bytes. Null past it, cancelling the rest. */
async function readCapped(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!body) return new Uint8Array(0)

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }

  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

app.post('/trips', async (c) => {
  // Check first, so a closed endpoint costs one KV read.
  const flag = await c.env.KV.get(UPLOADS_FLAG_KEY, { cacheTtl: UPLOADS_FLAG_CACHE_TTL })
  if (flag !== 'open') {
    return c.json(ServiceUnavailable('UPLOADS_CLOSED', 'Trip uploads are not being accepted right now'), 503)
  }

  // Refuse a body that declares no length.
  const declared = c.req.header('Content-Length')
  if (declared === undefined) return c.json(LengthRequired(), 411)
  if (!(Number(declared) <= MAX_TRIP_LOG_BYTES)) return c.json(PayloadTooLarge(), 413)

  const bytes = await readCapped(c.req.raw.body, MAX_TRIP_LOG_BYTES)
  if (!bytes) return c.json(PayloadTooLarge(), 413)
  if (bytes.byteLength === 0) return c.json(BadRequest('EMPTY_BODY', 'Request body is empty'), 400)
  if (bytes.byteLength < ZSTD_MAGIC.length || ZSTD_MAGIC.some((b, i) => bytes[i] !== b)) {
    return c.json(UnsupportedMediaType(), 415)
  }

  const now = new Date()
  const id = crypto.randomUUID()
  const sha256 = await crypto.subtle.digest('SHA-256', bytes)

  const appVersion = c.req.header('X-App-Version')
  const customMetadata: Record<string, string> = { receivedAt: wibIsoString(now) }
  if (appVersion && APP_VERSION_PATTERN.test(appVersion)) customMetadata.appVersion = appVersion

  // R2 rejects the write when the bytes differ.
  await c.env.TRIP_LOGS.put(tripLogKey(now, id), bytes, {
    httpMetadata: { contentType: 'application/zstd' },
    sha256,
    customMetadata
  })

  // The earliest deletion, not an exact time.
  const expiresAt = wibIsoString(new Date(now.getTime() + TRIP_LOG_RETENTION_DAYS * DAY_MS))

  return c.json({ status: 201, data: { id, expiresAt } }, 201)
})

export default app
