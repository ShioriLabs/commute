import type { Renderer } from './gl/renderer'
import type { Scene } from './scene/build-scene'

const MARGIN = 80
// Chrome's limits for a 2D canvas.
const MAX_SIDE = 16384
const MAX_AREA = 16384 * 16384

export function exportSize(scene: Scene, scale: number): { width: number, height: number } | null {
  if (!scene.bounds) return null
  const { minX, minY, maxX, maxY } = scene.bounds
  return { width: Math.ceil((maxX - minX + MARGIN * 2) * scale), height: Math.ceil((maxY - minY + MARGIN * 2) * scale) }
}

export function fitsCanvas({ width, height }: { width: number, height: number }): boolean {
  return width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_AREA
}

/** Draws the map in tiles, so its size isn't limited by the GPU. */
export async function exportPng(renderer: Renderer, scene: Scene, scale: number): Promise<Blob> {
  const size = exportSize(scene, scale)
  if (!size) throw new Error('There is nothing to export yet')
  if (!fitsCanvas(size)) throw new Error('The map is too large at this scale')
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('The browser could not make an image this large')
  const tile = renderer.maxTile
  for (let y = 0; y < size.height; y += tile) {
    for (let x = 0; x < size.width; x += tile) {
      const width = Math.min(tile, size.width - x)
      const height = Math.min(tile, size.height - y)
      const camera = {
        x: scene.bounds!.minX - MARGIN + (x + width / 2) / scale,
        y: scene.bounds!.minY - MARGIN + (y + height / 2) / scale,
        zoom: scale
      }
      context.putImageData(new ImageData(renderer.readTile(camera, { width, height }), width, height), x, y)
    }
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The browser could not save an image this large')
  return blob
}
