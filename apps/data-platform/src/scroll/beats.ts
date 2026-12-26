/** The page's beats: a camera pose and highlight per section. */
import { framingPose, orbit, type Pose, type Vec3Tuple } from '../gl/camera'
import {
  HIGHLIGHT_CHAIN,
  MRT_FARE_FROM,
  MRT_FARE_TO,
  type HighlightId,
  type NetworkScene,
  type Vec3
} from '../scene/network-scene'
import { JPM_PITCH, JPM_YAW, type JpmScene } from '../scene/jpm-scene'

export type BeatId
  = 'hero' | 'jadwal' | 'topologi' | 'tarif' | 'jpm' | 'jpm-sud' | 'jpm-dka'
    | 'stasiun' | 'rute' | 'api' | 'cakupan' | 'footer'

export interface Beat {
  id: BeatId
  /** The section it belongs to. */
  selector: string
  pose: Pose
  /** 0 to 1. */
  highlight: number
  /** What to highlight. */
  highlightSet: HighlightId
  /** Subjects to step through while scrolling this beat. Overrides `highlightSet`. */
  highlightCycle?: readonly HighlightId[]
  /** Wordmark, 0 dark to 1 lit. */
  logo: number
  /** JPM unfold, 0 flat to 1 solid. */
  jpm: number
}

const DEG = Math.PI / 180

/** The mobile map band. See MapLayout. */
export const BAND_ASPECT = 1.43

/**
 * The canvas, and where the copy goes. Never derive `copyBeside` from the aspect: the mobile band
 * is landscape too.
 */
export interface MapLayout {
  /** Width / height. */
  aspect: number
  /** In CSS px. */
  frameW: number
  /** In CSS px. */
  frameH: number
  /** The copy sits in a column beside the map. */
  copyBeside: boolean
}

/** The full viewport: desktop, and mobile's hero and footer. */
export function viewportLayout(w: number, h: number): MapLayout {
  return {
    aspect: w / Math.max(h, 1),
    frameW: w,
    frameH: h,
    // md:, where the beats get two columns.
    copyBeside: w >= 768
  }
}

/** The mobile band, with the copy below it. */
export function bandLayout(w: number): MapLayout {
  return { aspect: BAND_ASPECT, frameW: w, frameH: w / BAND_ASPECT, copyBeside: false }
}

function centroid(scene: NetworkScene, ids: readonly string[]): Vec3 {
  let x = 0
  let z = 0
  let n = 0
  for (const id of ids) {
    const w = scene.stationWorld.get(id)
    if (!w) continue
    x += w.x
    z += w.z
    n++
  }
  return n ? { x: x / n, y: 0, z: z / n } : { x: 0, y: 0, z: 0 }
}

/** `full` frames the hero and footer, `band` the content beats. Pass `full` twice on desktop. */
export function buildBeats(
  scene: NetworkScene,
  full: MapLayout,
  band: MapLayout = full,
  jpm?: JpmScene | null
): Beat[] {
  const hx = (scene.bounds.max.x - scene.bounds.min.x) / 2
  const hz = (scene.bounds.max.z - scene.bounds.min.z) / 2

  /**
   * Tighten on narrow and short frames. These floors stop topologi from cropping; wide tablets need
   * a higher one.
   */
  const aspectFloor = (w: number): number =>
    Math.min(0.75, Math.max(0.36, 0.36 + ((w - 390) / 634) * 0.39))
  const narrowFor = (l: MapLayout): number => Math.min(
    // 1 from 16:10 up.
    Math.min(1, Math.max(aspectFloor(l.frameW), (l.aspect - 0.45) / 1.15)),
    // 1 from 760px tall, 0.62 at the band.
    Math.min(1, Math.max(0.62, (l.frameH - 140) / 620))
  )
  const narrow = narrowFor(band)
  const narrowFull = narrowFor(full)

  // Shift only when a plate sits beside the map.
  const twoColumn = band.copyBeside
  const twoColumnFull = full.copyBeside

  // Shift less on narrow two-column screens, or subjects leave the frame.
  const shiftScale = Math.min(1, Math.max(0.25, (band.frameW - 768) / 432))

  // The whole network from above. The copy is on the left, so move the map right.
  const heroShift = twoColumnFull ? hx * 0.34 : 0
  const hero = framingPose(
    [scene.bounds.center.x - heroShift, 0, scene.bounds.center.z],
    hx,
    hz,
    90, // straight down
    38 * DEG,
    full.aspect,
    1.35 * narrowFull
  )

  // Tilted and turned, so the grid runs diagonally.
  const chainCenter = centroid(scene, HIGHLIGHT_CHAIN)
  const mrt = scene.stationWorld.get('KCI-MTR')!
  const sudb = scene.stationWorld.get('KCI-SUDB')!
  const chainSpan = Math.hypot(mrt.x - sudb.x, mrt.z - sudb.z)
  // The copy is on the right, so push left along the camera's axis.
  const TOPO_YAW = 45
  const yawRad = TOPO_YAW * DEG
  // Without shiftScale, stations fall off tablets.
  const topoShift = twoColumn ? chainSpan * 0.3 * shiftScale : 0
  const topologi = framingPose(
    [
      chainCenter.x + Math.cos(yawRad) * topoShift,
      0,
      chainCenter.z - Math.sin(yawRad) * topoShift
    ],
    chainSpan / 2,
    chainSpan / 2,
    46, // bird's-eye tilt
    40 * DEG,
    band.aspect,
    1.35 * narrow, // tighter than the opening shot
    TOPO_YAW // grid on the diagonal
  )

  // Manggarai from above. The copy is on the left, so shift right.
  const mri = scene.stationWorld.get('KCI-MRI')!
  const jadwalShift = twoColumn ? 4 : 0
  const jadwal = framingPose(
    [mri.x - jadwalShift, 0, mri.z],
    10,
    10,
    90,
    42 * DEG,
    band.aspect,
    1.6 * narrow
  )

  // Turn the corridor to fit the frame. Keep pitch below 78, where orbit() starts to roll.
  const fareFrom = scene.stationWorld.get(MRT_FARE_FROM)!
  const fareTo = scene.stationWorld.get(MRT_FARE_TO)!
  const TARIF_YAW = 20
  const tarifYawRad = TARIF_YAW * DEG
  // Measure along the camera's axes, not the world's.
  const dx = fareTo.x - fareFrom.x
  const dz = fareTo.z - fareFrom.z
  const tarifHx = Math.abs(dx * Math.cos(tarifYawRad) - dz * Math.sin(tarifYawRad)) / 2
  const tarifHz = Math.abs(dx * Math.sin(tarifYawRad) + dz * Math.cos(tarifYawRad)) / 2
  // Less than this, and the corridor runs under the plate.
  const tarifShift = twoColumn ? Math.hypot(dx, dz) * 0.34 : 0
  // On mobile, push it down from under the plate.
  const tarifDrop = twoColumn ? 0 : Math.hypot(dx, dz) * 0.18
  // Never scale by `narrow`; the ends would leave the screen.
  const tarif = framingPose(
    [
      (fareFrom.x + fareTo.x) / 2 - Math.cos(tarifYawRad) * tarifShift - Math.sin(tarifYawRad) * tarifDrop,
      0,
      (fareFrom.z + fareTo.z) / 2 + Math.sin(tarifYawRad) * tarifShift - Math.cos(tarifYawRad) * tarifDrop
    ],
    // Pad, so the ends stay off the edge.
    tarifHx * 1.15,
    tarifHz * 1.15,
    72,
    40 * DEG,
    band.aspect,
    twoColumn ? 1.25 : 1.15,
    TARIF_YAW
  )

  // Rasuna Said from above. The copy is on the right, so shift left.
  const ras = scene.stationWorld.get('LRTJBDB-RAS')!
  const stasiunShift = twoColumn ? 4 : 0
  const stasiun = framingPose(
    [ras.x + stasiunShift, 0, ras.z],
    9,
    9,
    90,
    42 * DEG,
    band.aspect,
    1.6 * narrow
  )

  // Turned +45, so both legs are diagonal and end in the open half. -45 puts one under the plate.
  const RUTE_PITCH = 58
  const RUTE_YAW = 45
  const ruteYawRad = RUTE_YAW * DEG
  const ruteIds = ['LRTJBDB-PAN', 'LRTJBDB-CKK', 'KCI-CW', 'KCI-DRN', 'KCI-PSMB', 'KCI-PSM']
  const rutePts = ruteIds.map(id => scene.stationWorld.get(id)!).filter(Boolean)
  const ruteCx = (Math.min(...rutePts.map(p => p.x)) + Math.max(...rutePts.map(p => p.x))) / 2
  const ruteCz = (Math.min(...rutePts.map(p => p.z)) + Math.max(...rutePts.map(p => p.z))) / 2
  /** Measure along the camera's axes, not the world's. */
  const ruteScreen = rutePts.map(p => ({
    sx: (p.x - ruteCx) * Math.cos(ruteYawRad) - (p.z - ruteCz) * Math.sin(ruteYawRad),
    sy: (p.x - ruteCx) * Math.sin(ruteYawRad) + (p.z - ruteCz) * Math.cos(ruteYawRad)
  }))
  const ruteHx = (Math.max(...ruteScreen.map(p => p.sx)) - Math.min(...ruteScreen.map(p => p.sx))) / 2
  /** A tilt shortens depth by sin(pitch). */
  const ruteDepth = (Math.max(...ruteScreen.map(p => p.sy)) - Math.min(...ruteScreen.map(p => p.sy))) / 2
  const ruteHz = ruteDepth * Math.sin(RUTE_PITCH * DEG)
  // The copy is on the left. Without shiftScale, Cikoko leaves the screen on tablets.
  const ruteShift = twoColumn ? ruteHx * 0.62 * shiftScale : 0
  const rute = framingPose(
    [
      ruteCx - Math.cos(ruteYawRad) * ruteShift,
      0,
      ruteCz + Math.sin(ruteYawRad) * ruteShift
    ],
    ruteHx,
    ruteHz,
    RUTE_PITCH, // bird's-eye, turned
    42 * DEG,
    band.aspect,
    twoColumn ? 1.85 : 1.45,
    RUTE_YAW
  )

  // Rasuna Said, further back to leave room for the panel on its right.
  const apiShift = twoColumn ? 3 : 0
  const api = framingPose(
    [ras.x - apiShift, 0, ras.z],
    24,
    24,
    90, // straight down
    40 * DEG,
    band.aspect,
    1.5 * narrow
  )

  // The whole network. The copy stays left, or it covers MRT.
  const cakupanShift = twoColumn ? hx * 0.34 : 0
  const cakupan = framingPose(
    [scene.bounds.center.x - cakupanShift, 0, scene.bounds.center.z],
    hx,
    hz,
    90, // straight down
    38 * DEG,
    band.aspect,
    1.22 * narrow // tighter than the hero
  )

  // The wordmark, filling the width. Never scale by `narrow`.
  const wm = scene.wordmark
  const footer = framingPose(
    [wm.center.x, 0, wm.center.z],
    wm.halfX,
    wm.halfZ,
    90, // straight down
    38 * DEG,
    full.aspect,
    twoColumnFull ? 1.25 : 1.12
  )

  // Frame the solid shape, not the flat map. Shallow tilt, below orbit()'s roll band.
  let jpmPose: Pose | null = null
  // Both ends of the sweep; see below.
  let jpmSudPose: Pose | null = null
  let jpmDkaPose: Pose | null = null
  if (jpm) {
    // Any closer, and near dots turn into streaks.
    const JPM_MIN_DIST = 34
    const jpmYawRad = JPM_YAW * DEG
    const jpmPitchRad = JPM_PITCH * DEG
    const jc = jpm.center
    let minSx = Infinity
    let maxSx = -Infinity
    let minSv = Infinity
    let maxSv = -Infinity
    for (let i = 0; i < jpm.count; i++) {
      const dx = jpm.solid[i * 3]! - jc.x
      const dy = jpm.solid[i * 3 + 1]! - jc.y
      const dz = jpm.solid[i * 3 + 2]! - jc.z
      const sx = dx * Math.cos(jpmYawRad) - dz * Math.sin(jpmYawRad)
      const depth = dx * Math.sin(jpmYawRad) + dz * Math.cos(jpmYawRad)
      const sv = depth * Math.sin(jpmPitchRad) + dy * Math.cos(jpmPitchRad)
      minSx = Math.min(minSx, sx)
      maxSx = Math.max(maxSx, sx)
      minSv = Math.min(minSv, sv)
      maxSv = Math.max(maxSv, sv)
    }
    const jpmHx = (maxSx - minSx) / 2
    const jpmHv = (maxSv - minSv) / 2
    // The copy is on the left, so shift right.
    const jpmShift = twoColumn ? jpmHx * 0.4 * shiftScale : 0
    const framed = framingPose(
      [
        jc.x - Math.cos(jpmYawRad) * jpmShift,
        jc.y,
        jc.z + Math.sin(jpmYawRad) * jpmShift
      ],
      jpmHx,
      jpmHv,
      JPM_PITCH,
      40 * DEG,
      band.aspect,
      1.2 * narrow,
      JPM_YAW
    )
    jpmPose = framed.orbit && framed.orbit.dist < JPM_MIN_DIST
      ? orbit(framed.target, { ...framed.orbit, dist: JPM_MIN_DIST }, framed.fovY)
      : framed

    // Move only the target from Sudirman to the LRT, in a straight line.
    if (jpmPose.orbit) {
      const o = jpmPose.orbit
      // Pull in from the tips. Uneven, to clear the plate and the panel.
      const SUD_BIAS = 0.62
      const DKA_BIAS = 0.92
      const c = jpmPose.target
      const endTarget = (e: Vec3, bias: number): Vec3Tuple => [
        c[0] + (e.x - c[0]) * bias,
        c[1] + (e.y - c[1]) * bias,
        c[2] + (e.z - c[2]) * bias
      ]
      jpmSudPose = orbit(endTarget(jpm.ends.kci, SUD_BIAS), o, jpmPose.fovY)
      jpmDkaPose = orbit(endTarget(jpm.ends.lrt, DKA_BIAS), o, jpmPose.fovY)
    }
  }

  // In geographic order, ending on the API. The highlight dips to 0 between subjects.
  return [
    { id: 'hero', selector: '[data-beat=\'hero\']', pose: hero, highlight: 0, highlightSet: 'none', logo: 0, jpm: 0 },
    { id: 'jadwal', selector: '[data-beat=\'jadwal\']', pose: jadwal, highlight: 0, highlightSet: 'none', logo: 0, jpm: 0 },
    { id: 'topologi', selector: '[data-beat=\'topologi\']', pose: topologi, highlight: 1, highlightSet: 'cikarang', logo: 0, jpm: 0 },
    { id: 'tarif', selector: '[data-beat=\'tarif\']', pose: tarif, highlight: 1, highlightSet: 'mrt-lbb-bhi', logo: 0, jpm: 0 },
    // Skipped without the stations. Mobile uses `jpm`, desktop `jpm-sud` and `jpm-dka`; liveBeats()
    // skips hidden ones.
    ...(jpmPose
      ? [{
          id: 'jpm' as const,
          selector: '[data-beat=\'jpm\']',
          pose: jpmPose,
          highlight: 1,
          highlightSet: 'jpm-transfer' as const,
          logo: 0,
          jpm: 1
        }]
      : []),
    ...(jpmSudPose
      ? [{
          id: 'jpm-sud' as const,
          selector: '[data-beat=\'jpm-sud\']',
          pose: jpmSudPose,
          highlight: 1,
          highlightSet: 'jpm-transfer' as const,
          logo: 0,
          jpm: 1
        }]
      : []),
    ...(jpmDkaPose
      ? [{
          id: 'jpm-dka' as const,
          selector: '[data-beat=\'jpm-dka\']',
          pose: jpmDkaPose,
          highlight: 1,
          highlightSet: 'jpm-transfer' as const,
          logo: 0,
          jpm: 1
        }]
      : []),
    { id: 'stasiun', selector: '[data-beat=\'stasiun\']', pose: stasiun, highlight: 1, highlightSet: 'rasuna', logo: 0, jpm: 0 },
    { id: 'rute', selector: '[data-beat=\'rute\']', pose: rute, highlight: 1, highlightSet: 'rute', logo: 0, jpm: 0 },
    {
      id: 'cakupan',
      selector: '[data-beat=\'cakupan\']',
      pose: cakupan,
      highlight: 1,
      highlightSet: 'rail-kci',
      // One operator at a time. Keep in step with overlay/coverage-panel.ts.
      highlightCycle: ['rail-kci', 'rail-mrtj', 'rail-lrtj', 'rail-lrtjbdb'],
      logo: 0,
      jpm: 0
    },
    { id: 'api', selector: '[data-beat=\'api\']', pose: api, highlight: 0.45, highlightSet: 'rasuna', logo: 0, jpm: 0 },
    { id: 'footer', selector: '[data-beat=\'footer\']', pose: footer, highlight: 0, highlightSet: 'none', logo: 1, jpm: 0 }
  ]
}
