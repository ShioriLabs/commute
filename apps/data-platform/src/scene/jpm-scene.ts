/**
 * JPM Dukuh Atas as dots. Each dot has a flat seat on the map and a place in the building; the
 * shader moves between them. Iterate in scratch/jpm/jpm_proto.py, then port. Entering from the
 * south bank is free: verified on site, not documented, so never "fix" it from articles. Only the
 * river crossing is paid, through gates inside KCI Sudirman, not on the bridge.
 */
import type { NetworkScene, Vec3 } from './network-scene'
import { JPM_OUTLINE_XZ, JPM_OUTLINE_ZONE, JPM_OUTLINE_H } from './jpm-footprint'

const M = 1 / 12 // metres to world units (1 u is about 12 m)
/** Exaggerate heights, which look flat at this dot size. */
const VX = 2.2

const SPAN = 331 * M // KCI-SUD to LRTJBDB-DKA, from GTFS
const BEARING_SOLID = 141
const BEARING_FLAT = 180
const LATTICE_RUN = 3.0 // the same corridor on the lattice

/**
 * The beat's yaw. Dots are sorted for this view, since there is no depth buffer. Keep it oblique to
 * both long axes.
 */
export const JPM_YAW = 142
export const JPM_PITCH = 28 // the flattest tilt on the page

/** Scales every dot radius. Change together with PLATE_STEP, or the surface gaps or blobs. */
const JPM_DOT_SCALE = 0.36

export const JPM_LEVELS = {
  canal: -0.12, // water, just below the field
  peron: -3 * M * VX, // KCI Sudirman's platforms, below street level
  street: 0,
  l2: 9 * M * VX, // main concourse, Lantai 2
  l3: 14 * M * VX, // retail floor, Lantai 3
  canopy: 13.5 * M * VX, // walkway canopy, the roof's low part
  roofb: 16.6 * M * VX, // building roof, the high part
  lrt: 17 * M * VX, // LRT platforms
  lrttop: 24 * M * VX // top of the LRT's roof
} as const

/** Greys to match the map. Operator colours come from NETWORK. */
const C_DECK = '#9aa3b5'
const C_GLASS = '#4d5666'
const C_STRUCT = '#7b8496'
const C_GATE = '#f5b400' // the paid gate line

/** Dot spacing. Change together with JPM_DOT_SCALE. Cost grows with the square. */
const PLATE_STEP = 0.15
const ROOF_STEP = 0.18

export interface JpmScene {
  flat: Float32Array // vec3, world space
  solid: Float32Array // vec3, world space, anchor included
  colors: Float32Array // vec3 RGB, 0..1
  radii: Float32Array
  levels: Float32Array // height rank 0..1, staggers the unfold
  count: number
  /** The paid gate, for the overlay. */
  gate: Vec3
  /** Centre of the solid shape, for framing. */
  center: Vec3
  /** The structure's real ends. The map's station dots sit elsewhere. */
  ends: { lrt: Vec3, kci: Vec3 }
  /** The deck's midpoint along its path, above the roof. */
  span: Vec3
}

interface RawDot {
  flat: [number, number, number]
  solid: [number, number, number]
  color: string
  radius: number
}

/**
 * Plan to world: +z goes to compass bearing `deg`. Must be a pure rotation, or the plan mirrors.
 * Keep in step with jpm_proto.py's _rot.
 */
function rot(x: number, z: number, deg: number): [number, number] {
  const th = ((deg + 180) * Math.PI) / 180
  const ca = Math.cos(th)
  const sa = Math.sin(th)
  return [x * ca - z * sa, x * sa + z * ca]
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

export function buildJpmScene(scene: NetworkScene): JpmScene | null {
  // Anchor on the map's own run. Without the stations, draw nothing.
  const sud = scene.stationWorld.get('KCI-SUD')
  const dka = scene.stationWorld.get('LRTJBDB-DKA')
  if (!sud || !dka) return null
  const mid: Vec3 = { x: (sud.x + dka.x) / 2, y: 0, z: (sud.z + dka.z) / 2 }

  // Keep the flat dots inside one line dot, so the corridor looks unchanged.
  const STRUCT_HALF_W = 14
  const FLAT_HALF_W = 0.16

  const dots: RawDot[] = []

  function flatFor(x: number, z: number): [number, number, number] {
    const t = Math.min(1, Math.max(0, z / SPAN + 0.5))
    const lat = Math.max(-1, Math.min(1, x / STRUCT_HALF_W)) * FLAT_HALF_W
    const [fx, fz] = rot(lat, (t - 0.5) * LATTICE_RUN, BEARING_FLAT)
    return [mid.x + fx, 0, mid.z + fz]
  }

  function emit(x: number, y: number, z: number, color: string, radius = 0.2): void {
    const [sx, sz] = rot(x, z, BEARING_SOLID)
    dots.push({
      flat: flatFor(x, z),
      solid: [mid.x + sx, y, mid.z + sz],
      color,
      radius
    })
  }

  function bar(
    x0: number, z0: number, x1: number, z1: number,
    y: number, n: number, color: string, radius = 0.2
  ): void {
    for (let i = 0; i < n; i++) {
      const f = i / Math.max(1, n - 1)
      emit(x0 + (x1 - x0) * f, y, z0 + (z1 - z0) * f, color, radius)
    }
  }

  /** `clip` drops dots outside the footprint, where the outline narrows. */
  function ramp(
    x0: number, z0: number, y0: number, x1: number, z1: number, y1: number,
    n: number, color: string, width = 0, wn = 1, clip = false
  ): void {
    const dx = x1 - x0
    const dz = z1 - z0
    const len = Math.hypot(dx, dz) || 1
    const px = -dz / len
    const pz = dx / len
    for (let i = 0; i < n; i++) {
      const f = i / Math.max(1, n - 1)
      for (let k = 0; k < wn; k++) {
        const w = wn === 1 ? 0 : (k / (wn - 1) - 0.5) * width
        const ex = x0 + dx * f + px * w
        const ez = z0 + dz * f + pz * w
        if (clip && !inside(ex, ez)) continue
        emit(ex, y0 + (y1 - y0) * f, ez, color)
      }
    }
  }

  function blob(
    cx: number, cz: number, y: number, rx: number, rz: number,
    color: string, rings = 2, n = 16, height = 0
  ): void {
    const ys = height <= 0 ? [y] : [y, y + height]
    for (const ly of ys) {
      for (let k = 0; k < rings; k++) {
        const f = 1 - k * 0.42
        for (let i = 0; i < n; i++) {
          const a = (2 * Math.PI * i) / n
          emit(cx + rx * f * Math.cos(a), ly, cz + rz * f * Math.sin(a), color)
        }
      }
    }
  }

  const L = JPM_LEVELS

  // Draw the JPM alone. The scratch bench has the surroundings.

  // the footprint
  const on = JPM_OUTLINE_XZ.length / 2
  const ox = new Float64Array(on)
  const oz = new Float64Array(on)
  for (let i = 0; i < on; i++) {
    ox[i] = JPM_OUTLINE_XZ[i * 2]! / 10
    oz[i] = JPM_OUTLINE_XZ[i * 2 + 1]! / 10
  }
  let bx0 = Infinity
  let bx1 = -Infinity
  let bz0 = Infinity
  let bz1 = -Infinity
  for (let i = 0; i < on; i++) {
    bx0 = Math.min(bx0, ox[i]!)
    bx1 = Math.max(bx1, ox[i]!)
    bz0 = Math.min(bz0, oz[i]!)
    bz1 = Math.max(bz1, oz[i]!)
  }

  function inside(x: number, z: number): boolean {
    let hit = false
    for (let i = 0, j = on - 1; i < on; j = i++) {
      const xi = ox[i]!
      const zi = oz[i]!
      const xj = ox[j]!
      const zj = oz[j]!
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
        hit = !hit
      }
    }
    return hit
  }

  /** Roof height from the nearest outline point. */
  function hAt(x: number, z: number): number {
    let best = 0
    let bd = Infinity
    for (let i = 0; i < on; i++) {
      const d = (ox[i]! - x) ** 2 + (oz[i]! - z) ** 2
      if (d < bd) {
        bd = d
        best = JPM_OUTLINE_H[i]! / 100
      }
    }
    return best
  }

  /** A flat roof with one fold, by H. */
  const roofY = (h: number): number => L.canopy + (L.roofb - L.canopy) * h

  // the L2 plate
  for (let x = Math.ceil(bx0 / PLATE_STEP) * PLATE_STEP; x <= bx1; x += PLATE_STEP) {
    for (let z = Math.ceil(bz0 / PLATE_STEP) * PLATE_STEP; z <= bz1; z += PLATE_STEP) {
      if (inside(x, z)) emit(x, L.l2, z, C_DECK, 0.17)
    }
  }
  // the roof plate
  for (let x = Math.ceil(bx0 / ROOF_STEP) * ROOF_STEP; x <= bx1; x += ROOF_STEP) {
    for (let z = Math.ceil(bz0 / ROOF_STEP) * ROOF_STEP; z <= bz1; z += ROOF_STEP) {
      if (inside(x, z)) emit(x, roofY(hAt(x, z)), z, C_DECK, 0.17)
    }
  }

  // roof edge, deck parapet, glass row and box girder, along the outline
  for (let i = 0; i < on; i++) {
    const x = ox[i]!
    const z = oz[i]!
    const zn = JPM_OUTLINE_ZONE.charCodeAt(i) - 48
    const h = JPM_OUTLINE_H[i]! / 100
    emit(x, roofY(h), z, C_DECK)
    emit(x, L.l2 + 0.3, z, C_DECK)
    if (zn === 1) emit(x, L.l2 + 0.3 + (roofY(h) - L.l2 - 0.3) * 0.5, z, C_GLASS, 0.16)
    if (zn === 2) emit(x, L.l2 - 0.22, z, C_DECK)
  }

  // the deck centreline
  const DECK: [number, number][] = [
    [-5.5, 9.3], [-4.7, 7.5], [-4.3, 6.1], [-2.5, 3.2], [-0.8, 0.6],
    [1.1, -2.1], [2.4, -3.7], [4.3, -5.0], [6.0, -6.3], [7.1, -7.3],
    [7.8, -8.1]
  ]
  const segLens = DECK.slice(0, -1).map((a, i) =>
    Math.hypot(DECK[i + 1]![0] - a[0], DECK[i + 1]![1] - a[1]))
  const pathTotal = segLens.reduce((s, v) => s + v, 0)
  function along(f: number): [number, number, number, number] {
    let want = f * pathTotal
    for (let i = 0; i < segLens.length; i++) {
      const sl = segLens[i]!
      if (want <= sl || i === segLens.length - 1) {
        const g = Math.min(1, want / sl)
        const [ax, az] = DECK[i]!
        const [bx, bz] = DECK[i + 1]!
        return [ax + (bx - ax) * g, az + (bz - az) * g, (bx - ax) / sl, (bz - az) / sl]
      }
      want -= sl
    }
    throw new Error('unreachable')
  }

  // where the building sits along the path (measured)
  const BUILD_START = 0.16
  const BUILD_END = 0.68

  // Lantai 3, two rows
  for (let i = 0; i < 13; i++) {
    const f = BUILD_START + 0.01 + ((BUILD_END - BUILD_START - 0.02) * i) / 12
    const [x, z, dx, dz] = along(f)
    for (const off of [-0.35, 0.35]) {
      const ex = x + -dz * off
      const ez = z + dx * off
      if (inside(ex, ez)) emit(ex, L.l3, ez, C_GLASS)
    }
  }
  // truss diagonals on both facades
  for (let i = 0; i < 14; i++) {
    const f = BUILD_START + 0.01 + ((BUILD_END - BUILD_START - 0.02) * i) / 13
    const [x, z, dx, dz] = along(f)
    const lean = i % 2 === 0 ? 0.55 : -0.55
    for (const off of [-0.75, 0.75]) {
      ramp(
        x + -dz * off, z + dx * off, L.l2 + 0.08,
        x + -dz * off + dx * lean, z + dx * off + dz * lean,
        L.roofb - 0.12, 5, C_STRUCT, 0, 1, true
      )
    }
  }

  // the walkway's crisscross truss
  const XN = 12
  for (let i = 0; i < XN; i++) {
    const f0 = 0.70 + ((0.985 - 0.70) * i) / XN
    const f1 = 0.70 + ((0.985 - 0.70) * (i + 1)) / XN
    const [x0, z0, d0x, d0z] = along(f0)
    const [x1, z1, d1x, d1z] = along(f1)
    for (const off of [-0.55, 0.55]) {
      const ax = x0 - d0z * off
      const az = z0 + d0x * off
      const bx = x1 - d1z * off
      const bz = z1 + d1x * off
      ramp(ax, az, L.l2 + 0.28, bx, bz, L.canopy - 0.06, 4, C_STRUCT, 0, 1, true)
      ramp(ax, az, L.canopy - 0.06, bx, bz, L.l2 + 0.28, 4, C_STRUCT, 0, 1, true)
    }
  }

  // The descent into Sudirman, with the gate line at platform level inside.
  ramp(8.2, -10.6, L.l2, 6.8, -11.2, L.peron, 6, C_DECK, 0.7, 2)
  bar(6.5, -11.05, 7.1, -11.5, L.peron + 0.05, 5, C_GATE, 0.24)
  // the gate hall
  blob(6.6, -11.3, 0.3, 0.9, 0.7, C_GLASS, 1, 8)

  // Sort back to front for the beat's camera.
  const yawR = (JPM_YAW * Math.PI) / 180
  const pitchR = (JPM_PITCH * Math.PI) / 180
  const fwd = [
    -Math.sin(yawR) * Math.cos(pitchR),
    -Math.sin(pitchR),
    -Math.cos(yawR) * Math.cos(pitchR)
  ] as const
  dots.sort((a, b) =>
    (b.solid[0] * fwd[0] + b.solid[1] * fwd[1] + b.solid[2] * fwd[2])
    - (a.solid[0] * fwd[0] + a.solid[1] * fwd[1] + a.solid[2] * fwd[2])
  )

  const n = dots.length
  const flat = new Float32Array(n * 3)
  const solid = new Float32Array(n * 3)
  const colors = new Float32Array(n * 3)
  const radii = new Float32Array(n)
  const levels = new Float32Array(n)
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let i = 0; i < n; i++) {
    const d = dots[i]!
    flat.set(d.flat, i * 3)
    solid.set(d.solid, i * 3)
    colors.set(hexToRgb(d.color), i * 3)
    radii[i] = d.radius * JPM_DOT_SCALE
    levels[i] = Math.min(1, Math.max(0, d.solid[1] / L.lrt))
    minX = Math.min(minX, d.solid[0])
    maxX = Math.max(maxX, d.solid[0])
    minZ = Math.min(minZ, d.solid[2])
    maxZ = Math.max(maxZ, d.solid[2])
  }

  // Keep in step with the C_GATE bar above.
  const [gx, gz] = rot(6.8, -11.28, BEARING_SOLID)

  // DECK[0] meets the LRT concourse; the descent ends inside Sudirman. Label at deck level.
  const [lx, lz] = rot(DECK[0]![0], DECK[0]![1], BEARING_SOLID)
  const [kx, kz] = rot(8.2, -10.6, BEARING_SOLID)

  // By length along the deck; the box centre is off the bend.
  const [midPx, midPz] = along(0.5)
  const [spx, spz] = rot(midPx, midPz, BEARING_SOLID)
  return {
    flat,
    solid,
    colors,
    radii,
    levels,
    count: n,
    gate: { x: mid.x + gx, y: L.peron + 0.3, z: mid.z + gz },
    center: { x: (minX + maxX) / 2, y: L.l2 * 0.9, z: (minZ + maxZ) / 2 },
    ends: {
      lrt: { x: mid.x + lx, y: L.l2 + 0.6, z: mid.z + lz },
      kci: { x: mid.x + kx, y: L.l2 + 0.6, z: mid.z + kz }
    },
    // Above the roof, clear of the dots.
    span: { x: mid.x + spx, y: L.roofb + 1.2, z: mid.z + spz }
  }
}
