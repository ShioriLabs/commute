/** Perspective camera, damped towards a target pose. Overlays must project through the same matrix. */
import * as twgl from 'twgl.js'

const { m4 } = twgl

export type Vec3Tuple = [number, number, number]

/** The orbit a pose came from. Interpolate in this space, or the camera dives through the scene. */
export interface PoseOrbit {
  yaw: number // radians around +Y, 0 on the +Z axis
  pitch: number // radians above the ground, PI/2 looks straight down
  dist: number // camera distance from target
}

export interface Pose {
  eye: Vec3Tuple
  target: Vec3Tuple
  up: Vec3Tuple
  fovY: number // radians
  /** Set by framingPose(); lets poses interpolate by orbit. */
  orbit?: PoseOrbit
}

export interface ProjectResult {
  x: number // CSS px
  y: number // CSS px
  depth: number // clip-space z, beyond ±1 is outside
  visible: boolean // in front of the camera and near the viewport
}

/** Smoothing time. Higher is slower. */
const DEFAULT_TAU_MS = 180

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

/** Lerp an angle the short way round. */
export function lerpAngle(a: number, b: number, t: number): number {
  const TWO_PI = Math.PI * 2
  let d = (b - a) % TWO_PI
  if (d > Math.PI) d -= TWO_PI
  if (d < -Math.PI) d += TWO_PI
  return a + d * t
}

export interface Camera {
  setTarget(pose: Pose): void
  snap(pose: Pose): void
  update(dtMs: number): void
  /** The current view-projection matrix. */
  viewProj(aspect: number): Float32Array
  /** Project a world point to CSS pixels, with the last viewProj. */
  project(world: Vec3Tuple, viewportW: number, viewportH: number): ProjectResult
  readonly pose: Pose
}

export function createCamera(initial: Pose, tauMs: number = DEFAULT_TAU_MS): Camera {
  const live: Pose = clonePose(initial)
  let goal: Pose = clonePose(initial)
  let lastViewProj = m4.identity() as Float32Array

  function clonePose(p: Pose): Pose {
    return {
      eye: [...p.eye] as Vec3Tuple,
      target: [...p.target] as Vec3Tuple,
      up: [...p.up] as Vec3Tuple,
      fovY: p.fovY,
      ...(p.orbit ? { orbit: { ...p.orbit } } : {})
    }
  }

  function setTarget(pose: Pose): void {
    goal = clonePose(pose)
  }

  function snap(pose: Pose): void {
    goal = clonePose(pose)
    live.eye = [...pose.eye] as Vec3Tuple
    live.target = [...pose.target] as Vec3Tuple
    live.up = [...pose.up] as Vec3Tuple
    live.fovY = pose.fovY
    live.orbit = pose.orbit ? { ...pose.orbit } : undefined
  }

  function update(dtMs: number): void {
    // Independent of frame rate.
    const t = 1 - Math.exp(-dtMs / tauMs)
    live.fovY = lerp(live.fovY, goal.fovY, t)
    for (let i = 0; i < 3; i++) {
      live.target[i] = lerp(live.target[i]!, goal.target[i]!, t)
    }
    // Damp in orbit space, or the camera cuts through the scene.
    if (live.orbit && goal.orbit) {
      const o = live.orbit
      o.yaw = lerpAngle(o.yaw, goal.orbit.yaw, t)
      o.pitch = lerp(o.pitch, goal.orbit.pitch, t)
      o.dist = lerp(o.dist, goal.orbit.dist, t)
      const resolved = orbit(live.target, o, live.fovY)
      live.eye = resolved.eye
      live.up = resolved.up
      return
    }
    for (let i = 0; i < 3; i++) {
      live.eye[i] = lerp(live.eye[i]!, goal.eye[i]!, t)
      live.up[i] = lerp(live.up[i]!, goal.up[i]!, t)
    }
  }

  function viewProj(aspect: number): Float32Array {
    const proj = m4.perspective(live.fovY, aspect, 0.1, 500)
    // lookAt returns the camera's matrix, so invert it.
    const camWorld = m4.lookAt(live.eye, live.target, live.up)
    const view = m4.inverse(camWorld)
    lastViewProj = m4.multiply(proj, view) as Float32Array
    return lastViewProj
  }

  function project(world: Vec3Tuple, viewportW: number, viewportH: number): ProjectResult {
    // clip = viewProj * [x,y,z,1]
    const m = lastViewProj
    const x = world[0]
    const y = world[1]
    const z = world[2]
    const cx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!
    const cy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!
    const cz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!
    const cw = m[3]! * x + m[7]! * y + m[11]! * z + m[15]!
    if (cw <= 0) {
      // Behind the camera.
      return { x: 0, y: 0, depth: Infinity, visible: false }
    }
    const ndcX = cx / cw
    const ndcY = cy / cw
    const ndcZ = cz / cw
    const px = (ndcX * 0.5 + 0.5) * viewportW
    const py = (1 - (ndcY * 0.5 + 0.5)) * viewportH
    const visible = ndcX >= -1.2 && ndcX <= 1.2 && ndcY >= -1.2 && ndcY <= 1.2 && ndcZ <= 1
    return { x: px, y: py, depth: ndcZ, visible }
  }

  return {
    setTarget,
    snap,
    update,
    viewProj,
    project,
    get pose() {
      return live
    }
  }
}

/** Turn yaw, pitch and distance into eye and up. Share this between authored and interpolated poses. */
export function orbit(target: Vec3Tuple, o: PoseOrbit, fovY: number): Pose {
  // Back along the yaw, up by the pitch.
  const horiz = Math.cos(o.pitch) * o.dist
  const sinYaw = Math.sin(o.yaw)
  const cosYaw = Math.cos(o.yaw)
  const eye: Vec3Tuple = [
    target[0] + sinYaw * horiz,
    target[1] + Math.sin(o.pitch) * o.dist,
    target[2] + cosYaw * horiz
  ]
  // lookAt fails straight down, so blend up towards the yawed backward direction.
  const pitchDeg = (o.pitch * 180) / Math.PI
  const flatBlend = smoothstepEdge(pitchDeg, 78, 89) // 0 below 78°, 1 by 89°
  const up: Vec3Tuple = [
    -sinYaw * flatBlend,
    1 - flatBlend, // +Y fades out towards top-down
    -cosYaw * flatBlend // the yawed -Z fades in
  ]
  return { eye, target: [...target] as Vec3Tuple, up, fovY, orbit: { ...o } }
}

/** Frame a world box. `pitchDeg` 90 looks straight down, `yawDeg` orbits, `fit` pads (1 is tight). */
export function framingPose(
  center: Vec3Tuple,
  hx: number,
  hz: number,
  pitchDeg: number,
  fovY: number,
  aspect: number,
  fit = 1.15,
  yawDeg = 0
): Pose {
  // Far enough to fit the larger side.
  const halfV = Math.max(hz, hx / aspect) * fit
  const dist = halfV / Math.tan(fovY / 2)
  return orbit(
    center,
    { yaw: (yawDeg * Math.PI) / 180, pitch: (pitchDeg * Math.PI) / 180, dist },
    fovY
  )
}

function smoothstepEdge(x: number, e0: number, e1: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}
