import type { CutShape, LineIsolateOverlay, Manifest, Point, Renderer, RouteDrawItem, RouteOverlay, RouteOverlayFrame, SelectionOverlay, Tier, TileStats, Transform } from './map-renderer'
import { RING_WIDTH_WORLD, mapTreatment, pointCornerRadius, ringOffsetWorld, routeDrawItems, tileKey } from './map-renderer'
import { createTileSource } from './map-renderer-tile-source'

/** Skip the feather above this many shapes. See punchCutouts. */
const LARGE_CUTOUT_SHAPES = 24

interface TileEntry {
  bitmap: ImageBitmap | null
  tier: Tier | 0
  pendingTier: Tier | null
}

export function createCanvas2DRenderer(
  canvas: HTMLCanvasElement,
  manifest: Manifest,
  baseUrl: string,
  onDirty: () => void
): Renderer {
  const rawCtx = canvas.getContext('2d')
  if (!rawCtx) throw new Error('2D canvas context unavailable')
  const ctx: CanvasRenderingContext2D = rawCtx

  const { grid, tileSize } = manifest
  const tileW = tileSize.w
  const tileH = tileSize.h
  const mapW = grid.cols * tileW
  const mapH = grid.rows * tileH

  const tileSource = createTileSource({ manifest, baseUrl })
  const tiles = new Map<string, TileEntry>()
  let disposed = false
  let points: Point[] = []
  let debugHitboxes = false
  let surfaceVisible = true
  let routeItems: RouteDrawItem[] = []

  // Painted under tiles that aren't ready. Kept until dispose().
  let preview: ImageBitmap | null = null
  let previewLoading = false

  function ensureTile(r: number, c: number): TileEntry {
    const key = tileKey(r, c)
    let entry = tiles.get(key)
    if (!entry) {
      entry = { bitmap: null, tier: 0, pendingTier: null }
      tiles.set(key, entry)
    }
    return entry
  }

  async function requestTier(r: number, c: number, tier: Tier): Promise<void> {
    if (disposed) return
    const entry = ensureTile(r, c)
    if (entry.tier >= tier) return
    if (entry.pendingTier !== null && entry.pendingTier >= tier) return
    entry.pendingTier = tier
    try {
      const { bitmap } = await tileSource.loadTile(r, c, tier)
      if (disposed) {
        bitmap.close?.()
        return
      }
      // Compare the entry too; releaseTiles() can replace it mid-fetch.
      if (tiles.get(tileKey(r, c)) !== entry) {
        bitmap.close?.()
        return
      }
      if (entry.pendingTier !== tier) {
        // A better tier was requested since.
        bitmap.close?.()
        return
      }
      const old = entry.bitmap
      entry.bitmap = bitmap
      entry.tier = tier
      entry.pendingTier = null
      old?.close?.()
      onDirty()
    } catch (err) {
      entry.pendingTier = null
      console.warn(`Tile ${r},${c} tier ${tier} load failed`, err)
    }
  }

  function ensurePreview() {
    if (preview || previewLoading || !manifest.preview) return
    previewLoading = true
    tileSource.loadPreview().then((bitmap) => {
      previewLoading = false
      if (disposed) {
        bitmap?.close?.()
        return
      }
      if (!bitmap) return
      preview = bitmap
      onDirty()
    }).catch(() => {
      previewLoading = false
    })
  }

  function resize(cssW: number, cssH: number, dpr: number) {
    const w = Math.max(1, Math.round(cssW * dpr))
    const h = Math.max(1, Math.round(cssH * dpr))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
  }

  /** Only the halo. The tiles do the fading. */
  function drawSelection(sel: SelectionOverlay, transform: Transform) {
    if (sel.ringProgress <= 0) return
    const r = Math.round(sel.color[0] * 255)
    const g = Math.round(sel.color[1] * 255)
    const b = Math.round(sel.color[2] * 255)
    const ringColor = `rgba(${r}, ${g}, ${b}, ${sel.ringProgress})`
    ctx.strokeStyle = ringColor
    ctx.lineWidth = RING_WIDTH_WORLD
    ctx.shadowColor = ringColor
    ctx.shadowBlur = 12 * transform.scale
    ctx.beginPath()
    drawShape(ctx, sel.ax, sel.ay, sel.bx, sel.by, sel.r, sel.cr, ringOffsetWorld(sel.ringProgress))
    ctx.stroke()
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
  }

  /**
   * The visible tiles, with the current ctx.filter. `requestUpgrades` is false on repeats, or they
   * fetch twice.
   */
  function drawTiles(
    worldMinX: number, worldMinY: number, worldMaxX: number, worldMaxY: number,
    currentTier: Tier, requestUpgrades: boolean
  ) {
    for (let r = 0; r < grid.rows; r++) {
      const tileY = r * tileH
      if (tileY + tileH < worldMinY || tileY > worldMaxY) continue
      for (let c = 0; c < grid.cols; c++) {
        const tileX = c * tileW
        if (tileX + tileW < worldMinX || tileX > worldMaxX) continue
        const entry = ensureTile(r, c)
        if (entry.bitmap) {
          ctx.drawImage(entry.bitmap, tileX, tileY, tileW, tileH)
        }
        if (requestUpgrades && entry.tier < currentTier && entry.pendingTier !== currentTier) {
          void requestTier(r, c, currentTier)
        }
      }
    }
  }

  function draw(transform: Transform, cssW: number, cssH: number, dpr: number, currentTier: Tier, selection?: SelectionOverlay | null, route?: RouteOverlayFrame | null, isolate?: LineIsolateOverlay | null) {
    if (disposed) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, cssW, cssH)
    ctx.translate(transform.tx, transform.ty)
    ctx.scale(transform.scale, transform.scale)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    const invScale = 1 / transform.scale
    const worldMinX = -transform.tx * invScale
    const worldMinY = -transform.ty * invScale
    const worldMaxX = (cssW - transform.tx) * invScale
    const worldMaxY = (cssH - transform.ty) * invScale

    // Drain the colour while a route is drawn, preview included. Old Safari ignores ctx.filter and
    // stays in colour.
    const treatment = mapTreatment(selection, route, isolate)
    const desat = treatment.desaturate
    const fade = treatment.fade
    const cuts = treatment.cuts

    // Hidden by `?debug=trace`.
    if (surfaceVisible) {
      // The preview, while any tile is missing.
      let anyVisibleMissing = false
      for (let r = 0; r < grid.rows && !anyVisibleMissing; r++) {
        const tileY = r * tileH
        if (tileY + tileH < worldMinY || tileY > worldMaxY) continue
        for (let c = 0; c < grid.cols; c++) {
          const tileX = c * tileW
          if (tileX + tileW < worldMinX || tileX > worldMaxX) continue
          const entry = ensureTile(r, c)
          if (entry.tier === 0) {
            anyVisibleMissing = true
            break
          }
        }
      }

      // `opacity()` over white is the same blend as in WebGL.
      if (desat > 0 || fade > 0) {
        ctx.filter = `saturate(${1 - desat}) opacity(${1 - fade})`
      }

      // Kept for good, to cover a refill after releaseTiles().
      if (anyVisibleMissing) {
        if (!preview) ensurePreview()
        if (preview) ctx.drawImage(preview, 0, 0, mapW, mapH)
      }

      drawTiles(worldMinX, worldMinY, worldMaxX, worldMaxY, currentTier, true)

      // Reset the filter, or the route fades too.
      if (desat > 0 || fade > 0) ctx.filter = 'none'
    }

    /** Punch every hole in one redraw per ring. A ring per shape is far too slow. Skip shapes off screen. */
    function punchCutouts(shapes: readonly CutShape[], feather: number) {
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      const visible: CutShape[] = []
      for (const shape of shapes) {
        const sMinX = Math.min(shape.ax, shape.bx) - shape.r - feather
        const sMaxX = Math.max(shape.ax, shape.bx) + shape.r + feather
        const sMinY = Math.min(shape.ay, shape.by) - shape.r - feather
        const sMaxY = Math.max(shape.ay, shape.by) + shape.r + feather
        if (sMaxX < worldMinX || sMinX > worldMaxX || sMaxY < worldMinY || sMinY > worldMaxY) continue
        visible.push(shape)
        minX = Math.min(minX, sMinX)
        maxX = Math.max(maxX, sMaxX)
        minY = Math.min(minY, sMinY)
        maxY = Math.max(maxY, sMaxY)
      }
      if (visible.length === 0) return

      // One hard ring for large cutouts; each redraw is slow.
      const steps = visible.length > LARGE_CUTOUT_SHAPES ? 1 : 4

      // By alpha, since a clip is all or nothing.
      const byAlpha = new Map<number, CutShape[]>()
      for (const shape of visible) {
        const a = shape.alpha ?? 1
        if (a <= 0) continue
        const group = byAlpha.get(a)
        if (group) group.push(shape)
        else byAlpha.set(a, [shape])
      }

      for (const [alpha, group] of byAlpha) {
        for (let i = steps; i >= 0; i--) {
          // Step the fade outward, since a clip has no soft edge.
          const t = i / steps
          const ringDesat = desat * (1 - (1 - t) * alpha)
          const ringFade = fade * (1 - (1 - t) * alpha)
          ctx.save()
          ctx.beginPath()
          for (const shape of group) {
            drawShape(ctx, shape.ax, shape.ay, shape.bx, shape.by, shape.r, shape.cr, feather * t)
          }
          ctx.clip()
          ctx.filter = ringDesat > 0 || ringFade > 0
            ? `saturate(${1 - ringDesat}) opacity(${1 - ringFade})`
            : 'none'
          drawTiles(
            Math.max(worldMinX, minX), Math.max(worldMinY, minY),
            Math.min(worldMaxX, maxX), Math.min(worldMaxY, maxY),
            currentTier, false
          )
          ctx.filter = 'none'
          ctx.restore()
        }
      }
    }

    // Draw the selection's tiles again without the filter, behind a clip. Only the tiles it touches.
    if (treatment.feather > 0 && cuts.length > 0 && (desat > 0 || fade > 0)) {
      punchCutouts(cuts, treatment.feather)
    }

    if (route && route.alpha > 0 && routeItems.length > 0) {
      // A flat dim under the route.
      if (route.scrimAlpha > 0) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.fillStyle = `rgba(15, 23, 42, ${route.scrimAlpha})`
        ctx.fillRect(0, 0, cssW, cssH)
        ctx.translate(transform.tx, transform.ty)
        ctx.scale(transform.scale, transform.scale)
      }
      for (const item of routeItems) {
        const r = Math.round(item.color[0] * 255)
        const g = Math.round(item.color[1] * 255)
        const b = Math.round(item.color[2] * 255)
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${route.alpha})`
        // cr = r makes a capsule; pins become discs.
        ctx.beginPath()
        drawShape(ctx, item.ax, item.ay, item.bx, item.by, item.r, item.r)
        ctx.fill()
      }
    }

    if (debugHitboxes && points.length > 0) {
      ctx.fillStyle = 'rgba(255, 0, 153, 0.3)'
      for (const p of points) {
        ctx.beginPath()
        drawShape(ctx, p.ax, p.ay, p.bx, p.by, p.r, pointCornerRadius(p))
        ctx.fill()
      }
    }

    if (selection && selection.ringProgress > 0) {
      drawSelection(selection, transform)
    }
  }

  function setPoints(next: Point[]) {
    points = next
    onDirty()
  }

  function setRouteOverlay(route: RouteOverlay | null) {
    routeItems = route ? routeDrawItems(route) : []
    onDirty()
  }

  function setDebugHitboxes(enabled: boolean) {
    debugHitboxes = enabled
    onDirty()
  }

  function setSurfaceVisible(visible: boolean) {
    surfaceVisible = visible
    onDirty()
  }

  /** Drop the tiles but stay usable, as in WebGL. */
  function releaseTiles() {
    if (disposed) return
    for (const entry of tiles.values()) entry.bitmap?.close?.()
    tiles.clear()
    onDirty()
  }

  function tileStats(): TileStats {
    let bytes = 0
    for (const entry of tiles.values()) {
      if (entry.bitmap) bytes += entry.bitmap.width * entry.bitmap.height * 4
    }
    return { count: tiles.size, bytes }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    for (const entry of tiles.values()) {
      entry.bitmap?.close?.()
    }
    tiles.clear()
    preview?.close?.()
    preview = null
    tileSource.dispose()
  }

  ensurePreview()

  return {
    kind: 'canvas2d',
    draw,
    resize,
    requestTier: (r, c, tier) => { void requestTier(r, c, tier) },
    setPoints,
    setRouteOverlay,
    setDebugHitboxes,
    setSurfaceVisible,
    // A 2D context is never lost.
    isContextLost: () => false,
    releaseTiles,
    isPreviewReady: () => preview !== null,
    tileStats,
    dispose
  }
}

/** A rounded rect from a to b, half-width r, corner cr. `pad` grows it. Leaves the transform as it was. */
function drawShape(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  r: number,
  cr: number,
  pad = 0
) {
  const dx = bx - ax
  const dy = by - ay
  const len = Math.hypot(dx, dy)
  const angle = len > 1e-6 ? Math.atan2(dy, dx) : 0
  const hw = len / 2 + r + pad
  const hh = r + pad
  const rad = Math.max(0, Math.min(cr + pad, hh))
  ctx.save()
  ctx.translate((ax + bx) / 2, (ay + by) / 2)
  ctx.rotate(angle)
  ctx.moveTo(-hw + rad, -hh)
  ctx.lineTo(hw - rad, -hh)
  ctx.arcTo(hw, -hh, hw, -hh + rad, rad)
  ctx.lineTo(hw, hh - rad)
  ctx.arcTo(hw, hh, hw - rad, hh, rad)
  ctx.lineTo(-hw + rad, hh)
  ctx.arcTo(-hw, hh, -hw, hh - rad, rad)
  ctx.lineTo(-hw, -hh + rad)
  ctx.arcTo(-hw, -hh, -hw + rad, -hh, rad)
  ctx.closePath()
  ctx.restore()
}
