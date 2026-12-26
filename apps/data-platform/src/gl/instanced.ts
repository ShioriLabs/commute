/** Vertex arrays per pass: a shared quad plus per-instance data. */
import * as twgl from 'twgl.js'
import type { Programs } from './programs'
import type { NetworkScene } from '../scene/network-scene'
import type { JpmScene } from '../scene/jpm-scene'

export interface InstancedPass {
  vao: twgl.VertexArrayInfo
  instanceCount: number
}

/** A pass whose highlight can change at runtime. */
export interface HighlightablePass extends InstancedPass {
  setHighlight(gl: WebGL2RenderingContext, data: Float32Array): void
}

export interface TrainPass {
  vao: twgl.VertexArrayInfo
  bufferInfo: twgl.BufferInfo
  offsets: Float32Array // reused CPU buffer, updated per hop
  colors: Float32Array
  count: number
  update(gl: WebGL2RenderingContext): void // re-upload offsets
}

/** The quad plus instance data. Re-sends the four corners, which is cheap. */
const QUAD_CORNERS = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])

function buildInstanced(
  gl: WebGL2RenderingContext,
  program: twgl.ProgramInfo,
  instanceArrays: twgl.Arrays,
  instanceCount: number
): InstancedPass {
  const arrays: twgl.Arrays = {
    a_quad: { numComponents: 2, data: QUAD_CORNERS },
    ...instanceArrays
  }
  const bufferInfo = twgl.createBufferInfoFromArrays(gl, arrays)
  const vao = twgl.createVertexArrayInfo(gl, program, bufferInfo)
  return { vao, instanceCount }
}

/** Like buildInstanced, with a highlight buffer that can be re-uploaded. */
function buildHighlightable(
  gl: WebGL2RenderingContext,
  program: twgl.ProgramInfo,
  instanceArrays: twgl.Arrays,
  instanceCount: number
): HighlightablePass {
  const arrays: twgl.Arrays = {
    a_quad: { numComponents: 2, data: QUAD_CORNERS },
    ...instanceArrays,
    a_isHighlight: {
      numComponents: 1,
      data: new Float32Array(instanceCount),
      divisor: 1,
      drawType: gl.DYNAMIC_DRAW
    }
  }
  const bufferInfo = twgl.createBufferInfoFromArrays(gl, arrays)
  const vao = twgl.createVertexArrayInfo(gl, program, bufferInfo)

  function setHighlight(g: WebGL2RenderingContext, data: Float32Array): void {
    const attrib = bufferInfo.attribs!.a_isHighlight!
    g.bindBuffer(g.ARRAY_BUFFER, attrib.buffer)
    g.bufferSubData(g.ARRAY_BUFFER, 0, data)
  }

  return { vao, instanceCount, setHighlight }
}

export function buildFieldPass(
  gl: WebGL2RenderingContext,
  programs: Programs,
  scene: NetworkScene
): InstancedPass {
  return buildInstanced(
    gl,
    programs.field,
    {
      a_offset: { numComponents: 3, data: scene.field.offsets, divisor: 1 },
      // Static; a uniform drives the reveal.
      a_isLogo: { numComponents: 1, data: scene.field.isLogo, divisor: 1 }
    },
    scene.field.count
  )
}

export function buildDotPass(
  gl: WebGL2RenderingContext,
  programs: Programs,
  scene: NetworkScene
): HighlightablePass {
  return buildHighlightable(
    gl,
    programs.dot,
    {
      a_offset: { numComponents: 3, data: scene.dots.offsets, divisor: 1 },
      a_color: { numComponents: 3, data: scene.dots.colors, divisor: 1 },
      a_radius: { numComponents: 1, data: scene.dots.radii, divisor: 1 },
      a_order: { numComponents: 1, data: scene.dots.order, divisor: 1 }
    },
    scene.dots.count
  )
}

export function buildStationPass(
  gl: WebGL2RenderingContext,
  programs: Programs,
  scene: NetworkScene
): HighlightablePass {
  return buildHighlightable(
    gl,
    programs.station,
    {
      a_offset: { numComponents: 3, data: scene.stations.offsets, divisor: 1 },
      a_radius: { numComponents: 1, data: scene.stations.radii, divisor: 1 }
    },
    scene.stations.count
  )
}

/** All static; a uniform drives the unfold. Order matters: sorted back to front. */
export function buildJpmPass(
  gl: WebGL2RenderingContext,
  programs: Programs,
  jpm: JpmScene
): InstancedPass {
  return buildInstanced(
    gl,
    programs.jpm,
    {
      a_flat: { numComponents: 3, data: jpm.flat, divisor: 1 },
      a_solid: { numComponents: 3, data: jpm.solid, divisor: 1 },
      a_color: { numComponents: 3, data: jpm.colors, divisor: 1 },
      a_radius: { numComponents: 1, data: jpm.radii, divisor: 1 },
      a_level: { numComponents: 1, data: jpm.levels, divisor: 1 }
    },
    jpm.count
  )
}

/** One instance per train, re-uploaded each hop. */
export function buildTrainPass(
  gl: WebGL2RenderingContext,
  programs: Programs,
  colors: Float32Array,
  count: number
): TrainPass {
  const offsets = new Float32Array(count * 3)
  const arrays: twgl.Arrays = {
    a_quad: { numComponents: 2, data: QUAD_CORNERS },
    a_offset: { numComponents: 3, data: offsets, divisor: 1, drawType: gl.DYNAMIC_DRAW },
    a_color: { numComponents: 3, data: colors, divisor: 1 }
  }
  const bufferInfo = twgl.createBufferInfoFromArrays(gl, arrays)
  const vao = twgl.createVertexArrayInfo(gl, programs.train, bufferInfo)

  function update(g: WebGL2RenderingContext): void {
    const attrib = bufferInfo.attribs!.a_offset!
    g.bindBuffer(g.ARRAY_BUFFER, attrib.buffer)
    g.bufferSubData(g.ARRAY_BUFFER, 0, offsets)
  }

  return { vao, bufferInfo, offsets, colors, count, update }
}
