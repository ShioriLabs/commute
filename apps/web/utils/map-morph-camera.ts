/**
 * The camera of the map's first frame, so the morph can show the preview in the same place. Must
 * match routes/map.tsx. A test compares it with the map files.
 */

export interface PreviewCamera {
  tx: number
  ty: number
  scale: number
}

/** From manifest.json. Hardcoded to stay out of the bundle; a test compares them. */
export const FDTJ_MAP_W = 9513.57
export const FDTJ_MAP_H = 6726.88
export const FDTJ_PREVIEW_W = 1280
export const FDTJ_PREVIEW_H = 905

/** The middle of Manggarai in points.json, where the map opens. A test compares them. */
export const FDTJ_ANCHOR_X = (4787 + 4730) / 2
export const FDTJ_ANCHOR_Y = (3725 + 3784) / 2

/** map.tsx's first camera: at least 0.5, Manggarai centred, then clamped the same way. */
export function previewCamera(viewportW: number, viewportH: number): PreviewCamera {
  const w = Math.max(1, viewportW)
  const h = Math.max(1, viewportH)

  const fitScale = Math.max(w / FDTJ_MAP_W, h / FDTJ_MAP_H)
  const scale = Math.max(fitScale, 0.5)

  const rawTx = w / 2 - FDTJ_ANCHOR_X * scale
  const rawTy = h / 2 - FDTJ_ANCHOR_Y * scale

  const scaledW = FDTJ_MAP_W * scale
  const scaledH = FDTJ_MAP_H * scale
  const tx = scaledW <= w
    ? (w - scaledW) / 2
    : Math.min(0, Math.max(w - scaledW, rawTx))
  const ty = scaledH <= h
    ? (h - scaledH) / 2
    : Math.min(0, Math.max(h - scaledH, rawTy))

  return { tx, ty, scale }
}

export interface CardRect {
  left: number
  top: number
  width: number
  height: number
}

export interface CardZoom {
  scale: number
  tx: number
  ty: number
  /** For clip-path inset(). */
  inset: { top: number, right: number, bottom: number, left: number }
}

/**
 * The screen shrunk to cover the card, which is what the card draws. Uniform, so the clip and the
 * content move together.
 */
export function cardZoom(card: CardRect, viewportW: number, viewportH: number): CardZoom | null {
  if (card.width <= 0 || card.height <= 0 || viewportW <= 0 || viewportH <= 0) return null
  const scale = Math.max(card.width / viewportW, card.height / viewportH)
  return {
    scale,
    tx: card.left + card.width / 2 - (scale * viewportW) / 2,
    ty: card.top + card.height / 2 - (scale * viewportH) / 2,
    inset: {
      top: card.top,
      right: viewportW - card.left - card.width,
      bottom: viewportH - card.top - card.height,
      left: card.left
    }
  }
}

/** From manifest.json. */
export const FDTJ_GRID = 8
export const FDTJ_TIERS = [0.5, 1, 2] as const
export type FdtjTier = typeof FDTJ_TIERS[number]

/** The smallest tier that is sharp enough, capped. */
export function pickTier(devicePxPerUnit: number, cap: FdtjTier = 2): FdtjTier {
  for (const tier of FDTJ_TIERS) {
    if (tier >= cap) return cap
    if (tier >= devicePxPerUnit) return tier
  }
  return cap
}

export interface TileRef { r: number, c: number }

/** On screen with this camera. */
export function visibleTiles(camera: PreviewCamera, viewportW: number, viewportH: number): TileRef[] {
  const tw = FDTJ_MAP_W / FDTJ_GRID
  const th = FDTJ_MAP_H / FDTJ_GRID
  const clamp = (v: number) => Math.min(FDTJ_GRID - 1, Math.max(0, v))
  const c0 = clamp(Math.floor(-camera.tx / camera.scale / tw))
  const c1 = clamp(Math.floor((viewportW - camera.tx) / camera.scale / tw - 1e-9))
  const r0 = clamp(Math.floor(-camera.ty / camera.scale / th))
  const r1 = clamp(Math.floor((viewportH - camera.ty) / camera.scale / th - 1e-9))
  const out: TileRef[] = []
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push({ r, c })
  return out
}

/** The camera of the card's picture, where the map shrinks back to. */
export function cardWorldCamera(card: CardRect, viewportW: number, viewportH: number): PreviewCamera | null {
  const zoom = cardZoom(card, viewportW, viewportH)
  if (!zoom) return null
  const first = previewCamera(viewportW, viewportH)
  return {
    tx: zoom.tx + zoom.scale * first.tx,
    ty: zoom.ty + zoom.scale * first.ty,
    scale: zoom.scale * first.scale
  }
}
