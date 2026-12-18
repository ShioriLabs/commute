// The camera the map's first frame is drawn with, transcribed from
// routes/map.tsx's initial-centering effect so the morph overlay
// (components/map-morph.tsx) can show preview.webp in exactly the position the
// canvas will paint it — the overlay fade-out is only invisible if the two
// frames line up.
//
// Pure and in utils/ because apps/web has no jsdom test environment (see the
// header of utils/morph.ts): this math is the only part of the handoff a test
// can cover, and the test cross-checks the constants below against the real
// manifest.json / points.json so they cannot drift silently.

export interface PreviewCamera {
  tx: number
  ty: number
  scale: number
}

// public/maps/fdtj/manifest.json: viewBox [2]/[3] and preview w/h. Hardcoded
// rather than imported: map.tsx deliberately imports points.json as ?url to
// keep it out of the bundle, and the manifest only exists at runtime.
export const FDTJ_MAP_W = 9513.57
export const FDTJ_MAP_H = 6726.88
export const FDTJ_PREVIEW_W = 1280
export const FDTJ_PREVIEW_H = 905

// Midpoint of the KCI-MRI (Manggarai) tap target in app/data/points.json —
// the anchor map.tsx centers under the viewport on first load. Kept in step
// with that file by the test; the 2026-08 edition redrew the Manggarai
// interchange ~154 units north-west to make room for LRT Jakarta Phase 1B
// terminating there, and this moved with it.
export const FDTJ_ANCHOR_X = (4787 + 4730) / 2
export const FDTJ_ANCHOR_Y = (3725 + 3784) / 2

// map.tsx's initial camera: cover-fit scale floored at 0.5 (on any real screen
// fitScale < 0.5, so this is 0.5), the anchor placed under the viewport
// center, then the same per-axis rule as its clampTransform — center an axis
// whose scaled map is smaller than the viewport, otherwise clamp so the map
// edge stays outside. MAX_SCALE never binds: max(fitScale, 0.5) can only
// exceed it on viewports larger than half the map, where fitScale itself is
// the floor.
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
  // clip-path inset() offsets that cut the viewport down to the card.
  inset: { top: number, right: number, bottom: number, left: number }
}

// The viewport shrunk uniformly to cover the card and centred on it. The card
// thumbnail draws exactly this, so the overlay's first frame is the card itself.
// Uniform cover keeps clip edge and content edge together on the binding axis
// for the whole transition, since both interpolate linearly in progress.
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

// public/maps/fdtj/manifest.json grid and raster tiers.
export const FDTJ_GRID = 8
export const FDTJ_TIERS = [0.5, 1, 2] as const
export type FdtjTier = typeof FDTJ_TIERS[number]

// Smallest raster tier whose pixels-per-world-unit meets the device need, capped.
export function pickTier(devicePxPerUnit: number, cap: FdtjTier = 2): FdtjTier {
  for (const tier of FDTJ_TIERS) {
    if (tier >= cap) return cap
    if (tier >= devicePxPerUnit) return tier
  }
  return cap
}

export interface TileRef { r: number, c: number }

// Tiles intersecting the viewport under `camera`.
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

// World→screen camera of the card thumbnail: the first-frame camera shrunk by cardZoom.
// The map→home shrink ends here, so its last frame is the card itself.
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
