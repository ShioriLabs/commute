import { Compression, EtagMismatch, findTile, PMTiles, ResolvedValueCache, zxyToTileId, type Header, type RangeResponse, type Source } from 'pmtiles'

// Read PMTiles from R2, returning the stored gzip bytes. The package's getZxy would decompress them.

export class ArchiveNotFound extends Error {}

export class R2Source implements Source {
  constructor(private readonly bucket: R2Bucket, private readonly key: string) {}

  getKey(): string {
    return this.key
  }

  /** A changed `etag` means the object was replaced, so read the header again. */
  async getBytes(offset: number, length: number, _signal?: AbortSignal, etag?: string): Promise<RangeResponse> {
    const object = await this.bucket.get(this.key, { range: { offset, length } })
    if (!object) throw new ArchiveNotFound(this.key)
    if (etag && object.etag !== etag) throw new EtagMismatch(`${this.key} changed under a cached header`)
    return { data: await object.arrayBuffer(), etag: object.etag }
  }
}

export interface Archive {
  source: R2Source
  cache: ResolvedValueCache
  pmtiles: PMTiles
}

/** One archive per isolate. Never use SharedPromiseCache: a Worker can't await another request's promise. */
const archives = new Map<string, Archive>()

export function openArchive(bucket: R2Bucket, tileset: string): Archive {
  const key = `${tileset}.pmtiles`
  const existing = archives.get(key)
  if (existing) return existing
  const source = new R2Source(bucket, key)
  const cache = new ResolvedValueCache()
  const archive = { source, cache, pmtiles: new PMTiles(source, cache) }
  archives.set(key, archive)
  return archive
}

/** Forget an archive. Without this, one asked for before its upload stays a 404. */
export function closeArchive(tileset: string): void {
  archives.delete(`${tileset}.pmtiles`)
}

/** For tests. */
export function closeArchives(): void {
  archives.clear()
}

export interface RawTile {
  data: ArrayBuffer
  compression: Compression
}

/** One tile's stored bytes, or null when there is none. Throws RangeError for an impossible z/x/y. */
export async function getRawTile(archive: Archive, z: number, x: number, y: number): Promise<{ header: Header, tile: RawTile | null }> {
  if (!Number.isInteger(z) || z < 0 || z > 26) throw new RangeError(`zoom ${z}`)
  const size = 2 ** z
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= size || y >= size) {
    throw new RangeError(`tile ${z}/${x}/${y}`)
  }

  try {
    return await attempt(archive, z, x, y)
  } catch (error) {
    if (!(error instanceof EtagMismatch)) throw error
    await archive.cache.invalidate(archive.source)
    return attempt(archive, z, x, y)
  }
}

async function attempt(archive: Archive, z: number, x: number, y: number): Promise<{ header: Header, tile: RawTile | null }> {
  const header = await archive.cache.getHeader(archive.source)
  if (z < header.minZoom || z > header.maxZoom) return { header, tile: null }

  const tileId = zxyToTileId(z, x, y)
  let offset = header.rootDirectoryOffset
  let length = header.rootDirectoryLength
  // The root and up to three leaf levels.
  for (let depth = 0; depth <= 3; depth++) {
    const directory = await archive.cache.getDirectory(archive.source, offset, length, header)
    const entry = findTile(directory, tileId)
    if (!entry) return { header, tile: null }
    if (entry.runLength > 0) {
      const bytes = await archive.source.getBytes(header.tileDataOffset + entry.offset, entry.length, undefined, header.etag)
      return { header, tile: { data: bytes.data, compression: header.tileCompression } }
    }
    offset = header.leafDirectoryOffset + entry.offset
    length = entry.length
  }
  throw new Error('PMTiles directory depth exceeded')
}

/** Content-Encoding of a stored tile, or null. */
export function contentEncoding(compression: Compression): string | null {
  switch (compression) {
    case Compression.Gzip: return 'gzip'
    case Compression.Brotli: return 'br'
    case Compression.Zstd: return 'zstd'
    default: return null
  }
}
