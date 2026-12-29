import type { Point } from '../model/types'

/** World point at the middle of the view, and CSS pixels per world unit. */
export interface Camera { x: number, y: number, zoom: number }
export interface Size { width: number, height: number }

/** How far any map zooms out. Larger ones go on until they fit. */
export const MIN_ZOOM = 0.05
export const MAX_ZOOM = 8

export function toWorld(c: Camera, size: Size, screen: Point): Point {
  return { x: c.x + (screen.x - size.width / 2) / c.zoom, y: c.y + (screen.y - size.height / 2) / c.zoom }
}

/** `whole` is the zoom at which the map fits. */
export function zoomAt(c: Camera, size: Size, screen: Point, factor: number, whole: number): Camera {
  const zoom = Math.max(Math.min(MIN_ZOOM, whole, c.zoom), Math.min(MAX_ZOOM, c.zoom * factor))
  const p = toWorld(c, size, screen)
  return { x: p.x - (screen.x - size.width / 2) / zoom, y: p.y - (screen.y - size.height / 2) / zoom, zoom }
}

/** How much a turn of the wheel zooms. A trackpad pinch arrives as a wheel with ctrlKey. */
export function wheelFactor(e: WheelEvent): number {
  const lines = e.deltaMode === 1 ? 16 : 1
  return Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.0015))
}

export function fit(bounds: { minX: number, minY: number, maxX: number, maxY: number }, size: Size, margin = 60): Camera {
  const inside = (side: number) => side - 2 * Math.min(margin, side / 4)
  const zoom = Math.min(
    inside(size.width) / (bounds.maxX - bounds.minX),
    inside(size.height) / (bounds.maxY - bounds.minY),
    1.2
  )
  return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2, zoom: zoom > 0 ? zoom : MIN_ZOOM }
}

/** Column-major world-to-clip matrix. `size` in the same pixels as `zoom`. */
export function matrix(c: Camera, size: Size): Float32Array {
  const sx = 2 * c.zoom / size.width
  const sy = -2 * c.zoom / size.height
  return new Float32Array([sx, 0, 0, 0, sy, 0, -c.x * sx, -c.y * sy, 1])
}
