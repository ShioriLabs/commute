import type { Renderer } from '../gl/renderer'
import type { Scene } from '../scene/build-scene'

/** The longest side Chrome's 2D canvas allows. A square this size is also its largest area. */
export const MAX_SIDE = 16384

export function exportSize(scene: Scene, scale: number): { width: number, height: number } | null {
  if (!scene.page) return null
  const { minX, minY, maxX, maxY } = scene.page
  // Rounded first, or the largest scale could end up a pixel over.
  const pixels = (length: number) => Math.ceil(Number((length * scale).toFixed(3)))
  return { width: pixels(maxX - minX), height: pixels(maxY - minY) }
}

/** The usual scales, up to the one where the longest side reaches the limit. */
export function exportScales(scene: Scene): number[] {
  if (!scene.page) return []
  const { minX, minY, maxX, maxY } = scene.page
  const largest = MAX_SIDE / Math.max(maxX - minX, maxY - minY)
  const usual = [1, 2, 4].filter(scale => scale <= largest)
  return usual.length < 3 && usual.at(-1) !== largest ? [...usual, largest] : usual
}

/** Draws the map in tiles, so its size isn't limited by the GPU. */
export async function exportPng(renderer: Renderer, scene: Scene, scale: number): Promise<Blob> {
  const size = exportSize(scene, scale)
  if (!size) throw new Error('There is nothing to export yet')
  if (Math.max(size.width, size.height) > MAX_SIDE) throw new Error('The map is too large at this scale')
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
        x: scene.page!.minX + (x + width / 2) / scale,
        y: scene.page!.minY + (y + height / 2) / scale,
        zoom: scale
      }
      context.putImageData(new ImageData(renderer.readTile(camera, { width, height }), width, height), x, y)
    }
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('The browser could not save an image this large')
  return blob
}
