import type { Camera, Point, Size } from '@commute/bunmo-renderer/editor'

/** The side panel and its margin, which cover the canvas's right. */
export const PANEL_PX = 348
/** Room for a station's name inside what the toolbar, the hints and the panel leave free. */
const CLEAR = { top: 100, right: PANEL_PX + 60, bottom: 90, left: 60 }

export const FLIGHT_MS = 300

/** Where to move so `at` is in the clear, or null when it already is. */
export function reveal(view: Camera, size: Size, at: Point): Camera | null {
  const x = size.width / 2 + (at.x - view.x) * view.zoom
  const y = size.height / 2 + (at.y - view.y) * view.zoom
  if (x >= CLEAR.left && x <= size.width - CLEAR.right && y >= CLEAR.top && y <= size.height - CLEAR.bottom) return null
  return { x: at.x + PANEL_PX / 2 / view.zoom, y: at.y, zoom: view.zoom }
}

/** Cubic ease-out: off at once, then settles. */
export const easeFlight = (p: number) => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3
