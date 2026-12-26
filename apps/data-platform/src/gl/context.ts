/** WebGL2 context, or null when unavailable. Test with `xvfb-run -a` and a headed browser. */
export interface GLContext {
  gl: WebGL2RenderingContext
}

export function createGL(canvas: HTMLCanvasElement): GLContext | null {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: true,
    // Drawn back to front, so no depth buffer.
    depth: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance'
  })

  if (!gl) return null
  return { gl }
}
