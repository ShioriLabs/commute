import type { Manifest, Tier } from './map-renderer'
import type { RasterizeRequest, RasterizeResponse } from './map-renderer-worker'

// Tiles for both renderers: the WebP when the manifest has it, else the SVG in a worker, else on
// the main thread. Always an ImageBitmap.

type Bitmap = ImageBitmap

const canUseWorker = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined'

interface PendingRequest {
  resolve: (b: Bitmap) => void
  reject: (e: Error) => void
}

class RasterWorker {
  private worker: Worker | null = null
  private nextId = 1
  private pending = new Map<number, PendingRequest>()

  private ensure(): Worker | null {
    if (!canUseWorker) return null
    if (this.worker) return this.worker
    try {
      // Vite builds this worker. See https://vite.dev/guide/features.html#web-workers.
      this.worker = new Worker(
        new URL('./map-renderer-worker.ts', import.meta.url),
        { type: 'module' }
      )
      this.worker.addEventListener('message', (e: MessageEvent<RasterizeResponse>) => {
        const { id } = e.data
        const p = this.pending.get(id)
        if (!p) return
        this.pending.delete(id)
        if ('bitmap' in e.data) p.resolve(e.data.bitmap)
        else p.reject(new Error(e.data.error))
      })
      this.worker.addEventListener('error', (e) => {
        // Fail all, so callers use the main thread.
        for (const p of this.pending.values()) {
          p.reject(new Error(e.message || 'worker error'))
        }
        this.pending.clear()
        this.worker = null
      })
    } catch (err) {
      console.warn('[map] rasterize worker unavailable, using sync fallback', err)
      this.worker = null
    }
    return this.worker
  }

  rasterize(svgText: string, w: number, h: number): Promise<Bitmap> | null {
    const worker = this.ensure()
    if (!worker) return null
    return new Promise<Bitmap>((resolve, reject) => {
      const id = this.nextId++
      this.pending.set(id, { resolve, reject })
      const req: RasterizeRequest = { id, svgText, w, h }
      worker.postMessage(req)
    })
  }

  dispose() {
    if (this.worker) {
      this.worker.terminate()
      this.worker = null
    }
    this.pending.clear()
  }
}

async function rasterizeSvgSync(svgText: string, w: number, h: number): Promise<Bitmap> {
  // Without a worker. Still decodes off the main thread.
  const blob = new Blob([svgText], { type: 'image/svg+xml' })
  return await createImageBitmap(blob, {
    resizeWidth: w,
    resizeHeight: h,
    resizeQuality: 'high'
  })
}

export interface TileSourceOptions {
  manifest: Manifest
  baseUrl: string
}

export interface LoadedTile {
  bitmap: Bitmap
  /** Whether it has no transparency. WebPs don't; SVGs drawn at runtime do, so never drop their alpha. */
  opaque: boolean
}

export interface TileSource {
  loadTile(r: number, c: number, tier: Tier): Promise<LoadedTile>
  loadPreview(): Promise<Bitmap | null>
  dispose(): void
}

export function createTileSource({ manifest, baseUrl }: TileSourceOptions): TileSource {
  const tileW = manifest.tileSize.w
  const tileH = manifest.tileSize.h
  const rasterTiers = new Set<Tier>(manifest.raster?.tiers ?? [])

  // Versioned by the manifest's build, or a year-old tile can show after a re-tile.
  const cacheBust = manifest.build ? `?v=${manifest.build}` : ''
  const assetUrl = (file: string) => `${baseUrl}${file}${cacheBust}`
  const worker = new RasterWorker()
  // The SVG once per tile, for every tier.
  const svgTextCache = new Map<string, Promise<string>>()

  async function fetchText(url: string): Promise<string> {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`)
    return await res.text()
  }

  async function loadRasterTile(r: number, c: number, tier: Tier): Promise<Bitmap> {
    const url = assetUrl(`tile-${r}-${c}@${tier}x.webp`)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Raster tile fetch failed: ${url} (${res.status})`)
    const blob = await res.blob()
    return await createImageBitmap(blob)
  }

  async function loadSvgTile(r: number, c: number, tier: Tier): Promise<Bitmap> {
    const key = `${r}-${c}`
    let textPromise = svgTextCache.get(key)
    if (!textPromise) {
      textPromise = fetchText(assetUrl(`tile-${r}-${c}.svg`))
      svgTextCache.set(key, textPromise)
    }
    const text = await textPromise
    const w = Math.round(tileW * tier)
    const h = Math.round(tileH * tier)
    const viaWorker = worker.rasterize(text, w, h)
    if (viaWorker) return await viaWorker
    return await rasterizeSvgSync(text, w, h)
  }

  async function loadTile(r: number, c: number, tier: Tier): Promise<LoadedTile> {
    if (rasterTiers.has(tier)) {
      try {
        return { bitmap: await loadRasterTile(r, c, tier), opaque: true }
      } catch (err) {
        console.warn(`[map] raster tier ${tier} unavailable for ${r},${c}; falling back to SVG`, err)
        return { bitmap: await loadSvgTile(r, c, tier), opaque: false }
      }
    }
    return { bitmap: await loadSvgTile(r, c, tier), opaque: false }
  }

  async function loadPreview(): Promise<Bitmap | null> {
    const preview = manifest.preview
    if (!preview) return null
    try {
      const res = await fetch(assetUrl(preview.url))
      if (!res.ok) return null
      const blob = await res.blob()
      return await createImageBitmap(blob)
    } catch (err) {
      console.warn('[map] preview load failed', err)
      return null
    }
  }

  function dispose() {
    worker.dispose()
    svgTextCache.clear()
  }

  return { loadTile, loadPreview, dispose }
}
