/** The render loop. Overlays position through onFrame, with the same matrix. */
import * as twgl from 'twgl.js'
import type { Camera, Vec3Tuple } from './camera'
import { createPrograms } from './programs'
import {
  buildFieldPass,
  buildDotPass,
  buildStationPass,
  buildTrainPass,
  buildJpmPass,
  type HighlightablePass,
  type InstancedPass,
  type TrainPass
} from './instanced'
import type { JpmScene } from '../scene/jpm-scene'
import {
  type HighlightId,
  type NetworkScene,
  FIELD_COLOR,
  FIELD_RADIUS,
  TRAIN_RADIUS,
  TRAINS_PER_LINE,
  TRAIN_STEP_MS
} from '../scene/network-scene'
import { ACCENT_HEX, hexToRgbFloat } from '../theme/line-colors'

const DRAW_IN_MS = 1700
const MAX_DPR = 2

const STATION_COLOR: Vec3Tuple = [0xcb / 255, 0xd0 / 255, 0xda / 255]
/** The brand accent. */
const LOGO_COLOR: Vec3Tuple = hexToRgbFloat(ACCENT_HEX)

export interface ProjectFn {
  (world: Vec3Tuple, vpW: number, vpH: number): {
    x: number
    y: number
    depth: number
    visible: boolean
  }
}

export interface FrameContext {
  project: ProjectFn
  viewportW: number
  viewportH: number
  progress: number
  highlightMix: number
}

export interface Renderer {
  start(): void
  stop(): void
  resize(): void
  /**
   * Follow the canvas box for `ms`, resizing before each draw. Never call resize() from your own
   * rAF; it clears the canvas.
   */
  trackBox(ms: number): void
  /** Highlight strength, 0 to 1. Eased. */
  setHighlightMix(target: number): void
  /** What to highlight. Swap while the mix is near 0, or it jumps. */
  setHighlightSet(id: HighlightId): void
  /** Light the wordmark, 0 to 1. Eased. */
  setLogoMix(target: number): void
  /** Unfold the JPM structure, 0 to 1. Eased. */
  setJpmMorph(target: number): void
  dispose(): void
}

interface TrainState {
  routeIndex: number // into scene.trainRoutes
  pos: number // into the route's points
}

export function createRenderer(opts: {
  gl: WebGL2RenderingContext
  canvas: HTMLCanvasElement
  scene: NetworkScene
  camera: Camera
  reduceMotion: boolean
  /** Null when its stations aren't in the network. */
  jpm?: JpmScene | null
  onFrame?: (ctx: FrameContext) => void
}): Renderer {
  const { gl, canvas, scene, camera, reduceMotion, jpm, onFrame } = opts

  const programs = createPrograms(gl)
  const fieldPass: InstancedPass = buildFieldPass(gl, programs, scene)
  const dotPass: HighlightablePass = buildDotPass(gl, programs, scene)
  const stationPass: HighlightablePass = buildStationPass(gl, programs, scene)
  const jpmPass: InstancedPass | null = jpm ? buildJpmPass(gl, programs, jpm) : null

  // Stagger the trains on each line.
  const trainStates: TrainState[] = []
  const trainColorList: number[] = []
  scene.trainRoutes.forEach((route, ri) => {
    for (let i = 0; i < TRAINS_PER_LINE; i++) {
      const pos = Math.floor((i / TRAINS_PER_LINE + Math.random() * 0.4) * route.points.length)
      trainStates.push({ routeIndex: ri, pos: pos % route.points.length })
      trainColorList.push(route.color[0], route.color[1], route.color[2])
    }
  })
  const trainCount = reduceMotion ? 0 : trainStates.length
  const trainPass: TrainPass | null
    = trainCount > 0
      ? buildTrainPass(gl, programs, new Float32Array(trainColorList), trainCount)
      : null

  let viewportW = 0
  let viewportH = 0
  let dpr = 1

  let running = false
  let rafId = 0
  let startTime = 0
  let lastTime = 0
  let lastTrainStep = 0
  let highlightMix = 0
  let highlightTarget = 0
  let highlightSet: HighlightId = 'none'
  let logoMix = 0
  let logoTarget = 0
  let jpmMix = 0
  let jpmTarget = 0
  // For tests: must not grow every frame.
  let highlightUploads = 0
  // Follow the box until then. See trackBox().
  let trackBoxUntil = 0

  function resize(): void {
    const rect = canvas.getBoundingClientRect()
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR)
    viewportW = rect.width
    viewportH = rect.height
    const w = Math.round(viewportW * dpr)
    const h = Math.round(viewportH * dpr)
    // Assigning a canvas size reallocates the buffer, even when equal.
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, canvas.width, canvas.height)
  }

  function setHighlightMix(target: number): void {
    highlightTarget = Math.max(0, Math.min(1, target))
  }

  function setLogoMix(target: number): void {
    logoTarget = Math.max(0, Math.min(1, target))
  }

  function setJpmMorph(target: number): void {
    jpmTarget = Math.max(0, Math.min(1, target))
  }

  function setHighlightSet(id: HighlightId): void {
    if (id === highlightSet) return
    const set = scene.highlights.get(id)
    if (!set) return
    highlightSet = id
    highlightUploads++
    dotPass.setHighlight(gl, set.dots)
    stationPass.setHighlight(gl, set.stations)
  }

  function stepTrains(now: number): void {
    if (!trainPass) return
    if (now - lastTrainStep > TRAIN_STEP_MS) {
      for (const t of trainStates) {
        const route = scene.trainRoutes[t.routeIndex]!
        t.pos = (t.pos + 1) % route.points.length
      }
      lastTrainStep = now
    }
    // Pack the positions.
    for (let i = 0; i < trainStates.length; i++) {
      const t = trainStates[i]!
      const p = scene.trainRoutes[t.routeIndex]!.points[t.pos]!
      trainPass.offsets[i * 3] = p.x
      trainPass.offsets[i * 3 + 1] = p.y
      trainPass.offsets[i * 3 + 2] = p.z
    }
    trainPass.update(gl)
  }

  function frame(now: number): void {
    // Resize before drawing; afterwards it would clear the frame.
    if (now < trackBoxUntil) resize()

    if (!startTime) {
      startTime = now
      lastTime = now
      lastTrainStep = now
    }
    const dt = now - lastTime
    lastTime = now

    const elapsed = now - startTime
    const progress = reduceMotion ? 1 : Math.min(elapsed / DRAW_IN_MS, 1)

    // Reduced motion snaps from the director.
    const hT = 1 - Math.exp(-dt / 200)
    highlightMix += (highlightTarget - highlightMix) * (reduceMotion ? 1 : hT)
    logoMix += (logoTarget - logoMix) * (reduceMotion ? 1 : hT)
    jpmMix += (jpmTarget - jpmMix) * (reduceMotion ? 1 : hT)
    camera.update(dt)

    const aspect = viewportW / Math.max(viewportH, 1)
    const viewProj = camera.viewProj(aspect)

    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA) // premultiplied alpha

    // World radius to clip offset.
    const tanHalf = Math.tan(camera.pose.fovY / 2)
    const uProj: [number, number] = [1 / (tanHalf * aspect), 1 / tanHalf]

    // 1. The field.
    gl.useProgram(programs.field.program)
    twgl.setBuffersAndAttributes(gl, programs.field, fieldPass.vao)
    twgl.setUniforms(programs.field, {
      u_viewProj: viewProj,
      u_proj: uProj,
      u_radius: FIELD_RADIUS,
      u_color: FIELD_COLOR,
      u_logoColor: LOGO_COLOR,
      u_logoMix: logoMix
    })
    twgl.drawBufferInfo(gl, fieldPass.vao, gl.TRIANGLE_STRIP, fieldPass.vao.numElements, 0, fieldPass.instanceCount)

    // 2. Line dots.
    gl.useProgram(programs.dot.program)
    twgl.setBuffersAndAttributes(gl, programs.dot, dotPass.vao)
    twgl.setUniforms(programs.dot, {
      u_viewProj: viewProj,
      u_proj: uProj,
      u_progress: progress,
      u_highlightMix: highlightMix,
      // fully grey before the structure finishes rising
      u_muteMix: Math.min(1, jpmMix * 1.4)
    })
    twgl.drawBufferInfo(gl, dotPass.vao, gl.TRIANGLE_STRIP, dotPass.vao.numElements, 0, dotPass.instanceCount)

    // 3. Trains, once half drawn in and outside the jpm beat.
    if (trainPass && progress > 0.5 && jpmMix < 0.999) {
      stepTrains(now)
      gl.useProgram(programs.train.program)
      twgl.setBuffersAndAttributes(gl, programs.train, trainPass.vao)
      twgl.setUniforms(programs.train, {
        u_viewProj: viewProj,
        u_proj: uProj,
        u_radius: TRAIN_RADIUS,
        u_fade: 1 - Math.min(1, jpmMix * 1.4)
      })
      twgl.drawBufferInfo(gl, trainPass.vao, gl.TRIANGLE_STRIP, trainPass.vao.numElements, 0, trainPass.count)
    }

    // 4. The JPM structure, only once unfolding. Draw it below the stations.
    if (jpmPass && jpmMix > 0.001) {
      gl.useProgram(programs.jpm.program)
      twgl.setBuffersAndAttributes(gl, programs.jpm, jpmPass.vao)
      twgl.setUniforms(programs.jpm, {
        u_viewProj: viewProj,
        u_proj: uProj,
        u_morph: jpmMix
      })
      twgl.drawBufferInfo(gl, jpmPass.vao, gl.TRIANGLE_STRIP, jpmPass.vao.numElements, 0, jpmPass.instanceCount)
    }

    // 5. Stations, on top.
    gl.useProgram(programs.station.program)
    twgl.setBuffersAndAttributes(gl, programs.station, stationPass.vao)
    twgl.setUniforms(programs.station, {
      u_viewProj: viewProj,
      u_proj: uProj,
      u_progress: progress,
      u_highlightMix: highlightMix,
      u_stationColor: STATION_COLOR
    })
    twgl.drawBufferInfo(gl, stationPass.vao, gl.TRIANGLE_STRIP, stationPass.vao.numElements, 0, stationPass.instanceCount)

    onFrame?.({
      project: (world, vpW, vpH) => camera.project(world, vpW, vpH),
      viewportW,
      viewportH,
      progress,
      highlightMix
    })

    if (running) rafId = requestAnimationFrame(frame)
  }

  function start(): void {
    if (running) return
    running = true
    rafId = requestAnimationFrame(frame)
  }

  function stop(): void {
    running = false
    if (rafId) cancelAnimationFrame(rafId)
    rafId = 0
  }

  function trackBox(ms: number): void {
    // Extend, never shorten.
    trackBoxUntil = Math.max(trackBoxUntil, performance.now() + ms)
  }

  function dispose(): void {
    stop()
  }

  resize()
  const api: Renderer = {
    start,
    stop,
    resize,
    trackBox,
    setHighlightMix,
    setHighlightSet,
    setLogoMix,
    setJpmMorph,
    dispose
  }

  // For browser checks in dev. Use defineProperty; a spread would freeze the getter.
  if (import.meta.env.DEV) {
    Object.defineProperty(api, 'debugHighlight', {
      get: () => ({ set: highlightSet, uploads: highlightUploads })
    })
  }

  return api
}
