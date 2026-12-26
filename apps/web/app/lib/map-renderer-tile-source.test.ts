import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Manifest } from './map-renderer'
import { createTileSource } from './map-renderer-tile-source'

// The edge keeps tiles for a year, so each build needs its own URLs.

const manifest: Manifest = {
  version: '2026-06a',
  build: 'abc12345',
  source: 'test.pdf',
  viewBox: [0, 0, 4000, 3000],
  grid: { rows: 2, cols: 2 },
  tileSize: { w: 2000, h: 1500 },
  raster: { format: 'webp', tiers: [1, 2] },
  preview: { url: 'preview.webp', w: 768, h: 543 }
}

function stubFetch() {
  const urls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    urls.push(url)
    return {
      ok: true,
      blob: async () => new Blob([]),
      text: async () => '<svg/>'
    } as unknown as Response
  }))
  // Missing here; only the URL matters.
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({
    width: 1, height: 1, close: () => {}
  } as unknown as ImageBitmap)))
  return urls
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('tile source URL versioning', () => {
  it('stamps raster tile URLs with the manifest build hash', async () => {
    const urls = stubFetch()
    const src = createTileSource({ manifest, baseUrl: '/maps/fdtj/' })
    await src.loadTile(1, 0, 2)
    expect(urls).toEqual(['/maps/fdtj/tile-1-0@2x.webp?v=abc12345'])
  })

  it('stamps the preview URL too', async () => {
    const urls = stubFetch()
    const src = createTileSource({ manifest, baseUrl: '/maps/fdtj/' })
    await src.loadPreview()
    expect(urls).toEqual(['/maps/fdtj/preview.webp?v=abc12345'])
  })

  it('stamps the SVG fallback URL', async () => {
    const urls = stubFetch()
    // Tier 4 has no raster, so it uses the SVG.
    const src = createTileSource({ manifest, baseUrl: '/maps/fdtj/' })
    await src.loadTile(0, 1, 4)
    expect(urls[0]).toBe('/maps/fdtj/tile-0-1.svg?v=abc12345')
  })

  it('changes every tile URL when the build hash changes', async () => {
    const first = stubFetch()
    await createTileSource({ manifest, baseUrl: '/maps/fdtj/' }).loadTile(0, 0, 1)
    vi.unstubAllGlobals()

    const second = stubFetch()
    const rebuilt = { ...manifest, build: 'def67890' }
    await createTileSource({ manifest: rebuilt, baseUrl: '/maps/fdtj/' }).loadTile(0, 0, 1)

    // A new build means a new URL.
    expect(first[0]).not.toBe(second[0])
    expect(second[0]).toContain('?v=def67890')
  })

  it('omits the query entirely for a manifest with no build field', async () => {
    const urls = stubFetch()
    const legacy: Manifest = { ...manifest }
    delete legacy.build
    await createTileSource({ manifest: legacy, baseUrl: '/maps/fdtj/' }).loadTile(0, 0, 1)
    // An old manifest has no `build`.
    expect(urls[0]).toBe('/maps/fdtj/tile-0-0@1x.webp')
  })

  it('matches the build hash in the shipped manifest', async () => {
    const shipped = (await import('../../public/maps/fdtj/manifest.json')).default as Manifest
    // Without a build, tiles go stale.
    expect(shipped.build).toMatch(/^[0-9a-f]{8}$/)
  })
})
