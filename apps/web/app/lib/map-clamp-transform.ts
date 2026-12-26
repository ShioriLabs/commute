/** Every camera move goes through here. Kept apart from the map for tests. */

import type { Transform } from './map-renderer'

export const MAX_SCALE = 1.5

/**
 * The smallest scale that covers the viewport. Never subtract the pane or sheet; the map would
 * shrink off the edges.
 */
export function minScaleFor(
  viewportW: number,
  viewportH: number,
  mapW: number,
  mapH: number
): number {
  if (!viewportW || !viewportH || !mapW || !mapH) return 0.01
  return Math.max(viewportW / mapW, viewportH / mapH)
}

/**
 * Keep the camera in range, with extra room to pan things out from under the pane (`insetL`), sheet
 * (`insetB`) and header (`insetT`). Each shifts only its own side's bound.
 */
export function clampTransform(
  t: Transform,
  viewportW: number,
  viewportH: number,
  mapW: number,
  mapH: number,
  minScale: number,
  insetL = 0,
  insetB = 0,
  insetT = 0
): Transform {
  const scale = Math.max(minScale, Math.min(MAX_SCALE, t.scale))
  const scaledW = mapW * scale
  const scaledH = mapH * scale
  // Never more than the viewport, or the range inverts.
  const bandL = Math.max(0, Math.min(insetL, viewportW))
  const bandB = Math.max(0, Math.min(insetB, viewportH))
  const bandT = Math.max(0, Math.min(insetT, viewportH - bandB))
  const usableW = viewportW - bandL
  const usableH = viewportH - bandT - bandB
  // Centre a map smaller than the free area, starting after the pane or header. The sheet adds no offset.
  const tx = scaledW <= usableW
    ? bandL + (usableW - scaledW) / 2
    : Math.min(bandL, Math.max(viewportW - scaledW, t.tx))
  const ty = scaledH <= usableH
    ? bandT + (usableH - scaledH) / 2
    : Math.min(bandT, Math.max(bandT + usableH - scaledH, t.ty))
  return { tx, ty, scale }
}
