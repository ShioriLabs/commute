import * as twgl from 'twgl.js'
import type { Shape } from '../scene/build-scene'
import { DISTANCE_RANGE } from '../scene/text'
import { buildBuffers, quadIndices, type Batch } from './buffers'
import { matrix, type Camera, type Size } from './camera'
import { GRID_FS, GRID_VS, SHAPE_FS, SHAPE_VS } from './shape-layer'
import { TEXT_FS, TEXT_VS } from './text-layer'

export type LayerName = 'ground' | 'under' | 'map' | 'over'

export interface Renderer {
  setLayer(name: LayerName, shapes: Shape[]): void
  /** `size` in CSS pixels; the canvas is resized to match. */
  /** `grid` is how far apart its dots are, or 0 for none. */
  draw(camera: Camera, size: Size, ratio: number, grid: number): void
  /** The map alone on white, as top-down RGBA rows. `camera.zoom` is pixels per world unit. */
  readTile(camera: Camera, size: Size): Uint8ClampedArray<ArrayBuffer>
  maxTile: number
  dispose(): void
}

interface Uploaded {
  shapes: twgl.VertexArrayInfo | null
  text: twgl.VertexArrayInfo | null
  buffers: twgl.BufferInfo[]
  batches: Batch[]
}

/** Null when the browser has no WebGL2. */
export function createRenderer(canvas: HTMLCanvasElement, atlas: TexImageSource): Renderer | null {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false })
  if (!gl) return null

  const shapeProgram = twgl.createProgramInfo(gl, [SHAPE_VS, SHAPE_FS])
  const textProgram = twgl.createProgramInfo(gl, [TEXT_VS, TEXT_FS])
  const gridProgram = twgl.createProgramInfo(gl, [GRID_VS, GRID_FS])
  const gridBuffer = twgl.createBufferInfoFromArrays(gl, {
    a_quad: { numComponents: 2, data: [-1, -1, 1, -1, -1, 1, 1, 1] },
    indices: { numComponents: 3, data: new Uint16Array([0, 1, 2, 2, 1, 3]) }
  })
  const gridVao = twgl.createVertexArrayInfo(gl, gridProgram, gridBuffer)
  const texture = twgl.createTexture(gl, {
    src: atlas as TexImageSource & twgl.TextureOptions['src'],
    min: gl.LINEAR,
    mag: gl.LINEAR,
    wrap: gl.CLAMP_TO_EDGE,
    auto: false
  })
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  gl.disable(gl.DEPTH_TEST)
  gl.disable(gl.CULL_FACE)

  const layers = new Map<LayerName, Uploaded>()

  function free(layer: Uploaded | undefined) {
    if (!layer) return
    gl!.bindVertexArray(null)
    for (const vao of [layer.shapes, layer.text]) if (vao?.vertexArrayObject) gl!.deleteVertexArray(vao.vertexArrayObject)
    for (const info of layer.buffers) {
      for (const a of Object.values(info.attribs ?? {})) if (a.buffer) gl!.deleteBuffer(a.buffer)
      if (info.indices) gl!.deleteBuffer(info.indices)
    }
  }

  function setLayer(name: LayerName, shapes: Shape[]) {
    free(layers.get(name))
    // Index buffers belong to whichever vertex array is bound; leave none bound.
    gl!.bindVertexArray(null)
    const { shapes: s, text: t, batches } = buildBuffers(shapes)
    const layer: Uploaded = { shapes: null, text: null, buffers: [], batches }
    if (s.count) {
      const info = twgl.createBufferInfoFromArrays(gl!, {
        a_quad: { numComponents: 2, data: s.quad },
        a_axis: { numComponents: 4, data: s.axis },
        a_radii: { numComponents: 2, data: s.radii },
        a_color: { numComponents: 4, data: s.color, normalize: true },
        indices: { numComponents: 3, data: quadIndices(s.count) }
      })
      layer.buffers.push(info)
      layer.shapes = twgl.createVertexArrayInfo(gl!, shapeProgram, info)
    }
    if (t.count) {
      const info = twgl.createBufferInfoFromArrays(gl!, {
        a_position: { numComponents: 2, data: t.position },
        a_uv: { numComponents: 2, data: t.uv },
        a_color: { numComponents: 4, data: t.color, normalize: true },
        a_expand: { numComponents: 1, data: t.expand },
        indices: { numComponents: 3, data: quadIndices(t.count) }
      })
      layer.buffers.push(info)
      layer.text = twgl.createVertexArrayInfo(gl!, textProgram, info)
    }
    gl!.bindVertexArray(null)
    layers.set(name, layer)
  }

  function drawLayer(name: LayerName, u_matrix: Float32Array, u_soft: number) {
    const layer = layers.get(name)
    if (!layer) return
    for (const { kind, first, count } of layer.batches) {
      const program = kind === 'shape' ? shapeProgram : textProgram
      gl!.useProgram(program.program)
      gl!.bindVertexArray((kind === 'shape' ? layer.shapes : layer.text)!.vertexArrayObject!)
      twgl.setUniforms(program, kind === 'shape'
        ? { u_matrix, u_soft }
        : { u_matrix, u_atlas: texture, u_range: DISTANCE_RANGE })
      gl!.drawElements(gl!.TRIANGLES, count * 6, gl!.UNSIGNED_INT, first * 24)
    }
  }

  function draw(camera: Camera, size: Size, ratio: number, grid: number) {
    const [width, height] = [Math.max(1, Math.round(size.width * ratio)), Math.max(1, Math.round(size.height * ratio))]
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width
      canvas.height = height
    }
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null)
    gl!.viewport(0, 0, width, height)
    gl!.clearColor(1, 1, 1, 1)
    gl!.clear(gl!.COLOR_BUFFER_BIT)
    const m = matrix(camera, size)
    const soft = 0.6 / (camera.zoom * ratio)
    drawLayer('ground', m, soft)
    if (grid) {
      let step = grid
      while (step * camera.zoom < 14) step *= 2
      gl!.useProgram(gridProgram.program)
      gl!.bindVertexArray(gridVao.vertexArrayObject!)
      twgl.setUniforms(gridProgram, { u_inverse: inverse(m), u_step: step, u_pixel: 1 / (camera.zoom * ratio) })
      gl!.drawElements(gl!.TRIANGLES, 6, gl!.UNSIGNED_SHORT, 0)
    }
    drawLayer('under', m, soft)
    drawLayer('map', m, soft)
    drawLayer('over', m, soft)
  }

  function readTile(camera: Camera, { width, height }: Size) {
    const target = twgl.createFramebufferInfo(gl!, [{ internalFormat: gl!.RGBA8 }], width, height)
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, target.framebuffer)
    gl!.viewport(0, 0, width, height)
    gl!.clearColor(1, 1, 1, 1)
    gl!.clear(gl!.COLOR_BUFFER_BIT)
    // Upside down, because readPixels returns the bottom row first.
    const m = matrix(camera, { width, height })
    m[4] = -m[4]
    m[7] = -m[7]
    drawLayer('ground', m, 0.6 / camera.zoom)
    drawLayer('map', m, 0.6 / camera.zoom)
    const pixels = new Uint8ClampedArray(width * height * 4)
    gl!.readPixels(0, 0, width, height, gl!.RGBA, gl!.UNSIGNED_BYTE, new Uint8Array(pixels.buffer))
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null)
    for (const a of target.attachments) gl!.deleteTexture(a as WebGLTexture)
    gl!.deleteFramebuffer(target.framebuffer)
    return pixels
  }

  return {
    setLayer,
    draw,
    readTile,
    maxTile: Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE) as number),
    dispose() {
      for (const layer of layers.values()) free(layer)
      layers.clear()
      gl.deleteTexture(texture)
      for (const p of [shapeProgram, textProgram, gridProgram]) gl.deleteProgram(p.program)
    }
  }
}

/** Inverse of a scale-and-move matrix from camera.ts. */
function inverse(m: Float32Array): Float32Array {
  return new Float32Array([1 / m[0], 0, 0, 0, 1 / m[4], 0, -m[6] / m[0], -m[7] / m[4], 1])
}
