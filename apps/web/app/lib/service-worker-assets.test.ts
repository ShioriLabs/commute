import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The worker repeats the tile grid. Check it against the real files.

const HERE = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(HERE, '..', '..')
const PUBLIC_DIR = path.join(WEB_ROOT, 'public')
const TILE_DIR = path.join(PUBLIC_DIR, 'maps', 'fdtj')

interface SwLists {
  CACHE_NAME: string
  TILE_BUILD: string
  MAP_PRECACHE_URLS: string[]
  IMMUTABLE_MAP_ASSETS: Set<string>
}

/** Everything above it can run alone. */
const SPLIT_MARKER = '// --- test split marker ---'

/** Runs only the part above the marker. */
function loadSwLists(): SwLists {
  const src = readFileSync(path.join(PUBLIC_DIR, 'service-worker.js'), 'utf8')
  const [snippet, ...rest] = src.split(SPLIT_MARKER)
  // Without the marker, the whole worker would run.
  if (rest.length === 0) throw new Error(`service-worker.js is missing "${SPLIT_MARKER}"`)
  const factory = new Function(
    'self',
    `"use strict";${snippet}; return { CACHE_NAME, TILE_BUILD, MAP_PRECACHE_URLS, IMMUTABLE_MAP_ASSETS }`
  ) as (self: unknown) => SwLists
  return factory({ location: { hostname: 'example.test', protocol: 'https:' } })
}

function tileAssetsOnDisk(): string[] {
  return readdirSync(TILE_DIR)
    // Always revalidated.
    .filter(f => f !== 'manifest.json')
    .map(f => `/maps/fdtj/${f}`)
}

describe('service worker map assets', () => {
  it('references only files that exist', () => {
    const { IMMUTABLE_MAP_ASSETS } = loadSwLists()
    const missing = [...IMMUTABLE_MAP_ASSETS].filter(u => !existsSync(path.join(PUBLIC_DIR, u)))
    expect(missing).toEqual([])
  })

  it('covers every tile asset the build emits', () => {
    const { IMMUTABLE_MAP_ASSETS } = loadSwLists()
    const unreferenced = tileAssetsOnDisk().filter(f => !IMMUTABLE_MAP_ASSETS.has(f))
    expect(unreferenced).toEqual([])
  })

  it('matches the grid and tiers in the shipped manifest', () => {
    const manifest = JSON.parse(readFileSync(path.join(TILE_DIR, 'manifest.json'), 'utf8')) as {
      grid: { rows: number, cols: number }
      raster: { tiers: number[] }
    }
    const { MAP_PRECACHE_URLS } = loadSwLists()
    // The preview, and each tile in each tier.
    const expected = 1 + manifest.grid.rows * manifest.grid.cols * manifest.raster.tiers.length
    expect(MAP_PRECACHE_URLS).toHaveLength(expected)
  })

  it('pre-caches rasters but not the on-demand SVG fallbacks', () => {
    const { MAP_PRECACHE_URLS, IMMUTABLE_MAP_ASSETS } = loadSwLists()
    // Cached on demand.
    expect(MAP_PRECACHE_URLS.some(u => u.endsWith('.svg'))).toBe(false)
    expect(IMMUTABLE_MAP_ASSETS.has('/maps/fdtj/tile-0-0.svg')).toBe(true)
  })

  it('keeps the install payload small enough to fetch on mobile data', () => {
    const { MAP_PRECACHE_URLS } = loadSwLists()
    const bytes = MAP_PRECACHE_URLS.reduce(
      (n, u) => n + statSync(path.join(PUBLIC_DIR, u)).size,
      0
    )
    // Now 8.6 MiB, which every user downloads on a change.
    expect(bytes).toBeLessThanOrEqual(12 * 1024 * 1024)
  })
})

// The cache's name is all that can replace a tile, so it must match the manifest.
describe('service worker cache identity', () => {
  it('is stamped with the build hash of the shipped tiles', () => {
    const { build } = JSON.parse(readFileSync(path.join(TILE_DIR, 'manifest.json'), 'utf8'))
    const { TILE_BUILD } = loadSwLists()

    // When this fails, run `pnpm build:map-tiles` and commit both files.
    expect(TILE_BUILD).toBe(build)
  })

  it('derives the cache name from the build hash', () => {
    const { CACHE_NAME, TILE_BUILD } = loadSwLists()

    // The hash must be in the name.
    expect(CACHE_NAME).toContain(TILE_BUILD)
  })

  // Never `pwa-cache-v4` again; those caches hold stale tiles.
  it('never reverts to the pre-fix cache name', () => {
    const { CACHE_NAME } = loadSwLists()

    expect(CACHE_NAME).not.toBe('pwa-cache-v4')
  })
})
