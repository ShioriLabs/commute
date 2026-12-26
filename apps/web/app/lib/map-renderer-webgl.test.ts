import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Manifest, Tier, Transform } from './map-renderer'
import { createWebGLRenderer } from './map-renderer-webgl'

// The real renderer on a fake WebGL2 context, for texture memory. Keep the grid and sizes as in the
// shipped manifest.

const GRID = 8
const TILE_W = 1189.19625
const TILE_H = 840.86

const manifest: Manifest = {
  version: 'test',
  source: 'test',
  viewBox: [0, 0, TILE_W * GRID, TILE_H * GRID],
  grid: { rows: GRID, cols: GRID },
  tileSize: { w: TILE_W, h: TILE_H },
  raster: { format: 'webp', tiers: [0.5, 1, 2] }
}

interface FakeTexture {
  id: number
  deleted: boolean
}

interface FakeFramebuffer {
  id: number
  deleted: boolean
}

/** Hoisted, since the mock runs before this file. */
const { drawCalls } = vi.hoisted(() => ({
  drawCalls: [] as Array<{ blend: boolean, texture: unknown, desaturate?: number, fade?: number }>
}))

interface UploadRecord {
  textureId: number | null
  internalFormat: number
  format: number
  type: number
  width: number
  height: number
}

/** Records textures, their sizes and formats, and what is enabled. */
function createFakeGl() {
  let nextId = 1
  const textures: FakeTexture[] = []
  const framebuffers: FakeFramebuffer[] = []
  const blendEquations: number[] = []
  let bound: FakeTexture | null = null
  let boundFramebuffer: FakeFramebuffer | null = null
  const enabled = new Set<number>()
  const uploads: UploadRecord[] = []
  let drawElementsCalls = 0

  const gl = {
    RGBA: 0x1908, RGB: 0x1907, RGB565: 0x8d62, UNSIGNED_BYTE: 0x1401,
    UNSIGNED_SHORT_5_6_5: 0x8363, UNSIGNED_SHORT: 0x1403, TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601, LINEAR_MIPMAP_LINEAR: 0x2703, CLAMP_TO_EDGE: 0x812f,
    COLOR_BUFFER_BIT: 0x4000, BLEND: 0x0be2, ONE: 1, ONE_MINUS_SRC_ALPHA: 0x0303,
    TRIANGLE_STRIP: 5, TRIANGLES: 4, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241,
    // The mask's R8 target.
    FRAMEBUFFER: 0x8d40, COLOR_ATTACHMENT0: 0x8ce0, FRAMEBUFFER_COMPLETE: 0x8cd5,
    R8: 0x8229, RED: 0x1903, MAX: 0x8008, FUNC_ADD: 0x8006,

    createTexture() {
      const t: FakeTexture = { id: nextId++, deleted: false }
      textures.push(t)
      return t as unknown as WebGLTexture
    },
    deleteTexture(t: WebGLTexture | null) {
      if (t) (t as unknown as FakeTexture).deleted = true
    },
    bindTexture(_target: number, t: WebGLTexture | null) {
      bound = t as unknown as FakeTexture | null
    },
    isContextLost: () => false,
    getExtension: () => null,
    getParameter: () => 1,
    /** The placeholder passes a size, a tile passes a bitmap. Tell them apart by the number of arguments. */
    texImage2D(...args: unknown[]) {
      const record: UploadRecord = args.length >= 9
        ? {
            textureId: bound?.id ?? null,
            internalFormat: args[2] as number,
            format: args[6] as number,
            type: args[7] as number,
            width: args[3] as number,
            height: args[4] as number
          }
        : {
            textureId: bound?.id ?? null,
            internalFormat: args[2] as number,
            format: args[3] as number,
            type: args[4] as number,
            width: (args[5] as { width: number }).width,
            height: (args[5] as { height: number }).height
          }
      uploads.push(record)
    },
    texParameteri() {}, texParameterf() {}, pixelStorei() {},
    generateMipmap() {}, viewport() {}, clearColor() {}, clear() {},
    enable(cap: number) { enabled.add(cap) },
    disable(cap: number) { enabled.delete(cap) },
    blendFunc() {}, useProgram() {},
    /** Records blendEquation, which stays set. */
    createFramebuffer() {
      const f: FakeFramebuffer = { id: nextId++, deleted: false }
      framebuffers.push(f)
      return f as unknown as WebGLFramebuffer
    },
    deleteFramebuffer(f: WebGLFramebuffer | null) {
      if (f) (f as unknown as FakeFramebuffer).deleted = true
    },
    bindFramebuffer(_target: number, f: WebGLFramebuffer | null) {
      boundFramebuffer = f as unknown as FakeFramebuffer | null
    },
    framebufferTexture2D() {},
    checkFramebufferStatus: () => 0x8cd5,
    blendEquation(mode: number) { blendEquations.push(mode) },
    createBuffer: () => ({}), deleteBuffer() {},
    createVertexArray: () => ({}), deleteVertexArray() {}, bindVertexArray() {},
    drawElements() { drawElementsCalls++ },
    // For the drawBufferInfo mock.
    __isEnabled: (cap: number) => enabled.has(cap),
    __framebuffers: () => framebuffers,
    __blendEquations: () => blendEquations,
    __boundFramebuffer: () => boundFramebuffer
  }

  return {
    gl: gl as unknown as WebGL2RenderingContext,
    liveTextures: () => textures.filter(t => !t.deleted).length,
    totalCreated: () => textures.length,
    // Without the 1x1 placeholder.
    tileUploads: () => uploads.filter(u => u.width > 1 || u.height > 1),
    isEnabled: (cap: number) => enabled.has(cap),
    drawElementsCalls: () => drawElementsCalls,
    liveFramebuffers: () => framebuffers.filter(f => !f.deleted).length,
    blendEquations: () => blendEquations
  }
}

/** Holds loads open. Null loads at once. */
const { deferredLoads } = vi.hoisted(() => ({
  deferredLoads: {
    current: null as null | {
      pending: Array<() => void>
      started: number
    }
  }
}))

// No network or decoding here, so return a bitmap of the right size.
vi.mock('./map-renderer-tile-source', () => ({
  createTileSource: () => ({
    loadTile: async (_r: number, _c: number, tier: Tier) => {
      const gate = deferredLoads.current
      if (gate) {
        gate.started++
        await new Promise<void>(resolve => gate.pending.push(resolve))
      }
      return {
        bitmap: {
          width: Math.round(TILE_W * tier),
          height: Math.round(TILE_H * tier),
          close: () => {}
        } as unknown as ImageBitmap,
        opaque: true
      }
    },
    loadPreview: async () => ({
      width: 1280,
      height: 905,
      close: () => {}
    } as unknown as ImageBitmap),
    dispose: () => {}
  })
}))

/** Stubbed, but records uniforms, draws and a_alpha. Every a_alpha array of the mask, in order. */
const maskAlphaBuilds: number[][] = []

vi.mock('twgl.js', () => {
  let lastTexture: unknown = null
  // A uniform stays set, as in GL.
  let lastDesaturate: number | undefined
  let lastFade: number | undefined
  return {
    createProgramInfo: () => ({ program: {}, uniformSetters: {}, attribSetters: {} }),
    createBufferInfoFromArrays: (_gl: unknown, arrays: Record<string, { data?: ArrayLike<number> }>) => {
      if (arrays.a_alpha?.data) maskAlphaBuilds.push(Array.from(arrays.a_alpha.data))
      return { attribs: {}, numElements: 4 }
    },
    createVertexArrayInfo: () => ({ vertexArrayObject: {}, numElements: 4 }),
    setBuffersAndAttributes: () => {},
    setUniforms: (_programInfo: unknown, uniforms: Record<string, unknown>) => {
      if ('u_texture' in uniforms) lastTexture = uniforms.u_texture
      if ('u_desaturate' in uniforms) lastDesaturate = uniforms.u_desaturate as number
      if ('u_fade' in uniforms) lastFade = uniforms.u_fade as number
    },
    drawBufferInfo: (gl: { __isEnabled?: (cap: number) => boolean }) => {
      drawCalls.push({
        blend: gl.__isEnabled?.(0x0be2) ?? false,
        texture: lastTexture,
        desaturate: lastDesaturate,
        fade: lastFade
      })
    }
  }
})

function createCanvas(gl: WebGL2RenderingContext): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    isConnected: true,
    getContext: () => gl
  } as unknown as HTMLCanvasElement
}

/** Shows every tile. */
function wholeMapTransform(scale: number): Transform {
  return { tx: 0, ty: 0, scale }
}

/** Shows only this tile. */
function transformOverTile(row: number, col: number, scale: number, vw: number, vh: number): Transform {
  return {
    tx: -(col * TILE_W + TILE_W / 2) * scale + vw / 2,
    ty: -(row * TILE_H + TILE_H / 2) * scale + vh / 2,
    scale
  }
}

/** Loads finish after the draw. */
const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0))

function setup() {
  const fake = createFakeGl()
  const canvas = createCanvas(fake.gl)
  const renderer = createWebGLRenderer(canvas, manifest, '/maps/test/', () => {})
  return { ...fake, renderer }
}

beforeEach(() => {
  drawCalls.length = 0
  deferredLoads.current = null
})

describe('webgl tile memory', () => {
  it('holds only the visible tiles after panning across the map', async () => {
    const { renderer, liveTextures } = setup()
    const vw = 360
    const vh = 780
    const scale = 0.2

    // Every tile, one at a time.
    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        renderer.draw(transformOverTile(r, c, scale, vw, vh), vw, vh, 3, 2)
        await flush()
      }
    }
    // One more frame, to clean up.
    renderer.draw(transformOverTile(3, 3, scale, vw, vh), vw, vh, 3, 2)

    // One per tile, and the placeholder.
    expect(liveTextures()).toBe(renderer.tileStats().count + 1)
    // Seeing every tile must never keep every tile.
    expect(renderer.tileStats().count).toBeLessThan((GRID * GRID) / 2)
  })

  it('keeps resident bytes under the budget', async () => {
    const { renderer } = setup()
    const vw = 360
    const vh = 780

    for (let r = 0; r < GRID; r++) {
      for (let c = 0; c < GRID; c++) {
        renderer.draw(transformOverTile(r, c, 0.2, vw, vh), vw, vh, 3, 2)
        await flush()
      }
    }
    renderer.draw(transformOverTile(3, 3, 0.2, vw, vh), vw, vh, 3, 2)

    // Within 192 MB. It used to be about 683.
    expect(renderer.tileStats().bytes).toBeLessThanOrEqual(192 * 1024 * 1024)
  })

  it('does not evict tiles that are currently on screen', async () => {
    const { renderer } = setup()
    // All 8 columns must fit.
    const t = wholeMapTransform(0.03)

    // Everything is visible, so nothing may go.
    renderer.draw(t, 360, 780, 3, 1)
    await flush()
    renderer.draw(t, 360, 780, 3, 1)

    expect(renderer.tileStats().count).toBe(GRID * GRID)
  })

  // The app never zooms out this far today.
  it('loads no tiles at all when zoomed out far enough for the preview', async () => {
    const fake = createFakeGl()
    const renderer = createWebGLRenderer(
      createCanvas(fake.gl),
      { ...manifest, preview: { url: 'preview.webp', w: 1280, h: 905 } },
      '/maps/test/',
      () => {}
    )
    const vw = 360
    const vh = 780
    const mapW = TILE_W * GRID
    const minScale = Math.min(vw / mapW, vh / (TILE_H * GRID))

    // The whole map on the screen.
    renderer.draw({ tx: 0, ty: 0, scale: minScale }, vw, vh, 3, 1)
    await flush()
    renderer.draw({ tx: 0, ty: 0, scale: minScale }, vw, vh, 3, 1)

    expect(renderer.tileStats().bytes).toBe(0)
    expect(renderer.tileStats().count).toBe(0)
  })

  it('still loads tiles once zoomed past the preview threshold', async () => {
    const fake = createFakeGl()
    const renderer = createWebGLRenderer(
      createCanvas(fake.gl),
      { ...manifest, preview: { url: 'preview.webp', w: 1280, h: 905 } },
      '/maps/test/',
      () => {}
    )
    const vw = 360
    const vh = 780

    // The preview would look soft here.
    renderer.draw(transformOverTile(1, 1, 0.34, vw, vh), vw, vh, 3, 2)
    await flush()
    renderer.draw(transformOverTile(1, 1, 0.34, vw, vh), vw, vh, 3, 2)

    expect(renderer.tileStats().bytes).toBeGreaterThan(0)
  })

  it('drops off-screen tiles held at a finer tier than the view needs', async () => {
    const { renderer } = setup()
    const vw = 360
    const vh = 780

    // Tier 2, deep in a corner.
    renderer.draw(transformOverTile(0, 0, 0.2, vw, vh), vw, vh, 3, 2)
    await flush()
    renderer.draw(transformOverTile(0, 0, 0.2, vw, vh), vw, vh, 3, 2)
    const zoomedBytes = renderer.tileStats().bytes
    expect(zoomedBytes).toBeGreaterThan(0)

    // Out again. Tier 2 must go where it isn't visible.
    renderer.draw(wholeMapTransform(0.05), 360, 780, 3, 1)
    await flush()
    renderer.draw(wholeMapTransform(0.05), 360, 780, 3, 1)

    // Visible tiles keep tier 2, or they flash.
    const tier1TileBytes = Math.round(Math.round(TILE_W) * Math.round(TILE_H) * 2 * (4 / 3))
    const tier2TileBytes = Math.round(Math.round(TILE_W * 2) * Math.round(TILE_H * 2) * 2 * (4 / 3))
    const allTiles = GRID * GRID
    expect(renderer.tileStats().bytes)
      .toBeLessThanOrEqual(tier1TileBytes * (allTiles - 2) + tier2TileBytes * 2)

    // Now it is off screen and must go too, or memory leaks.
    const away = transformOverTile(GRID - 1, GRID - 1, 0.05, vw, vh)
    renderer.draw(away, vw, vh, 3, 1)
    await flush()
    renderer.draw(away, vw, vh, 3, 1)

    expect(renderer.tileStats().bytes).toBeLessThanOrEqual(tier1TileBytes * allTiles)
  })
})

describe('webgl draw pass', () => {
  const PREVIEW = { url: 'preview.webp', w: 1280, h: 905 }

  function setupWithPreview() {
    const fake = createFakeGl()
    const renderer = createWebGLRenderer(
      createCanvas(fake.gl),
      { ...manifest, preview: PREVIEW },
      '/maps/test/',
      () => {}
    )
    return { ...fake, renderer }
  }

  it('draws the preview alone while tiles are still blank', async () => {
    const { renderer } = setupWithPreview()
    const vw = 360
    const vh = 780
    const t = transformOverTile(1, 1, 0.34, vw, vh)

    // The first frame, before anything has loaded.
    renderer.draw(t, vw, vh, 2, 2)
    // Draw nothing yet, not even the placeholder.
    expect(drawCalls).toHaveLength(0)

    await flush()
    drawCalls.length = 0
    renderer.draw(t, vw, vh, 2, 2)

    // Only real tiles, never the placeholder.
    expect(drawCalls.length).toBeGreaterThan(0)
    for (const call of drawCalls) expect(call.texture).not.toBeNull()
  })

  it('never paints an opaque placeholder over the preview', async () => {
    const { renderer } = setupWithPreview()
    const vw = 360
    const vh = 780
    const t = transformOverTile(1, 1, 0.34, vw, vh)

    // The preview, with its tiles released.
    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    renderer.releaseTiles()

    drawCalls.length = 0
    renderer.draw(t, vw, vh, 2, 2)

    // Only the preview; blank tiles must not cover it.
    expect(drawCalls).toHaveLength(1)
  })

  it('draws blank tiles only when the hitbox debug flag is on', async () => {
    const { renderer } = setupWithPreview()
    const vw = 360
    const vh = 780
    const t = transformOverTile(1, 1, 0.34, vw, vh)

    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    renderer.releaseTiles()
    renderer.setDebugHitboxes(true)

    drawCalls.length = 0
    renderer.draw(t, vw, vh, 2, 2)

    // The preview and a placeholder per tile, for author mode.
    expect(drawCalls.length).toBeGreaterThan(1)
    // It is translucent.
    expect(drawCalls[drawCalls.length - 1].blend).toBe(true)
  })

  it('draws opaque tiles with blending off', async () => {
    const { renderer } = setup()
    const vw = 360
    const vh = 780
    const t = transformOverTile(1, 1, 0.34, vw, vh)

    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    drawCalls.length = 0
    renderer.draw(t, vw, vh, 2, 2)

    // The tiles have no alpha, so never blend them.
    expect(drawCalls.length).toBeGreaterThan(0)
    for (const call of drawCalls) expect(call.blend).toBe(false)
  })

  it('keeps blending on for the spotlight overlay', async () => {
    const { renderer } = setup()
    const vw = 360
    const vh = 780
    const t = transformOverTile(1, 1, 0.34, vw, vh)

    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    drawCalls.length = 0
    renderer.draw(t, vw, vh, 2, 2, {
      ax: 0,
      ay: 0,
      bx: 10,
      by: 10,
      r: 5,
      cr: 5,
      color: [1, 0, 0],
      fadeAlpha: 0.5,
      ringProgress: 1
    })

    // The halo needs blending, which draw() turns off for tiles.
    const last = drawCalls[drawCalls.length - 1]
    expect(last.blend).toBe(true)
  })

  it('never runs more than two tile loads at once', async () => {
    const gate = { pending: [] as Array<() => void>, started: 0 }
    deferredLoads.current = gate
    const { renderer } = setup()
    const vw = 360
    const vh = 780

    // Every tile wants tier 2 at once.
    renderer.draw(wholeMapTransform(0.05), vw, vh, 2, 2)
    await flush()

    expect(gate.started).toBe(2)

    // Each one done frees one slot.
    gate.pending.shift()!()
    await flush()
    expect(gate.started).toBe(3)
  })

  it('uploads at most one tile per frame', async () => {
    const gate = { pending: [] as Array<() => void>, started: 0 }
    deferredLoads.current = gate
    const { renderer, tileUploads } = setup()
    const vw = 360
    const vh = 780
    const t = wholeMapTransform(0.05)

    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    // So several are waiting.
    for (let i = 0; i < 4; i++) {
      gate.pending.shift()?.()
      await flush()
    }
    expect(tileUploads().length).toBe(0)

    // One per frame.
    renderer.draw(t, vw, vh, 2, 2)
    expect(tileUploads().length).toBe(1)
    renderer.draw(t, vw, vh, 2, 2)
    expect(tileUploads().length).toBe(2)
  })

  it('asks for another frame while uploads are still pending', async () => {
    const gate = { pending: [] as Array<() => void>, started: 0 }
    deferredLoads.current = gate
    const fake = createFakeGl()
    let dirtyCalls = 0
    const renderer = createWebGLRenderer(
      createCanvas(fake.gl),
      manifest,
      '/maps/test/',
      () => { dirtyCalls++ }
    )
    const vw = 360
    const vh = 780
    const t = wholeMapTransform(0.03)

    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    // Two waiting, one per frame.
    gate.pending.shift()?.()
    await flush()
    gate.pending.shift()?.()
    await flush()

    dirtyCalls = 0
    renderer.draw(t, vw, vh, 2, 2)

    // Ask for another frame, or they are never uploaded.
    expect(dirtyCalls).toBeGreaterThan(0)
  })

  it('cancels queued loads for tiles the view has left', async () => {
    const gate = { pending: [] as Array<() => void>, started: 0 }
    deferredLoads.current = gate
    const { renderer } = setup()
    const vw = 360
    const vh = 780

    // Queue everything, then move away.
    renderer.draw(wholeMapTransform(0.05), vw, vh, 2, 2)
    await flush()
    const startedWhileWide = gate.started

    renderer.draw(transformOverTile(0, 0, 0.2, vw, vh), vw, vh, 2, 2)
    await flush()

    // The cancelled ones must not start, nor stay pending.
    while (gate.pending.length > 0) gate.pending.shift()!()
    await flush()
    renderer.draw(transformOverTile(0, 0, 0.2, vw, vh), vw, vh, 2, 2)
    await flush()
    renderer.draw(transformOverTile(0, 0, 0.2, vw, vh), vw, vh, 2, 2)

    // Only the corner's tiles remain.
    expect(gate.started).toBeLessThan(16)
    expect(startedWhileWide).toBe(2)
    expect(renderer.tileStats().count).toBeLessThan(8)
  })

  it('drops a decoded tile rather than uploading it into a released entry', async () => {
    const gate = { pending: [] as Array<() => void>, started: 0 }
    deferredLoads.current = gate
    const { renderer, tileUploads } = setup()
    const vw = 360
    const vh = 780
    const t = transformOverTile(1, 1, 0.34, vw, vh)

    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    // Never upload into a released tile.
    renderer.releaseTiles()
    while (gate.pending.length > 0) gate.pending.shift()!()
    await flush()
    renderer.draw(t, vw, vh, 2, 2)

    expect(tileUploads()).toHaveLength(0)
  })

  it('uploads opaque tiles as RGB565', async () => {
    const { renderer, tileUploads } = setup()
    const vw = 360
    const vh = 780
    const t = transformOverTile(1, 1, 0.34, vw, vh)

    // The first queues it, the second uploads it.
    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    renderer.draw(t, vw, vh, 2, 2)

    // Half the memory of 32-bit.
    const uploads = tileUploads()
    expect(uploads.length).toBeGreaterThan(0)
    for (const upload of uploads) {
      expect(upload.internalFormat).toBe(0x8d62) // RGB565
      expect(upload.format).toBe(0x1907) // RGB
      expect(upload.type).toBe(0x8363) // UNSIGNED_SHORT_5_6_5
    }
  })
})

describe('webgl route overlay', () => {
  const overlay = {
    segments: [
      { ax: 0, ay: 0, bx: 100, by: 0, r: 7, color: [1, 0, 0] as [number, number, number], kind: 'ride' as const },
      { ax: 100, ay: 0, bx: 200, by: 0, r: 7, color: [0, 0, 1] as [number, number, number], kind: 'ride' as const }
    ],
    pins: [
      { x: 0, y: 0, kind: 'origin' as const },
      { x: 200, y: 0, kind: 'destination' as const }
    ]
  }

  it('draws one ranged call per color run when a route frame is passed', () => {
    const { renderer, drawElementsCalls } = setup()
    renderer.setRouteOverlay(overlay)
    renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1, null, { alpha: 1, scrimAlpha: 0.2, desaturate: 0, fade: 0.6 })
    // White, red, blue, then the pins, which never merge: at least 5.
    expect(drawElementsCalls()).toBeGreaterThanOrEqual(5)
  })

  it('draws nothing extra when the overlay is cleared or the frame is absent', () => {
    const { renderer, drawElementsCalls } = setup()
    renderer.setRouteOverlay(overlay)
    renderer.setRouteOverlay(null)
    renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1, null, { alpha: 1, scrimAlpha: 0.2, desaturate: 0, fade: 0.6 })
    renderer.setRouteOverlay(overlay)
    renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1)
    expect(drawElementsCalls()).toBe(0)
  })

  it('survives dispose with a route overlay set', () => {
    const { renderer } = setup()
    renderer.setRouteOverlay(overlay)
    expect(() => renderer.dispose()).not.toThrow()
  })

  // Set in three places. A missed one keeps the old value.
  describe('tile desaturation', () => {
    const drawnTiles = () => drawCalls.filter(c => c.texture !== null && c.texture !== undefined)

    it('sets it on every textured draw while a route is up', async () => {
      const { renderer } = setup()
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1)
      await flush()
      drawCalls.length = 0
      renderer.setRouteOverlay(overlay)
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1, null, { alpha: 1, scrimAlpha: 0, desaturate: 0.85, fade: 0.6 })
      expect(drawnTiles().length).toBeGreaterThan(0)
      for (const call of drawnTiles()) {
        expect(call.desaturate).toBe(0.85)
        expect(call.fade).toBe(0.6)
      }
    })

    it('returns the map to full colour once the route is gone', async () => {
      const { renderer } = setup()
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1)
      await flush()
      renderer.setRouteOverlay(overlay)
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1, null, { alpha: 1, scrimAlpha: 0, desaturate: 0.85, fade: 0.6 })
      drawCalls.length = 0
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1)
      expect(drawnTiles().length).toBeGreaterThan(0)
      for (const call of drawnTiles()) {
        expect(call.desaturate).toBe(0)
        expect(call.fade).toBe(0)
      }
    })

    // Apart from the overlay's alpha: pins can be drawn before the line.
    it('greys the map for a dim still ramping out after the capsules have gone', async () => {
      const { renderer } = setup()
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1)
      await flush()
      drawCalls.length = 0
      renderer.setRouteOverlay(overlay)
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1, null, { alpha: 0, scrimAlpha: 0, desaturate: 0.4, fade: 0.3 })
      expect(drawnTiles().length).toBeGreaterThan(0)
      for (const call of drawnTiles()) {
        expect(call.desaturate).toBeCloseTo(0.4)
        expect(call.fade).toBeCloseTo(0.3)
      }
    })

    it('leaves the map alone for a pins-only overlay that asks for no dim', async () => {
      const { renderer } = setup()
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1)
      await flush()
      drawCalls.length = 0
      renderer.setRouteOverlay(overlay)
      // Pins only, so no fade.
      renderer.draw(wholeMapTransform(0.2), 360, 780, 3, 1, null, { alpha: 1, scrimAlpha: 0, desaturate: 0, fade: 0 })
      expect(drawnTiles().length).toBeGreaterThan(0)
      for (const call of drawnTiles()) {
        expect(call.desaturate).toBe(0)
        expect(call.fade).toBe(0)
      }
    })
  })
})

// Its lifecycle only; there are no pixels here.
describe('webgl cutout mask', () => {
  const vw = 360
  const vh = 780
  const station = {
    ax: 0, ay: 0, bx: 10, by: 10, r: 5, cr: 5,
    color: [1, 0, 0] as [number, number, number],
    fadeAlpha: 0.6,
    ringProgress: 1
  }

  it('allocates nothing while there is no cutout', async () => {
    const { renderer, liveFramebuffers } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    renderer.draw(t, vw, vh, 2, 2)
    await flush()
    // Nothing selected, so no target.
    expect(liveFramebuffers()).toBe(0)
  })

  it('allocates once a cutout appears, and reuses it', async () => {
    const { renderer, liveFramebuffers } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    renderer.draw(t, vw, vh, 2, 2, station)
    await flush()
    expect(liveFramebuffers()).toBe(1)
    // The same shapes, so nothing new.
    renderer.draw(t, vw, vh, 2, 2, station)
    await flush()
    expect(liveFramebuffers()).toBe(1)
  })

  // The mask must see a change of alpha alone, or the fade never happens.
  it('rebuilds the mask when only a cutout alpha has changed', async () => {
    maskAlphaBuilds.length = 0
    const { renderer } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    /** mapTreatment turns it into each cut's alpha. */
    const isolate = (openProgress: number) => ({
      shapes: [{ ax: 0, ay: 0, bx: 400, by: 0, r: 20, cr: 6 }],
      fadeAlpha: 0.6,
      openProgress
    })
    renderer.draw(t, vw, vh, 2, 2, undefined, undefined, isolate(0.2))
    await flush()
    renderer.draw(t, vw, vh, 2, 2, undefined, undefined, isolate(0.8))
    await flush()
    /** Two alphas. Loosely, since they are Float32. */
    const alphas = maskAlphaBuilds.map(a => a[0])
    expect(alphas.some(a => Math.abs(a - 0.2) < 1e-6)).toBe(true)
    expect(alphas.some(a => Math.abs(a - 0.8) < 1e-6)).toBe(true)
  })

  it('reuses the mask when nothing about the cutout changed', async () => {
    maskAlphaBuilds.length = 0
    const { renderer } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    const isolate = {
      shapes: [{ ax: 0, ay: 0, bx: 400, by: 0, r: 20, cr: 6 }],
      fadeAlpha: 0.6,
      openProgress: 0.5
    }
    renderer.draw(t, vw, vh, 2, 2, undefined, undefined, isolate)
    await flush()
    const after = maskAlphaBuilds.length
    renderer.draw(t, vw, vh, 2, 2, undefined, undefined, isolate)
    await flush()
    expect(maskAlphaBuilds.length).toBe(after)
  })

  it('defaults a cutout with no alpha to fully punched', async () => {
    maskAlphaBuilds.length = 0
    const { renderer } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    renderer.draw(t, vw, vh, 2, 2, station)
    await flush()
    expect(maskAlphaBuilds.at(-1)?.every(a => a === 1)).toBe(true)
  })

  it('restores the blend equation after the mask pass', async () => {
    const { renderer, blendEquations } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    renderer.draw(t, vw, vh, 2, 2, station)
    await flush()
    // Set it back, since it stays.
    const seen = blendEquations()
    expect(seen.length).toBeGreaterThan(0)
    expect(seen[seen.length - 1]).toBe(0x8006) // FUNC_ADD
  })

  it('hands the target back with the tiles', async () => {
    const { renderer, liveFramebuffers } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    renderer.draw(t, vw, vh, 2, 2, station)
    await flush()
    expect(liveFramebuffers()).toBe(1)
    // The largest after the tiles.
    renderer.releaseTiles()
    expect(liveFramebuffers()).toBe(0)
  })

  it('frees the target on dispose', async () => {
    const { renderer, liveFramebuffers } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    renderer.draw(t, vw, vh, 2, 2, station)
    await flush()
    renderer.dispose()
    expect(liveFramebuffers()).toBe(0)
  })

  it('isolating a line draws its shapes without allocating per shape', async () => {
    const { renderer, liveFramebuffers } = setup()
    const t = transformOverTile(1, 1, 0.34, vw, vh)
    const shapes = Array.from({ length: 120 }, (_, i) => ({
      ax: i * 10, ay: 0, bx: i * 10 + 8, by: 0, r: 12.5, cr: 12.5
    }))
    renderer.draw(t, vw, vh, 2, 2, null, null, { shapes, fadeAlpha: 0.6 })
    await flush()
    // One target for any number of shapes.
    expect(liveFramebuffers()).toBe(1)
  })
})
