import atlasUrl from '../assets/glyph-atlas.png'
import { createRenderer, type Renderer } from './renderer'

/**
 * Loads the letters, then hands over a renderer. Hands over null when the GPU
 * drops it, and a new, empty one when it comes back. Returns how to stop.
 */
export function openRenderer(canvas: HTMLCanvasElement, onChange: (renderer: Renderer | null) => void, onError: (message: string) => void): () => void {
  let current: Renderer | null = null
  let gone = false
  const image = new Image()
  image.src = atlasUrl
  const start = () => {
    if (gone) return
    current = createRenderer(canvas, image)
    if (!current) onError('This browser can’t draw the map: it has no WebGL2, or it is turned off')
    onChange(current)
  }
  const lost = (e: Event) => {
    // Without this the browser never gives the context back.
    e.preventDefault()
    current = null
    onChange(null)
  }
  canvas.addEventListener('webglcontextlost', lost)
  canvas.addEventListener('webglcontextrestored', start)
  image.decode().then(start, () => !gone && onError('The map’s letters could not be loaded, so try reloading the page'))
  return () => {
    gone = true
    canvas.removeEventListener('webglcontextlost', lost)
    canvas.removeEventListener('webglcontextrestored', start)
    current?.dispose()
  }
}
