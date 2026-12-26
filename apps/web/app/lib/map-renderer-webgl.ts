import * as twgl from 'twgl.js'
import type { CutShape, LineIsolateOverlay, Manifest, Point, Renderer, RouteDrawItem, RouteOverlay, RouteOverlayFrame, SelectionOverlay, Tier, TileStats, Transform } from './map-renderer'
import {
  PHONE_TILE_BUDGET_CEILING_BYTES,
  RING_WIDTH_WORLD,
  mapTreatment,
  pointCornerRadius,
  ringOffsetWorld,
  routeDrawItems,
  tileBudgetBytes,
  tileKey
} from './map-renderer'
import { createTileSource } from './map-renderer-tile-source'
import { MAX_IMPULSES, PRESS_PULL, PRESS_SHADE, RIPPLE_AMPLITUDE_PX, RIPPLE_MAX_RADIUS_PX, RIPPLE_WIDTH_PX, type SurfaceImpulse } from './map-surface-impulse'

/**
 * Tap feedback: the finished frame through a warp. Only while an impulse is live. See
 * map-surface-impulse.ts.
 */
const SURFACE_VS = `#version 300 es
in vec2 a_position;
void main() {
  gl_Position = vec4(a_position * 2.0 - 1.0, 0.0, 1.0);
}
`

const SURFACE_FS = `#version 300 es
precision highp float;
uniform sampler2D u_scene;
uniform vec2 u_viewportPx;
uniform float u_dpr;
uniform int u_count;
// xy: centre in device px (y up). z: press radius. w: ripple progress or press depth.
uniform vec4 u_imp[${MAX_IMPULSES}];
// 0 = ripple, 1 = press.
uniform float u_kind[${MAX_IMPULSES}];
out vec4 outColor;
const float PI = 3.14159265;
const vec2 LIGHT = vec2(-0.70710678, 0.70710678);
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 offset = vec2(0.0);
  float light = 0.0;
  for (int i = 0; i < ${MAX_IMPULSES}; i++) {
    if (i >= u_count) break;
    vec2 d = p - u_imp[i].xy;
    float amount = u_imp[i].w;
    if (u_kind[i] < 0.5) {
      float dist = length(d);
      float x = (dist - ${RIPPLE_MAX_RADIUS_PX.toFixed(1)} * u_dpr * amount) / (${RIPPLE_WIDTH_PX.toFixed(1)} * u_dpr);
      float fade = (1.0 - amount) * (1.0 - amount);
      if (dist > 0.0) offset += (d / dist) * sin(x * PI) * exp(-x * x) * ${RIPPLE_AMPLITUDE_PX.toFixed(1)} * u_dpr * fade;
    } else {
      float r = u_imp[i].z;
      float g = exp(-dot(d, d) / (r * r));
      offset += d * ${PRESS_PULL.toFixed(3)} * amount * g;
      // The slope facing away from the top left gets darker.
      light -= dot(2.0 * amount * g * d / r, LIGHT) * ${PRESS_SHADE.toFixed(3)};
      light -= 0.35 * ${PRESS_SHADE.toFixed(3)} * amount * g;
    }
  }
  vec3 col = texture(u_scene, (p + offset) / u_viewportPx).rgb;
  col = light >= 0.0 ? mix(col, vec3(1.0), light) : col * (1.0 + light);
  outColor = vec4(col, 1.0);
}
`

const VS = `#version 300 es
in vec2 a_position;
in vec2 a_texcoord;
uniform vec2 u_tileOffset;
uniform vec2 u_tileSize;
uniform mat3 u_transform;
out vec2 v_texcoord;
// For the mask.
out vec2 v_world;
void main() {
  vec2 world = u_tileOffset + a_position * u_tileSize;
  vec3 clip = u_transform * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
  v_texcoord = a_texcoord;
  v_world = world;
}
`

/**
 * Signed distance to a rounded rect, negative inside. In every shader, so edges agree. Must stay
 * above the shaders that use it.
 */
const SHAPE_SDF_GLSL = `
float shapeDistance(vec2 p, vec2 a, vec2 b, float r, float cr) {
  vec2 ab = b - a;
  float len = length(ab);
  vec2 dir = len > 0.0 ? ab / len : vec2(1.0, 0.0);
  vec2 rel = p - (a + b) * 0.5;
  vec2 lp = abs(vec2(dot(rel, dir), dot(rel, vec2(-dir.y, dir.x))));
  vec2 q = lp - vec2(len * 0.5 + r - cr, r - cr);
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - cr;
}
`

const FS = `#version 300 es
precision highp float;
in vec2 v_texcoord;
uniform sampler2D u_texture;
// 0 is the map's colour, 1 grey. Rec.709, same as CSS saturate() in the Canvas2D renderer.
uniform float u_desaturate;
// 0 is the map as drawn, 1 white.
uniform float u_fade;
// Where not to fade. Keep it in this shader; an overlay can't undo the fade.
// A texture, since a line has hundreds of shapes. Off when u_cutMaskOn is 0.
uniform sampler2D u_cutMask;
uniform float u_cutMaskOn;
uniform vec2 u_viewportPx;
in vec2 v_world;
out vec4 outColor;
${SHAPE_SDF_GLSL}
void main() {
  vec4 c = texture(u_texture, v_texcoord);
  // 1 keeps the map, 0 fades it. The mask has the canvas's size.
  float keep = 1.0;
  if (u_cutMaskOn > 0.0) {
    keep = 1.0 - texture(u_cutMask, gl_FragCoord.xy / u_viewportPx).r;
  }
  float desaturate = u_desaturate * keep;
  float fade = u_fade * keep;
  float luma = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  // Premultiplied, so scale the grey by alpha, or SVG tiles get a halo.
  vec3 rgb = mix(c.rgb, vec3(luma) * c.a, desaturate);
  // The same for white.
  outColor = vec4(mix(rgb, vec3(c.a), fade), c.a);
}
`

/**
 * Pills: a quad per shape, its edge from the distance. A corner radius equal to the radius makes a
 * capsule.
 */
const PILL_VS = `#version 300 es
in vec2 a_quad; // -1..1 unit quad
in vec2 a_axisA; // world-space endpoint A
in vec2 a_axisB; // world-space endpoint B
in float a_radius;
in float a_cornerRadius;
uniform mat3 u_transform;
out vec2 v_local;
out vec2 v_axisA;
out vec2 v_axisB;
out float v_radius;
out float v_cornerRadius;
void main() {
  vec2 axis = a_axisB - a_axisA;
  float len = length(axis);
  vec2 dir = len > 0.0 ? axis / len : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 center = (a_axisA + a_axisB) * 0.5;
  float halfLen = len * 0.5 + a_radius;
  vec2 world = center + dir * (a_quad.x * halfLen) + perp * (a_quad.y * a_radius);
  vec3 clip = u_transform * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
  v_local = world;
  v_axisA = a_axisA;
  v_axisB = a_axisB;
  v_radius = a_radius;
  v_cornerRadius = a_cornerRadius;
}
`

const PILL_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_axisA;
in vec2 v_axisB;
in float v_radius;
in float v_cornerRadius;
uniform vec4 u_color;
uniform float u_edgeSoftnessWorld;
out vec4 outColor;
${SHAPE_SDF_GLSL}
void main() {
  float d = shapeDistance(v_local, v_axisA, v_axisB, v_radius, v_cornerRadius);
  float edge = u_edgeSoftnessWorld;
  float alpha = 1.0 - smoothstep(-edge, edge, d);
  if (alpha <= 0.0) discard;
  outColor = vec4(u_color.rgb * u_color.a * alpha, u_color.a * alpha);
}
`

/**
 * The mask of every hole in the fade. Grows the quad by the feather, or it gets cut off. Writes
 * coverage, so gl.MAX joins the shapes.
 */
const MASK_VS = `#version 300 es
in vec2 a_quad; // -1..1 unit quad
in vec2 a_axisA;
in vec2 a_axisB;
in float a_radius;
in float a_cornerRadius;
in float a_alpha;
uniform mat3 u_transform;
uniform float u_feather; // world units
out vec2 v_local;
out vec2 v_axisA;
out vec2 v_axisB;
out float v_radius;
out float v_cornerRadius;
out float v_alpha;
void main() {
  vec2 axis = a_axisB - a_axisA;
  float len = length(axis);
  vec2 dir = len > 0.0 ? axis / len : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  vec2 center = (a_axisA + a_axisB) * 0.5;
  // Grown by the feather.
  float halfLen = len * 0.5 + a_radius + u_feather;
  vec2 world = center + dir * (a_quad.x * halfLen) + perp * (a_quad.y * (a_radius + u_feather));
  vec3 clip = u_transform * vec3(world, 1.0);
  gl_Position = vec4(clip.xy, 0.0, 1.0);
  v_local = world;
  v_axisA = a_axisA;
  v_axisB = a_axisB;
  v_radius = a_radius;
  v_cornerRadius = a_cornerRadius;
  v_alpha = a_alpha;
}
`

const MASK_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_axisA;
in vec2 v_axisB;
in float v_radius;
in float v_cornerRadius;
in float v_alpha;
uniform float u_feather;
out vec4 outColor;
${SHAPE_SDF_GLSL}
void main() {
  float d = shapeDistance(v_local, v_axisA, v_axisB, v_radius, v_cornerRadius);
  // 1 inside, 0 past the feather. Animate the alpha, never the radius, which is the line's width.
  float cover = (1.0 - smoothstep(0.0, u_feather, d)) * v_alpha;
  if (cover <= 0.0) discard;
  outColor = vec4(cover, 0.0, 0.0, 1.0);
}
`

/** The halo around the selection, drawn last. The tile shader does the fading. */
const SPOT_VS = `#version 300 es
in vec2 a_position; // 0..1 fullscreen quad
uniform vec2 u_viewport; // css px
uniform vec3 u_view; // tx, ty, scale
out vec2 v_world;
void main() {
  vec2 css = a_position * u_viewport;
  gl_Position = vec4(a_position.x * 2.0 - 1.0, 1.0 - a_position.y * 2.0, 0.0, 1.0);
  v_world = (css - u_view.xy) / u_view.z;
}
`

const SPOT_FS = `#version 300 es
precision highp float;
in vec2 v_world;
uniform vec2 u_selA;
uniform vec2 u_selB;
uniform float u_selR;
uniform vec3 u_ringColor;
uniform float u_ringOffset;
uniform float u_ringWidth;
uniform float u_ringAlpha;
uniform float u_selCr;
out vec4 outColor;
${SHAPE_SDF_GLSL}
void main() {
  float d = shapeDistance(v_world, u_selA, u_selB, u_selR, u_selCr); // from the shape's edge
  // The ring, u_ringOffset outside the edge.
  float ring = (1.0 - smoothstep(0.0, u_ringWidth, abs(d - u_ringOffset))) * u_ringAlpha;
  // The glow around it.
  float glow = exp(-max(d - u_ringOffset, 0.0) / (u_ringWidth * 2.5)) * 0.35 * u_ringAlpha;
  float a = ring + glow;
  outColor = vec4(u_ringColor * a, a); // premultiplied
}
`

/** A flat dim under the route, which sits on top. */
const SCRIM_VS = `#version 300 es
in vec2 a_position; // 0..1 fullscreen quad
void main() {
  gl_Position = vec4(a_position.x * 2.0 - 1.0, 1.0 - a_position.y * 2.0, 0.0, 1.0);
}
`

const SCRIM_FS = `#version 300 es
precision highp float;
uniform vec4 u_color;
out vec4 outColor;
void main() {
  outColor = vec4(u_color.rgb * u_color.a, u_color.a); // premultiplied
}
`

/** Navy, as the route's pins. Never drawn while ROUTE_SCRIM_MAX_ALPHA is 0. */
const SCRIM_RGB = [0.06, 0.09, 0.16]

interface TileEntry {
  texture: WebGLTexture
  tier: Tier | 0
  pendingTier: Tier | null
  mipmapped: boolean
  /** Without alpha (WebP), or with (an SVG drawn at runtime). Blending is only on for the latter. */
  opaque: boolean
  /** GPU bytes held, for tileStats(). The tier alone doesn't say if it has loaded. */
  bytes: number
  /** The last frame that drew it. The oldest is dropped first. */
  lastUsed: number
}

// The budget comes from the visible tiles, see tileBudgetBytes(). Without one, the context gets killed.

/** Two at once: one loads while the other uploads. The GPU work is the slow part. */
const MAX_CONCURRENT_TILE_LOADS = 2

/** Caps the stall per frame. The preview covers the wait. */
const MAX_UPLOADS_PER_FRAME = 1

/** How far to stretch the preview before loading tiles. Above 1 it looks soft; widen the preview instead. */
const PREVIEW_SUFFICIENCY = 1

/** With mipmaps it is 4/3 of the base. 2 bytes per pixel for RGB565, 4 for RGBA8. */
function textureBytes(w: number, h: number, mipmapped: boolean, bytesPerPixel: number): number {
  return Math.round(w * h * bytesPerPixel * (mipmapped ? 4 / 3 : 1))
}

/** Pink in dev to spot unloaded tiles, white in production. */
const PLACEHOLDER_PIXEL = new Uint8Array(
  import.meta.env.DEV ? [255, 241, 242, 102] : [255, 255, 255, 255]
)

export function createWebGLRenderer(
  canvas: HTMLCanvasElement,
  manifest: Manifest,
  baseUrl: string,
  onDirty: () => void,
  // The caller knows the device. Defaults to the phone's.
  budgetCeilingBytes: number = PHONE_TILE_BUDGET_CEILING_BYTES
): Renderer {
  const deviceMemoryGb = (navigator as { deviceMemory?: number }).deviceMemory
  // No MSAA; the shaders smooth their own edges and it costs tens of MB. alpha: false, so the page
  // never blends through.
  const rawGl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    powerPreference: 'low-power'
  }) as WebGL2RenderingContext | null
  if (!rawGl) throw new Error('WebGL2 not available')
  // A canvas gives back its dead context, so throw. The caller needs a new canvas.
  if (rawGl.isContextLost()) throw new Error('WebGL2 context is lost')
  const gl: WebGL2RenderingContext = rawGl
  // twgl's types predate WebGL2.
  const twglGl = gl as unknown as WebGLRenderingContext

  const programInfo = twgl.createProgramInfo(twglGl, [VS, FS])
  const quadBufferInfo = twgl.createBufferInfoFromArrays(twglGl, {
    a_position: { numComponents: 2, data: [0, 0, 1, 0, 0, 1, 1, 1] },
    a_texcoord: { numComponents: 2, data: [0, 0, 1, 0, 0, 1, 1, 1] }
  })
  // A VAO per program, or attributes leak and drawing fails.
  const quadVao = twgl.createVertexArrayInfo(twglGl, programInfo, quadBufferInfo)

  const pillProgramInfo = twgl.createProgramInfo(twglGl, [PILL_VS, PILL_FS])

  const spotProgramInfo = twgl.createProgramInfo(twglGl, [SPOT_VS, SPOT_FS])
  const maskProgramInfo = twgl.createProgramInfo(twglGl, [MASK_VS, MASK_FS])

  // Made on first use, freed with the tiles.
  let maskTexture: WebGLTexture | null = null
  let maskFramebuffer: WebGLFramebuffer | null = null
  let maskWidth = 0
  let maskHeight = 0
  let maskBufferInfo: twgl.BufferInfo | null = null
  let maskVao: twgl.VertexArrayInfo | null = null
  let maskShapes: CutShape[] = []
  let maskShapesDirty = false
  const spotBufferInfo = twgl.createBufferInfoFromArrays(twglGl, {
    a_position: { numComponents: 2, data: [0, 0, 1, 0, 0, 1, 1, 1] }
  })
  const spotVao = twgl.createVertexArrayInfo(twglGl, spotProgramInfo, spotBufferInfo)

  // Same quad as the spotlight.
  const scrimProgramInfo = twgl.createProgramInfo(twglGl, [SCRIM_VS, SCRIM_FS])
  const scrimVao = twgl.createVertexArrayInfo(twglGl, scrimProgramInfo, spotBufferInfo)

  const loseCtxExt = gl.getExtension('WEBGL_lose_context')

  const surfaceProgramInfo = twgl.createProgramInfo(twglGl, [SURFACE_VS, SURFACE_FS])
  const surfaceVao = twgl.createVertexArrayInfo(twglGl, surfaceProgramInfo, spotBufferInfo)
  let surfaceImpulses: SurfaceImpulse[] = []
  // The offscreen frame for an impulse. Freed once idle.
  let sceneTexture: WebGLTexture | null = null
  let sceneFramebuffer: WebGLFramebuffer | null = null
  let sceneWidth = 0
  let sceneHeight = 0
  // The current target. Return here after using another, never to null.
  let targetFramebuffer: WebGLFramebuffer | null = null
  const impUniform = new Float32Array(MAX_IMPULSES * 4)
  const kindUniform = new Float32Array(MAX_IMPULSES)

  const { grid, tileSize } = manifest
  const tileW = tileSize.w
  const tileH = tileSize.h
  const mapW = grid.cols * tileW
  const mapH = grid.rows * tileH

  const tileSource = createTileSource({ manifest, baseUrl })
  const tiles = new Map<string, TileEntry>()
  let disposed = false
  // The clock for evictTiles().
  let frameCounter = 0

  // Drawn under tiles that aren't ready. Kept until dispose().
  let previewTexture: WebGLTexture | null = null
  let previewLoading = false

  let points: Point[] = []
  let pillBufferInfo: twgl.BufferInfo | null = null
  let pillVao: twgl.VertexArrayInfo | null = null
  let debugHitboxes = false
  let surfaceVisible = true

  // One draw call per run of the same colour.
  let routeItems: RouteDrawItem[] = []
  let routeBufferInfo: twgl.BufferInfo | null = null
  let routeVao: twgl.VertexArrayInfo | null = null
  let routeRanges: Array<{ byteOffset: number, count: number, color: [number, number, number] }> = []

  function deleteBufferInfo(info: twgl.BufferInfo) {
    // twgl can't delete these.
    for (const k in info.attribs) {
      const buf = info.attribs[k].buffer
      if (buf) gl.deleteBuffer(buf)
    }
    if (info.indices) gl.deleteBuffer(info.indices)
  }

  function rebuildPillBuffers() {
    if (pillBufferInfo) {
      deleteBufferInfo(pillBufferInfo)
      pillBufferInfo = null
    }
    if (pillVao && pillVao.vertexArrayObject) {
      gl.deleteVertexArray(pillVao.vertexArrayObject)
      pillVao = null
    }
    if (points.length === 0) return
    const n = points.length
    const quadData = new Float32Array(n * 4 * 2)
    const axisAData = new Float32Array(n * 4 * 2)
    const axisBData = new Float32Array(n * 4 * 2)
    const radiusData = new Float32Array(n * 4)
    const cornerRadiusData = new Float32Array(n * 4)
    const indices = new Uint16Array(n * 6)
    const quadCorners = [-1, -1, 1, -1, -1, 1, 1, 1]
    for (let i = 0; i < n; i++) {
      const p = points[i]
      const cr = pointCornerRadius(p)
      for (let v = 0; v < 4; v++) {
        quadData[i * 8 + v * 2 + 0] = quadCorners[v * 2 + 0]
        quadData[i * 8 + v * 2 + 1] = quadCorners[v * 2 + 1]
        axisAData[i * 8 + v * 2 + 0] = p.ax
        axisAData[i * 8 + v * 2 + 1] = p.ay
        axisBData[i * 8 + v * 2 + 0] = p.bx
        axisBData[i * 8 + v * 2 + 1] = p.by
        radiusData[i * 4 + v] = p.r
        cornerRadiusData[i * 4 + v] = cr
      }
      const base = i * 4
      indices[i * 6 + 0] = base + 0
      indices[i * 6 + 1] = base + 1
      indices[i * 6 + 2] = base + 2
      indices[i * 6 + 3] = base + 2
      indices[i * 6 + 4] = base + 1
      indices[i * 6 + 5] = base + 3
    }
    pillBufferInfo = twgl.createBufferInfoFromArrays(twglGl, {
      a_quad: { numComponents: 2, data: quadData },
      a_axisA: { numComponents: 2, data: axisAData },
      a_axisB: { numComponents: 2, data: axisBData },
      a_radius: { numComponents: 1, data: radiusData },
      a_cornerRadius: { numComponents: 1, data: cornerRadiusData },
      indices: { numComponents: 3, data: indices }
    })
    pillVao = twgl.createVertexArrayInfo(twglGl, pillProgramInfo, pillBufferInfo)
  }

  // The same quads, for the route. Pins are capsules with equal ends.
  // Rebuilt only when the shapes change.
  /** The list is equal on most frames, so skip the upload. */
  function sameShapes(a: readonly CutShape[], b: readonly CutShape[]): boolean {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      const p = a[i]
      const q = b[i]
      if (p === q) continue
      if (p.ax !== q.ax || p.ay !== q.ay || p.bx !== q.bx || p.by !== q.by || p.r !== q.r || p.cr !== q.cr) return false
      // Compare alpha too, or a fade never shows.
      if ((p.alpha ?? 1) !== (q.alpha ?? 1)) return false
    }
    return true
  }

  function rebuildMaskBuffers() {
    if (maskBufferInfo) {
      deleteBufferInfo(maskBufferInfo)
      maskBufferInfo = null
    }
    if (maskVao && maskVao.vertexArrayObject) {
      gl.deleteVertexArray(maskVao.vertexArrayObject)
      maskVao = null
    }
    maskShapesDirty = false
    const n = maskShapes.length
    if (n === 0) return
    const quadData = new Float32Array(n * 4 * 2)
    const axisAData = new Float32Array(n * 4 * 2)
    const axisBData = new Float32Array(n * 4 * 2)
    const radiusData = new Float32Array(n * 4)
    const cornerRadiusData = new Float32Array(n * 4)
    const alphaData = new Float32Array(n * 4)
    const indices = new Uint16Array(n * 6)
    const quadCorners = [-1, -1, 1, -1, -1, 1, 1, 1]
    for (let i = 0; i < n; i++) {
      const shape = maskShapes[i]
      for (let v = 0; v < 4; v++) {
        quadData[i * 8 + v * 2 + 0] = quadCorners[v * 2 + 0]
        quadData[i * 8 + v * 2 + 1] = quadCorners[v * 2 + 1]
        axisAData[i * 8 + v * 2 + 0] = shape.ax
        axisAData[i * 8 + v * 2 + 1] = shape.ay
        axisBData[i * 8 + v * 2 + 0] = shape.bx
        axisBData[i * 8 + v * 2 + 1] = shape.by
        radiusData[i * 4 + v] = shape.r
        cornerRadiusData[i * 4 + v] = shape.cr
        // Undefined is a full hole.
        alphaData[i * 4 + v] = shape.alpha ?? 1
      }
      const base = i * 4
      indices[i * 6 + 0] = base + 0
      indices[i * 6 + 1] = base + 1
      indices[i * 6 + 2] = base + 2
      indices[i * 6 + 3] = base + 2
      indices[i * 6 + 4] = base + 1
      indices[i * 6 + 5] = base + 3
    }
    maskBufferInfo = twgl.createBufferInfoFromArrays(twglGl, {
      a_quad: { numComponents: 2, data: quadData },
      a_axisA: { numComponents: 2, data: axisAData },
      a_axisB: { numComponents: 2, data: axisBData },
      a_radius: { numComponents: 1, data: radiusData },
      a_cornerRadius: { numComponents: 1, data: cornerRadiusData },
      a_alpha: { numComponents: 1, data: alphaData },
      indices: { numComponents: 3, data: indices }
    })
    maskVao = twgl.createVertexArrayInfo(twglGl, maskProgramInfo, maskBufferInfo)
  }

  function releaseMaskTarget() {
    if (maskFramebuffer) {
      gl.deleteFramebuffer(maskFramebuffer)
      maskFramebuffer = null
    }
    if (maskTexture) {
      gl.deleteTexture(maskTexture)
      maskTexture = null
    }
    maskWidth = 0
    maskHeight = 0
  }

  /** The size of the drawing buffer, one channel. */
  function ensureMaskTarget(w: number, h: number): boolean {
    if (gl.isContextLost()) return false
    if (maskFramebuffer && maskWidth === w && maskHeight === h) return true
    releaseMaskTarget()
    const texture = gl.createTexture()
    if (!texture) return false
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const framebuffer = gl.createFramebuffer()
    if (!framebuffer) {
      gl.deleteTexture(texture)
      return false
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    if (!ok) {
      gl.deleteFramebuffer(framebuffer)
      gl.deleteTexture(texture)
      return false
    }
    maskTexture = texture
    maskFramebuffer = framebuffer
    maskWidth = w
    maskHeight = h
    return true
  }

  /**
   * Draw every hole, joined by gl.MAX. Restore blendEquation after. False makes the tiles fade
   * everywhere.
   */
  function renderMask(mat: twgl.m4.Mat4 | number[], drawW: number, drawH: number, feather: number): boolean {
    if (maskShapesDirty) rebuildMaskBuffers()
    if (!maskVao || maskShapes.length === 0) return false
    if (!ensureMaskTarget(drawW, drawH)) return false

    gl.bindFramebuffer(gl.FRAMEBUFFER, maskFramebuffer)
    gl.viewport(0, 0, drawW, drawH)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendEquation(gl.MAX)
    gl.useProgram(maskProgramInfo.program)
    twgl.setBuffersAndAttributes(twglGl, maskProgramInfo, maskVao)
    twgl.setUniforms(maskProgramInfo, {
      u_transform: mat,
      u_feather: feather
    })
    twgl.drawBufferInfo(twglGl, maskVao, gl.TRIANGLES)
    gl.blendEquation(gl.FUNC_ADD)
    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFramebuffer)
    gl.viewport(0, 0, drawW, drawH)
    return true
  }

  function rebuildRouteBuffers() {
    if (routeBufferInfo) {
      deleteBufferInfo(routeBufferInfo)
      routeBufferInfo = null
    }
    if (routeVao && routeVao.vertexArrayObject) {
      gl.deleteVertexArray(routeVao.vertexArrayObject)
      routeVao = null
    }
    routeRanges = []
    if (routeItems.length === 0) return
    const n = routeItems.length
    const quadData = new Float32Array(n * 4 * 2)
    const axisAData = new Float32Array(n * 4 * 2)
    const axisBData = new Float32Array(n * 4 * 2)
    const radiusData = new Float32Array(n * 4)
    const cornerRadiusData = new Float32Array(n * 4)
    const indices = new Uint16Array(n * 6)
    const quadCorners = [-1, -1, 1, -1, -1, 1, 1, 1]
    for (let i = 0; i < n; i++) {
      const item = routeItems[i]
      for (let v = 0; v < 4; v++) {
        quadData[i * 8 + v * 2 + 0] = quadCorners[v * 2 + 0]
        quadData[i * 8 + v * 2 + 1] = quadCorners[v * 2 + 1]
        axisAData[i * 8 + v * 2 + 0] = item.ax
        axisAData[i * 8 + v * 2 + 1] = item.ay
        axisBData[i * 8 + v * 2 + 0] = item.bx
        axisBData[i * 8 + v * 2 + 1] = item.by
        radiusData[i * 4 + v] = item.r
        cornerRadiusData[i * 4 + v] = item.r
      }
      const base = i * 4
      indices[i * 6 + 0] = base + 0
      indices[i * 6 + 1] = base + 1
      indices[i * 6 + 2] = base + 2
      indices[i * 6 + 3] = base + 2
      indices[i * 6 + 4] = base + 1
      indices[i * 6 + 5] = base + 3

      const last = routeRanges[routeRanges.length - 1]
      const [cr, cg, cb] = item.color
      if (last && last.color[0] === cr && last.color[1] === cg && last.color[2] === cb) {
        last.count += 6
      } else {
        // In bytes; an index is 2.
        routeRanges.push({ byteOffset: i * 6 * 2, count: 6, color: item.color })
      }
    }
    routeBufferInfo = twgl.createBufferInfoFromArrays(twglGl, {
      a_quad: { numComponents: 2, data: quadData },
      a_axisA: { numComponents: 2, data: axisAData },
      a_axisB: { numComponents: 2, data: axisBData },
      a_radius: { numComponents: 1, data: radiusData },
      a_cornerRadius: { numComponents: 1, data: cornerRadiusData },
      indices: { numComponents: 3, data: indices }
    })
    routeVao = twgl.createVertexArrayInfo(twglGl, pillProgramInfo, routeBufferInfo)
  }

  const placeholder = createPlaceholderTexture(gl)

  function ensureTile(r: number, c: number): TileEntry | null {
    const key = tileKey(r, c)
    let entry = tiles.get(key)
    if (!entry) {
      // Null once the context is lost. Never store it, or the tile is stuck.
      const texture = gl.createTexture()
      if (!texture) return null
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, PLACEHOLDER_PIXEL)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      // True, so an empty tile doesn't force blending.
      entry = {
        texture,
        tier: 0,
        pendingTier: null,
        mipmapped: false,
        opaque: true,
        bytes: 0,
        lastUsed: frameCounter
      }
      tiles.set(key, entry)
    }
    entry.lastUsed = frameCounter
    return entry
  }

  /**
   * Drop off-screen tiles finer than needed; nothing else shrinks them. Leave visible ones, or they
   * flash.
   */
  function downgradeOverResolvedTiles(currentTier: Tier) {
    for (const [key, entry] of tiles) {
      if (entry.lastUsed === frameCounter || entry.pendingTier !== null) continue
      // Never loaded, so just drop it.
      if (entry.tier === 0) {
        gl.deleteTexture(entry.texture)
        tiles.delete(key)
        continue
      }
      if (entry.tier <= currentTier) continue
      gl.deleteTexture(entry.texture)
      // Delete it; ensureTile() makes a new one.
      tiles.delete(key)
    }
  }

  /**
   * Drop the oldest tiles until under budget. Never drop visible ones, even over budget, or they
   * reload forever.
   */
  function evictTiles(budget: number) {
    let bytes = 0
    for (const entry of tiles.values()) bytes += entry.bytes
    if (bytes <= budget) return

    const candidates: Array<[string, TileEntry]> = []
    for (const [key, entry] of tiles) {
      // Safe, but wastes the fetch.
      if (entry.lastUsed === frameCounter || entry.pendingTier !== null) continue
      candidates.push([key, entry])
    }
    candidates.sort((a, b) => a[1].lastUsed - b[1].lastUsed)

    for (const [key, entry] of candidates) {
      if (bytes <= budget) break
      gl.deleteTexture(entry.texture)
      tiles.delete(key)
      bytes -= entry.bytes
    }
  }

  /** On its way, or waiting to upload. */
  interface QueuedTile {
    r: number
    c: number
    tier: Tier
    entry: TileEntry
    /** Distance from the centre. Lowest first. */
    priority: number
  }

  interface ReadyTile extends QueuedTile {
    bitmap: ImageBitmap
    opaque: boolean
  }

  const requestQueue: QueuedTile[] = []
  const readyUploads: ReadyTile[] = []
  let inFlight = 0
  let totalUploadMs = 0

  /** Set pendingTier here, not at the fetch. It stops repeats and protects the entry. */
  function enqueueTier(r: number, c: number, tier: Tier, entry: TileEntry, priority: number) {
    entry.pendingTier = tier
    requestQueue.push({ r, c, tier, entry, priority })
  }

  function cancelQueued(q: QueuedTile) {
    // A newer request may own it.
    if (q.entry.pendingTier === q.tier) q.entry.pendingTier = null
  }

  /** Drop work the view has left, waiting uploads too, or the entries leak. */
  function isStale(q: QueuedTile, currentTier: Tier): boolean {
    // An older stamp means it is off screen.
    return q.tier !== currentTier
      || q.entry.lastUsed !== frameCounter
      || tiles.get(tileKey(q.r, q.c)) !== q.entry
  }

  function prunePendingLoads(currentTier: Tier) {
    for (let i = requestQueue.length - 1; i >= 0; i--) {
      const q = requestQueue[i]
      if (!isStale(q, currentTier)) continue
      requestQueue.splice(i, 1)
      cancelQueued(q)
    }
    for (let i = readyUploads.length - 1; i >= 0; i--) {
      const ready = readyUploads[i]
      if (!isStale(ready, currentTier)) continue
      readyUploads.splice(i, 1)
      ready.bitmap.close?.()
      cancelQueued(ready)
    }
  }

  function pumpQueue() {
    while (inFlight < MAX_CONCURRENT_TILE_LOADS && requestQueue.length > 0) {
      let best = 0
      for (let i = 1; i < requestQueue.length; i++) {
        if (requestQueue[i].priority < requestQueue[best].priority) best = i
      }
      const q = requestQueue.splice(best, 1)[0]
      // Cancelled before it started.
      if (q.entry.pendingTier !== q.tier) continue
      inFlight++
      void startLoad(q)
    }
  }

  async function startLoad(q: QueuedTile): Promise<void> {
    try {
      const { bitmap, opaque } = await tileSource.loadTile(q.r, q.c, q.tier)
      // Compare the entry too; releaseTiles() can replace it mid-fetch.
      const usable = !disposed
        && !gl.isContextLost()
        && tiles.get(tileKey(q.r, q.c)) === q.entry
        && q.entry.pendingTier === q.tier
      if (!usable) {
        bitmap.close?.()
        cancelQueued(q)
        return
      }
      readyUploads.push({ ...q, bitmap, opaque })
      // Upload on the next draw, not now.
      onDirty()
    } catch (err) {
      cancelQueued(q)
      console.warn(`Tile ${q.r},${q.c} tier ${q.tier} load failed`, err)
    } finally {
      inFlight--
      pumpQueue()
    }
  }

  /** Uploads are what stalls a frame. */
  function drainUploads() {
    let uploaded = 0
    while (uploaded < MAX_UPLOADS_PER_FRAME && readyUploads.length > 0) {
      uploadTile(readyUploads.shift()!)
      uploaded++
    }
  }

  function uploadTile(ready: ReadyTile) {
    const { entry, tier, bitmap, opaque } = ready
    // Check again; it may have waited for many frames.
    if (
      disposed
      || gl.isContextLost()
      || tiles.get(tileKey(ready.r, ready.c)) !== entry
      || entry.pendingTier !== tier
    ) {
      bitmap.close?.()
      cancelQueued(ready)
      return
    }
    const uploadStart = performance.now()
    try {
      gl.bindTexture(gl.TEXTURE_2D, entry.texture)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      // 16bpp halves the memory and looks the same. Never for SVG tiles; they have alpha.
      if (opaque) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB565, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, bitmap)
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
      }
      // Mipmaps for every tier, or lines look jagged. No anisotropic filtering; nothing is ever slanted.
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      entry.mipmapped = true
      entry.tier = tier
      entry.pendingTier = null
      entry.opaque = opaque
      entry.bytes = textureBytes(bitmap.width, bitmap.height, entry.mipmapped, opaque ? 2 : 4)
      onDirty()
    } catch (err) {
      entry.pendingTier = null
      console.warn(`Tile ${ready.r},${ready.c} tier ${tier} upload failed`, err)
    } finally {
      // Includes generateMipmap, which is the slower half.
      totalUploadMs += performance.now() - uploadStart
      // Always close it, even on a throw.
      bitmap.close?.()
    }
  }

  function ensurePreview() {
    if (previewTexture || previewLoading || !manifest.preview) return
    if (disposed || gl.isContextLost()) return
    previewLoading = true
    tileSource.loadPreview().then((bitmap) => {
      previewLoading = false
      if (disposed || gl.isContextLost()) {
        bitmap?.close?.()
        return
      }
      if (!bitmap) return
      const tex = gl.createTexture()
      if (!tex) {
        bitmap.close?.()
        return
      }
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      // 16bpp, as for the tiles.
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB565, gl.RGB, gl.UNSIGNED_SHORT_5_6_5, bitmap)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      bitmap.close?.()
      previewTexture = tex
      onDirty()
    }).catch(() => {
      previewLoading = false
    })
  }

  function releasePreview() {
    if (previewTexture) {
      gl.deleteTexture(previewTexture)
      previewTexture = null
    }
  }

  function resize(cssW: number, cssH: number, dpr: number) {
    const w = Math.max(1, Math.round(cssW * dpr))
    const h = Math.max(1, Math.round(cssH * dpr))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
  }

  // Reused every frame, to avoid allocations.
  const transformMat = new Float32Array(9)
  const frameUniforms: Record<string, unknown> = {
    u_transform: transformMat,
    u_tileSize: [0, 0],
    u_desaturate: 0,
    u_fade: 0,
    u_cutMask: null,
    u_cutMaskOn: 0,
    u_viewportPx: [0, 0]
  }
  const tileUniforms: { u_tileOffset: number[], u_texture: WebGLTexture | null } = {
    u_tileOffset: [0, 0],
    u_texture: null
  }

  // Reused too. Never read past `visibleCount`.
  const gridCells = grid.rows * grid.cols
  const visibleEntries: (TileEntry | null)[] = new Array(gridCells).fill(null)
  const visibleRows = new Int32Array(gridCells)
  const visibleCols = new Int32Array(gridCells)
  let visibleCount = 0

  function releaseSceneTarget() {
    if (sceneFramebuffer) gl.deleteFramebuffer(sceneFramebuffer)
    if (sceneTexture) gl.deleteTexture(sceneTexture)
    sceneFramebuffer = null
    sceneTexture = null
    sceneWidth = 0
    sceneHeight = 0
  }

  function ensureSceneTarget(w: number, h: number): boolean {
    if (sceneFramebuffer && sceneWidth === w && sceneHeight === h) return true
    releaseSceneTarget()
    const texture = gl.createTexture()
    const framebuffer = gl.createFramebuffer()
    if (!texture || !framebuffer) {
      if (texture) gl.deleteTexture(texture)
      if (framebuffer) gl.deleteFramebuffer(framebuffer)
      return false
    }
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    if (!ok) {
      gl.deleteFramebuffer(framebuffer)
      gl.deleteTexture(texture)
      return false
    }
    sceneTexture = texture
    sceneFramebuffer = framebuffer
    sceneWidth = w
    sceneHeight = h
    return true
  }

  function draw(transform: Transform, cssW: number, cssH: number, dpr: number, currentTier: Tier, selection?: SelectionOverlay | null, route?: RouteOverlayFrame | null, isolate?: LineIsolateOverlay | null) {
    if (disposed || gl.isContextLost()) return
    const drawW = Math.round(cssW * dpr)
    const drawH = Math.round(cssH * dpr)
    if (surfaceImpulses.length === 0 || !ensureSceneTarget(drawW, drawH)) {
      if (sceneFramebuffer) releaseSceneTarget()
      drawScene(transform, cssW, cssH, dpr, currentTier, selection, route, isolate)
      return
    }
    targetFramebuffer = sceneFramebuffer
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFramebuffer)
    try {
      drawScene(transform, cssW, cssH, dpr, currentTier, selection, route, isolate)
    } finally {
      targetFramebuffer = null
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    }
    const count = Math.min(MAX_IMPULSES, surfaceImpulses.length)
    for (let i = 0; i < count; i++) {
      const impulse = surfaceImpulses[i]
      impUniform[i * 4] = impulse.x * dpr
      impUniform[i * 4 + 1] = (cssH - impulse.y) * dpr
      impUniform[i * 4 + 2] = impulse.radius * dpr
      impUniform[i * 4 + 3] = impulse.amount
      kindUniform[i] = impulse.kind === 'press' ? 1 : 0
    }
    gl.viewport(0, 0, drawW, drawH)
    gl.disable(gl.BLEND)
    gl.useProgram(surfaceProgramInfo.program)
    twgl.setBuffersAndAttributes(twglGl, surfaceProgramInfo, surfaceVao)
    twgl.setUniforms(surfaceProgramInfo, {
      u_scene: sceneTexture,
      u_viewportPx: [drawW, drawH],
      u_dpr: dpr,
      u_count: count,
      u_imp: impUniform,
      u_kind: kindUniform
    })
    twgl.drawBufferInfo(twglGl, surfaceVao, gl.TRIANGLE_STRIP)
  }

  function drawScene(transform: Transform, cssW: number, cssH: number, dpr: number, currentTier: Tier, selection?: SelectionOverlay | null, route?: RouteOverlayFrame | null, isolate?: LineIsolateOverlay | null) {
    // First, so this frame's tiles are safe from eviction.
    frameCounter++
    // One per frame.
    drainUploads()
    const drawW = Math.round(cssW * dpr)
    const drawH = Math.round(cssH * dpr)
    gl.viewport(0, 0, drawW, drawH)
    gl.clearColor(1, 1, 1, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)

    // Start with blending off; each pass sets its own.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.disable(gl.BLEND)

    const mat = buildTransformMat3(transform, cssW, cssH, transformMat)

    // Once per frame. Spread `tileTreatment` into all three calls; a uniform left out keeps its old value.
    const treatment = mapTreatment(selection, route, isolate)
    const desat = treatment.desaturate
    const fade = treatment.fade

    // Before anything uses it, the preview-only path too.
    if (!sameShapes(maskShapes, treatment.cuts)) {
      maskShapes = treatment.cuts
      maskShapesDirty = true
    }
    const maskOn = treatment.cuts.length > 0 && (desat > 0 || fade > 0)
      ? renderMask(mat, drawW, drawH, treatment.feather)
      : false

    const tileTreatment = {
      u_desaturate: desat,
      u_fade: fade,
      u_cutMask: maskOn ? maskTexture : null,
      u_cutMaskOn: maskOn ? 1 : 0,
      u_viewportPx: [drawW, drawH]
    }

    // Hidden by `?debug=trace`.
    if (surfaceVisible) {
      gl.useProgram(programInfo.program)
      twgl.setBuffersAndAttributes(twglGl, programInfo, quadVao)

      const invScale = 1 / transform.scale
      const worldMinX = -transform.tx * invScale
      const worldMinY = -transform.ty * invScale
      const worldMaxX = (cssW - transform.tx) * invScale
      const worldMaxY = (cssH - transform.ty) * invScale
      const viewCx = (worldMinX + worldMaxX) / 2
      const viewCy = (worldMinY + worldMaxY) / 2

      // Computed, not scanned.
      const firstCol = Math.max(0, Math.floor(worldMinX / tileW))
      const lastCol = Math.min(grid.cols - 1, Math.floor(worldMaxX / tileW))
      const firstRow = Math.max(0, Math.floor(worldMinY / tileH))
      const lastRow = Math.min(grid.rows - 1, Math.floor(worldMaxY / tileH))

      // Zoomed out enough to draw only the preview. Not reached on this map, which always covers the screen.
      const previewOnly = manifest.preview !== undefined
        && transform.scale * dpr * mapW <= manifest.preview.w * PREVIEW_SUFFICIENCY
      if (previewOnly) {
        if (!previewTexture) ensurePreview()
        if (previewTexture) {
          twgl.setUniforms(programInfo, {
            u_tileOffset: [0, 0],
            u_tileSize: [mapW, mapH],
            u_transform: mat,
            u_texture: previewTexture,
            ...tileTreatment
          })
          twgl.drawBufferInfo(twglGl, quadVao, gl.TRIANGLE_STRIP)
          drawOverlays(mat, transform, cssW, cssH, selection, route)
          // Free every tile here. Never call releaseTiles(); its onDirty() would loop.
          if (tiles.size > 0) {
            for (const entry of tiles.values()) gl.deleteTexture(entry.texture)
            tiles.clear()
          }
          // The queue is useless here too.
          discardPendingLoads()
          return
        }
        // No preview yet, so draw tiles.
      }

      // One pass for everything; ensureTile() runs per cell.
      visibleCount = 0
      let anyVisibleMissing = false
      let anyVisibleNonOpaque = false
      for (let r = firstRow; r <= lastRow; r++) {
        for (let c = firstCol; c <= lastCol; c++) {
          const entry = ensureTile(r, c)
          if (!entry) {
            // The context was lost mid-frame.
            anyVisibleMissing = true
            continue
          }
          if (entry.tier === 0) anyVisibleMissing = true
          else if (!entry.opaque) anyVisibleNonOpaque = true
          visibleRows[visibleCount] = r
          visibleCols[visibleCount] = c
          visibleEntries[visibleCount] = entry
          visibleCount++
        }
      }

      // Drop requests the view has left.
      prunePendingLoads(currentTier)

      // Kept for good; it is small and covers every refill. Safe to call again.
      if (anyVisibleMissing) {
        if (!previewTexture) ensurePreview()
        if (previewTexture) {
          twgl.setUniforms(programInfo, {
            u_tileOffset: [0, 0],
            u_tileSize: [mapW, mapH],
            u_transform: mat,
            u_texture: previewTexture,
            ...tileTreatment
          })
          twgl.drawBufferInfo(twglGl, quadVao, gl.TRIANGLE_STRIP)
        }
      }

      // Blending is slow and only SVG tiles need it, plus the debug tint.
      const tilePassNeedsBlend = anyVisibleNonOpaque || (debugHitboxes && anyVisibleMissing)
      if (tilePassNeedsBlend) gl.enable(gl.BLEND)
      else gl.disable(gl.BLEND)

      // Only the offset and texture change per tile.
      const frameTileSize = frameUniforms.u_tileSize as number[]
      frameTileSize[0] = tileW
      frameTileSize[1] = tileH
      Object.assign(frameUniforms, tileTreatment)
      twgl.setUniforms(programInfo, frameUniforms)

      for (let i = 0; i < visibleCount; i++) {
        const entry = visibleEntries[i]!
        const r = visibleRows[i]
        const c = visibleCols[i]

        // Draw nothing for an empty tile, or it hides the preview.
        const texture = entry.tier > 0 ? entry.texture : (debugHitboxes ? placeholder : null)
        if (texture) {
          tileUniforms.u_tileOffset[0] = c * tileW
          tileUniforms.u_tileOffset[1] = r * tileH
          tileUniforms.u_texture = texture
          twgl.setUniforms(programInfo, tileUniforms)
          twgl.drawBufferInfo(twglGl, quadVao, gl.TRIANGLE_STRIP)
        }

        // Don't fetch tiles the preview will replace.
        if (previewOnly) continue

        if (entry.tier < currentTier && entry.pendingTier !== currentTier) {
          // From the centre, in tile sizes.
          const dx = ((c + 0.5) * tileW - viewCx) / tileW
          const dy = ((r + 0.5) * tileH - viewCy) / tileH
          enqueueTier(r, c, currentTier, entry, dx * dx + dy * dy)
        }
      }

      pumpQueue()

      // Free what is off screen, by this frame's budget.
      downgradeOverResolvedTiles(currentTier)
      evictTiles(tileBudgetBytes({
        visibleTiles: visibleCount,
        tileBytes: textureBytes(
          Math.round(tileW * currentTier),
          Math.round(tileH * currentTier),
          true,
          anyVisibleNonOpaque ? 4 : 2
        ),
        ceilingBytes: budgetCeilingBytes,
        deviceMemoryGb
      }))
    }

    drawOverlays(mat, transform, cssW, cssH, selection, route)

    // Ask for another frame. It ends, since each one uploads.
    if (readyUploads.length > 0) onDirty()
  }

  /** Hitboxes and the spotlight. Apart, so the preview-only path draws them too. */
  function drawOverlays(
    mat: Float32Array,
    transform: Transform,
    cssW: number,
    cssH: number,
    selection?: SelectionOverlay | null,
    route?: RouteOverlayFrame | null
  ) {
    // These all need blending, whatever was set before.
    gl.enable(gl.BLEND)

    if (route && route.alpha > 0 && routeVao && routeRanges.length > 0) {
      if (route.scrimAlpha > 0) {
        gl.useProgram(scrimProgramInfo.program)
        twgl.setBuffersAndAttributes(twglGl, scrimProgramInfo, scrimVao)
        twgl.setUniforms(scrimProgramInfo, {
          u_color: [...SCRIM_RGB, route.scrimAlpha]
        })
        twgl.drawBufferInfo(twglGl, scrimVao, gl.TRIANGLE_STRIP)
      }

      gl.useProgram(pillProgramInfo.program)
      twgl.setBuffersAndAttributes(twglGl, pillProgramInfo, routeVao)
      twgl.setUniforms(pillProgramInfo, {
        u_transform: mat,
        u_edgeSoftnessWorld: 1.0 / transform.scale
      })
      for (const range of routeRanges) {
        twgl.setUniforms(pillProgramInfo, {
          u_color: [range.color[0], range.color[1], range.color[2], route.alpha]
        })
        gl.drawElements(gl.TRIANGLES, range.count, gl.UNSIGNED_SHORT, range.byteOffset)
      }
    }

    if (debugHitboxes && pillVao && points.length > 0) {
      gl.useProgram(pillProgramInfo.program)
      twgl.setBuffersAndAttributes(twglGl, pillProgramInfo, pillVao)
      twgl.setUniforms(pillProgramInfo, {
        u_transform: mat,
        u_color: [1.0, 0.0, 0.6, 0.3],
        u_edgeSoftnessWorld: 1.0 / transform.scale
      })
      twgl.drawBufferInfo(twglGl, pillVao, gl.TRIANGLES)
    }

    // Only the ring; the tiles do the fading.
    if (selection && selection.ringProgress > 0) {
      gl.useProgram(spotProgramInfo.program)
      twgl.setBuffersAndAttributes(twglGl, spotProgramInfo, spotVao)
      twgl.setUniforms(spotProgramInfo, {
        u_viewport: [cssW, cssH],
        u_view: [transform.tx, transform.ty, transform.scale],
        u_selA: [selection.ax, selection.ay],
        u_selB: [selection.bx, selection.by],
        u_selR: selection.r,
        u_selCr: selection.cr,
        u_ringColor: selection.color,
        u_ringOffset: ringOffsetWorld(selection.ringProgress),
        u_ringWidth: RING_WIDTH_WORLD,
        u_ringAlpha: selection.ringProgress
      })
      twgl.drawBufferInfo(twglGl, spotVao, gl.TRIANGLE_STRIP)
    }
  }

  function setPoints(next: Point[]) {
    points = next
    rebuildPillBuffers()
    onDirty()
  }

  function setRouteOverlay(route: RouteOverlay | null) {
    routeItems = route ? routeDrawItems(route) : []
    rebuildRouteBuffers()
    onDirty()
  }

  function setDebugHitboxes(enabled: boolean) {
    debugHitboxes = enabled
    onDirty()
  }

  function setSurfaceVisible(visible: boolean) {
    surfaceVisible = visible
    onDirty()
  }

  /** Drop the tiles but keep the context. The preview covers the gap. */
  function releaseTiles() {
    // Large, and quickly rebuilt.
    releaseMaskTarget()
    releaseSceneTarget()
    if (disposed) return
    for (const entry of tiles.values()) gl.deleteTexture(entry.texture)
    tiles.clear()
    // These hold memory too.
    discardPendingLoads()
    onDirty()
  }

  /** Fetches can't be cancelled, but startLoad throws their results away. */
  function discardPendingLoads() {
    requestQueue.length = 0
    for (const ready of readyUploads) ready.bitmap.close?.()
    readyUploads.length = 0
  }

  function tileStats(): TileStats {
    let bytes = 0
    for (const entry of tiles.values()) bytes += entry.bytes
    return {
      count: tiles.size,
      bytes,
      queued: requestQueue.length,
      ready: readyUploads.length,
      uploadMs: totalUploadMs
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    discardPendingLoads()
    for (const entry of tiles.values()) gl.deleteTexture(entry.texture)
    gl.deleteTexture(placeholder)
    releasePreview()
    // Free the buffers too.
    releaseMaskTarget()
    releaseSceneTarget()
    if (maskBufferInfo) {
      deleteBufferInfo(maskBufferInfo)
      maskBufferInfo = null
    }
    if (maskVao && maskVao.vertexArrayObject) {
      gl.deleteVertexArray(maskVao.vertexArrayObject)
      maskVao = null
    }
    maskShapes = []
    tiles.clear()
    if (pillBufferInfo) {
      deleteBufferInfo(pillBufferInfo)
      pillBufferInfo = null
    }
    if (pillVao && pillVao.vertexArrayObject) {
      gl.deleteVertexArray(pillVao.vertexArrayObject)
      pillVao = null
    }
    if (routeBufferInfo) {
      deleteBufferInfo(routeBufferInfo)
      routeBufferInfo = null
    }
    if (routeVao && routeVao.vertexArrayObject) {
      gl.deleteVertexArray(routeVao.vertexArrayObject)
      routeVao = null
    }
    if (scrimVao.vertexArrayObject) {
      gl.deleteVertexArray(scrimVao.vertexArrayObject)
    }
    if (quadVao.vertexArrayObject) {
      gl.deleteVertexArray(quadVao.vertexArrayObject)
    }
    if (spotVao.vertexArrayObject) {
      gl.deleteVertexArray(spotVao.vertexArrayObject)
    }
    for (const k in spotBufferInfo.attribs) {
      const buf = spotBufferInfo.attribs[k].buffer
      if (buf) gl.deleteBuffer(buf)
    }
    tileSource.dispose()
    // Free the context now; browsers cap them. Only for a detached canvas, or its next renderer is
    // dead. Callers must remove their listener first.
    if (!canvas.isConnected && !gl.isContextLost()) loseCtxExt?.loseContext()
  }

  ensurePreview()

  return {
    kind: 'webgl2',
    draw,
    resize,
    requestTier: (r, c, tier) => {
      if (disposed || gl.isContextLost()) return
      const entry = ensureTile(r, c)
      if (!entry) return
      if (entry.tier >= tier) return
      if (entry.pendingTier !== null && entry.pendingTier >= tier) return
      // First in line; the caller asked for it.
      enqueueTier(r, c, tier, entry, 0)
      pumpQueue()
    },
    setPoints,
    setRouteOverlay,
    setDebugHitboxes,
    setSurfaceVisible,
    setSurfaceImpulses: (impulses) => {
      surfaceImpulses = impulses
    },
    isContextLost: () => gl.isContextLost(),
    releaseTiles,
    isPreviewReady: () => previewTexture !== null,
    tileStats,
    debug: loseCtxExt
      ? {
          loseContext: () => loseCtxExt.loseContext(),
          restoreContext: () => loseCtxExt.restoreContext()
        }
      : undefined,
    dispose
  }
}

function createPlaceholderTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, PLACEHOLDER_PIXEL)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return tex
}

/** Writes into `out`, to avoid allocations. */
function buildTransformMat3(transform: Transform, cssW: number, cssH: number, out: Float32Array): Float32Array {
  const { tx, ty, scale } = transform
  const sx = 2 / cssW
  const sy = -2 / cssH
  out[0] = scale * sx
  out[1] = 0
  out[2] = 0
  out[3] = 0
  out[4] = scale * sy
  out[5] = 0
  out[6] = tx * sx - 1
  out[7] = ty * sy + 1
  out[8] = 1
  return out
}
