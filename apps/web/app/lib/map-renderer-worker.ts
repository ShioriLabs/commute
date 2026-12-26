/// <reference lib="webworker" />
// Turns SVG text into a bitmap off the main thread, for tiers without a WebP. The page fetches it,
// to use its cache.

export interface RasterizeRequest {
  id: number
  svgText: string
  w: number
  h: number
}

export interface RasterizeSuccess {
  id: number
  bitmap: ImageBitmap
}

export interface RasterizeFailure {
  id: number
  error: string
}

export type RasterizeResponse = RasterizeSuccess | RasterizeFailure

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.addEventListener('message', async (event: MessageEvent<RasterizeRequest>) => {
  const { id, svgText, w, h } = event.data
  try {
    const blob = new Blob([svgText], { type: 'image/svg+xml' })
    // Resizes while decoding, off the main thread.
    const bitmap = await createImageBitmap(blob, {
      resizeWidth: w,
      resizeHeight: h,
      resizeQuality: 'high'
    })
    const response: RasterizeSuccess = { id, bitmap }
    ctx.postMessage(response, [bitmap])
  } catch (err) {
    const response: RasterizeFailure = {
      id,
      error: err instanceof Error ? err.message : String(err)
    }
    ctx.postMessage(response)
  }
})
