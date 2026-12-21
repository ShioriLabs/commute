// Declarative per-beat configuration for the scroll director. Each beat maps a
// page section to a camera pose (how the persistent map frames itself there) and
// a highlight target (topology emphasis). Poses are built from the live scene so
// they track the real network geometry.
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
  /** Element the beat is anchored to (drives IntersectionObserver + progress). */
  selector: string
  pose: Pose
  /** Emphasis strength at this beat (0 = none, 1 = full). */
  highlight: number
  /** WHICH subject the emphasis applies to. */
  highlightSet: HighlightId
  /**
   * Subjects to step through WITHIN this beat, in order, as the reader scrolls
   * across it. When set, it supersedes `highlightSet` while the beat is being
   * traversed. Every other beat spotlights one fixed subject, so this stays
   * undefined for them and the single-set path is unchanged.
   */
  highlightCycle?: readonly HighlightId[]
  /** Wordmark reveal in the dot field (0 = dark, 1 = lit). */
  logo: number
  /**
   * JPM unfold at this beat (0 = flat on the lattice, 1 = full structure).
   * Ramped in its own phase in evaluate() instead of lerping across the whole
   * approach.
   */
  jpm: number
}

const DEG = Math.PI / 180

/** The IMAX-ish band the map is rendered into on mobile. See MapLayout. */
export const BAND_ASPECT = 1.43

/**
 * Map framing for a beat.
 *
 * `aspect` and `frameH` describe the canvas; `copyBeside` describes whether the
 * page places copy in a side column. On mobile the band canvas is landscape
 * while copy sits below it, so deriving layout from aspect shifts beats off the
 * wrong edge.
 */
export interface MapLayout {
  /** Canvas width / height. */
  aspect: number
  /** Canvas width in CSS px (available room for horizontal plate offsets). */
  frameW: number
  /** Canvas height in CSS px (constrains short mobile bands). */
  frameH: number
  /** True when the copy sits in a column beside the map (the md: two-column grid). */
  copyBeside: boolean
}

/** Full-viewport framing: the desktop background, and mobile's hero + footer. */
export function viewportLayout(w: number, h: number): MapLayout {
  return {
    aspect: w / Math.max(h, 1),
    frameW: w,
    frameH: h,
    // The beats' two-column grid is the md: breakpoint (768px), and the poses'
    // shifts exist to dodge that second column.
    copyBeside: w >= 768
  }
}

/** The mobile band: landscape canvas, copy stacked underneath it. */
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

/**
 * @param full  Framing for the beats that own the whole viewport (hero, footer).
 * @param band  Framing for the content beats. On mobile this is the IMAX band;
 *              on desktop callers pass `full` again and nothing changes.
 */
export function buildBeats(
  scene: NetworkScene,
  full: MapLayout,
  band: MapLayout = full,
  jpm?: JpmScene | null
): Beat[] {
  const hx = (scene.bounds.max.x - scene.bounds.min.x) / 2
  const hz = (scene.bounds.max.z - scene.bounds.min.z) / 2

  // framingPose fits max(hz, hx/aspect), so `fit` scales camera distance
  // linearly. Two conditions tighten the frame:
  //  - narrow frames (hx/aspect dominates, e.g. portrait viewports)
  //  - short frames (the 273px mobile band has aspect 1.43 but limited height)
  //
  // The height floor is 0.62 (not the aspect term's 0.36): `fit` multiplies a
  // pad that is already tight, so 0.34 cropped topologi down to two stations;
  // 0.62 keeps band close-ups around ~0.84. Desktop stays at 1.00 on both terms.
  //
  // The aspect floor scales from 0.36 (390px phone) to 0.75 (1024px) so wide
  // portrait tablets (e.g. 834x1112) do not crop topologi's chain.
  const aspectFloor = (w: number): number =>
    Math.min(0.75, Math.max(0.36, 0.36 + ((w - 390) / 634) * 0.39))
  const narrowFor = (l: MapLayout): number => Math.min(
    // 1 at >=16:10; floor is width-dependent (see above).
    Math.min(1, Math.max(aspectFloor(l.frameW), (l.aspect - 0.45) / 1.15)),
    // 1 at >=760px tall, 0.62 at the 273px band.
    Math.min(1, Math.max(0.62, (l.frameH - 140) / 620))
  )
  const narrow = narrowFor(band)
  const narrowFull = narrowFor(full)

  // Whether a plate sits BESIDE the map, which is the only reason any pose is
  // shifted off-centre. Not derived from aspect: see MapLayout.
  const twoColumn = band.copyBeside
  const twoColumnFull = full.copyBeside

  // Scale plate-dodging shifts across 768..1200px so narrow two-column layouts
  // do not overshoot subjects off the opposite edge (e.g. at 834px an unscaled
  // shift pushed Cikoko to x=916, 82px past the frame, and hid two topologi
  // labels at negative x). The 0.25 floor fits the tightest case (rute at 768).
  const shiftScale = Math.min(1, Math.max(0.25, (band.frameW - 768) / 432))

  // Hero: whole network, top-down flat schematic. Copy sits left on desktop, so
  // shift target -X to move the network +X. Uses the full viewport on all
  // devices (no overlay to bound).
  const heroShift = twoColumnFull ? hx * 0.34 : 0
  const hero = framingPose(
    [scene.bounds.center.x - heroShift, 0, scene.bounds.center.z],
    hx,
    hz,
    90, // top-down
    38 * DEG,
    full.aspect,
    1.35 * narrowFull
  )

  // Topology: ~45 deg bird's-eye tilt and 45 deg yaw so the octilinear grid
  // runs diagonally. Tighter fit so the Cikarang chain fills the frame.
  const chainCenter = centroid(scene, HIGHLIGHT_CHAIN)
  const mrt = scene.stationWorld.get('KCI-MTR')!
  const sudb = scene.stationWorld.get('KCI-SUDB')!
  const chainSpan = Math.hypot(mrt.x - sudb.x, mrt.z - sudb.z)
  // Copy sits in the right column on desktop, so push the subject left along
  // the camera's right vector ([cos(yaw), 0, -sin(yaw)]).
  const TOPO_YAW = 45
  const yawRad = TOPO_YAW * DEG
  // Scaled by shiftScale; unscaled pushed Sudirman Baru and Sudirman off-screen
  // on tablets.
  const topoShift = twoColumn ? chainSpan * 0.3 * shiftScale : 0
  const topologi = framingPose(
    [
      chainCenter.x + Math.cos(yawRad) * topoShift,
      0,
      chainCenter.z - Math.sin(yawRad) * topoShift
    ],
    chainSpan / 2,
    chainSpan / 2,
    46, // ~45° bird's-eye tilt
    40 * DEG,
    band.aspect,
    1.35 * narrow, // tighter crop than the 1.9 establishing framing
    TOPO_YAW // grid on the diagonal
  )

  // Schedule: Manggarai close-up, still top-down (Phase 3 adds the departures
  // flyout here).
  // Copy sits left, so shift Manggarai right (+X). Mobile stacks copy full width.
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

  // Tarif: Blok M -> Dukuh Atas (SW->NE). Yaw aligns the diagonal with the
  // frame; pitch stays at 72, below the 78-89 up-vector blend band in orbit()
  // (gl/camera.ts), which rolls the horizon on entry for yawed poses.
  const fareFrom = scene.stationWorld.get(MRT_FARE_FROM)!
  const fareTo = scene.stationWorld.get(MRT_FARE_TO)!
  const TARIF_YAW = 20
  const tarifYawRad = TARIF_YAW * DEG
  // Measure the corridor in the CAMERA's frame, not world XZ: yawed, its screen
  // width and height are the projections of the endpoint delta onto the camera's
  // right and forward axes. Feeding the raw span as both half-extents would
  // over-frame the short axis and crop the long one.
  const dx = fareTo.x - fareFrom.x
  const dz = fareTo.z - fareFrom.z
  const tarifHx = Math.abs(dx * Math.cos(tarifYawRad) - dz * Math.sin(tarifYawRad)) / 2
  const tarifHz = Math.abs(dx * Math.sin(tarifYawRad) + dz * Math.cos(tarifYawRad)) / 2
  // Desktop: shift corridor right along the camera's right vector. At 0.22 the
  // lower half of the diagonal still crossed under the left copy plate.
  const tarifShift = twoColumn ? Math.hypot(dx, dz) * 0.34 : 0
  // Mobile: the copy stacks full-width, so there is no open half to move into.
  // Push the subject DOWN-screen instead, out from under the plate. At pitch 72
  // screen-down is roughly the camera's forward axis on the ground plane.
  const tarifDrop = twoColumn ? 0 : Math.hypot(dx, dz) * 0.18
  // NOT scaled by `narrow`. That factor tightens beats whose subject is small
  // relative to the viewport; this subject is a long diagonal that needs the full
  // frame, and shrinking it on portrait pushed both endpoints off-screen.
  const tarif = framingPose(
    [
      (fareFrom.x + fareTo.x) / 2 - Math.cos(tarifYawRad) * tarifShift - Math.sin(tarifYawRad) * tarifDrop,
      0,
      (fareFrom.z + fareTo.z) / 2 + Math.sin(tarifYawRad) * tarifShift - Math.cos(tarifYawRad) * tarifDrop
    ],
    // Pad the framed box so the corridor's ends don't sit flush against the
    // frame edge: it ran off the bottom of the viewport past Blok M at a tight
    // fit, because a yawed diagonal uses more screen height than its hz suggests.
    tarifHx * 1.15,
    tarifHz * 1.15,
    72,
    40 * DEG,
    band.aspect,
    twoColumn ? 1.25 : 1.15,
    TARIF_YAW
  )

  // Info stasiun: Rasuna Said close-up, same top-down register as jadwal. Copy
  // sits right, so shift the station left.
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

  // Rute: Pancoran -> Pasar Minggu. The L-shaped route (LRT east, KRL south)
  // is yawed +45 so both legs become diagonals and the KRL leg ends at screen
  // -1.8 in the open half (-45 had better bbox ratio 13.4x8.5 but sent the leg
  // to screen +6.7 under the copy plate).
  //
  // Pitch 58 sits below the 78-89 up-vector roll band in orbit() and between
  // tarif (72) and topologi (46) so each tilted beat stays distinct.
  const RUTE_PITCH = 58
  const RUTE_YAW = 45
  const ruteYawRad = RUTE_YAW * DEG
  const ruteIds = ['LRTJBDB-PAN', 'LRTJBDB-CKK', 'KCI-CW', 'KCI-DRN', 'KCI-PSMB', 'KCI-PSM']
  const rutePts = ruteIds.map(id => scene.stationWorld.get(id)!).filter(Boolean)
  const ruteCx = (Math.min(...rutePts.map(p => p.x)) + Math.max(...rutePts.map(p => p.x))) / 2
  const ruteCz = (Math.min(...rutePts.map(p => p.z)) + Math.max(...rutePts.map(p => p.z))) / 2
  // Measure in the CAMERA's frame, not world XZ: yawed, the subject's screen
  // width and height are its extent projected onto the camera's right and
  // forward axes. Feeding raw world extents would frame a box the shape of the
  // unrotated L and crop the rotated one (same reasoning as tarif above).
  const ruteScreen = rutePts.map(p => ({
    sx: (p.x - ruteCx) * Math.cos(ruteYawRad) - (p.z - ruteCz) * Math.sin(ruteYawRad),
    sy: (p.x - ruteCx) * Math.sin(ruteYawRad) + (p.z - ruteCz) * Math.cos(ruteYawRad)
  }))
  const ruteHx = (Math.max(...ruteScreen.map(p => p.sx)) - Math.min(...ruteScreen.map(p => p.sx))) / 2
  // Tilting foreshortens the camera's forward axis: at pitch P the ground-plane
  // depth a subject occupies on screen is its true depth * sin(P). Framing the
  // untouched depth would reserve room the tilted view no longer needs and push
  // the camera back, shrinking the whole route. (Top-down beats skip this because
  // sin(90) = 1.)
  const ruteDepth = (Math.max(...ruteScreen.map(p => p.sy)) - Math.min(...ruteScreen.map(p => p.sy))) / 2
  const ruteHz = ruteDepth * Math.sin(RUTE_PITCH * DEG)
  // Copy sits left, so shift target negatively along the camera's right vector
  // [cos(yaw), 0, -sin(yaw)]. This only clears the left plate; the journey
  // strip repositions itself (see route-strip.ts). Scaled by shiftScale because
  // an unscaled 0.62 pushed Cikoko past the right edge on tablets.
  const ruteShift = twoColumn ? ruteHx * 0.62 * shiftScale : 0
  const rute = framingPose(
    [
      ruteCx - Math.cos(ruteYawRad) * ruteShift,
      0,
      ruteCz + Math.sin(ruteYawRad) * ruteShift
    ],
    ruteHx,
    ruteHz,
    RUTE_PITCH, // bird's-eye, yawed (see note above)
    42 * DEG,
    band.aspect,
    twoColumn ? 1.85 : 1.45,
    RUTE_YAW
  )

  // API: pulled back on Rasuna Said so the anchor remains visible for the
  // response panel. Copy sits left, so shift target left slightly; smaller
  // shift leaves room for the panel opening right of the roundel. Below md: the
  // panel docks into the page instead of anchoring to the roundel.
  const apiShift = twoColumn ? 3 : 0
  const api = framingPose(
    [ras.x - apiShift, 0, ras.z],
    24,
    24,
    90, // top-down
    40 * DEG,
    band.aspect,
    1.5 * narrow
  )

  // Cakupan: whole network, lighting one operator at a time. Shifted right like
  // hero (copy stays left, see index.html) because MRT Jakarta runs along world
  // x -25..-9, west of centre (-0.5), so pushing left put it under the plate.
  // Tighter pad than hero (1.22 vs 1.35) to distinguish the two beats.
  const cakupanShift = twoColumn ? hx * 0.34 : 0
  const cakupan = framingPose(
    [scene.bounds.center.x - cakupanShift, 0, scene.bounds.center.z],
    hx,
    hz,
    90, // top-down, same register as the hero
    38 * DEG,
    band.aspect,
    1.22 * narrow // tighter than the hero's 1.35
  )

  // Footer: framed on the wordmark below the network so letters fill the width
  // at any aspect. Not scaled by `narrow` (wide subject); portrait uses a
  // tighter pad (1.12 vs 1.25). Uses the full viewport so the wordmark remains
  // legible.
  const wm = scene.wordmark
  const footer = framingPose(
    [wm.center.x, 0, wm.center.z],
    wm.halfX,
    wm.halfZ,
    90, // top-down
    38 * DEG,
    full.aspect,
    twoColumnFull ? 1.25 : 1.12
  )

  // Jpm: KCI-SUD <-> LRTJBDB-DKA gated transfer. Framed from the solid point
  // cloud (not the flat network AABB, which discards Y). Ground forward depth
  // foreshortens by sin(pitch); vertical height contributes cos(pitch).
  //
  // Pitch 28 continues the tilt ladder (tarif 72 -> rute 58 -> topologi 46 ->
  // jpm 28) and stays below the 78-89 up-vector blend band. JPM_YAW sits oblique
  // to both perpendicular axes (building along canal, LRT along corridor) so
  // neither collapses edge-on. Framed on the solid state so the unfolding
  // structure stays inside the viewport.
  let jpmPose: Pose | null = null
  // The two ends of the travelling shot; see the derivation below.
  let jpmSudPose: Pose | null = null
  let jpmDkaPose: Pose | null = null
  if (jpm) {
    // Billboards blow up into streaks when a shallow pitch brings the near edge
    // of the structure close to the eye (dot radius is divided by clip w). The
    // mobile band's narrow=0.62 would otherwise pull dist under this.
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
    // Copy sits left, so shift the structure right (negated along the camera's
    // right vector, same as rute). 0.4 accommodates the wider v12 solid.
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

    // Travelling pair: same yaw, pitch, and distance across the beat, sliding
    // only .target from Sudirman to the LRT end. Reusing `framed`'s orbit keeps
    // JPM_MIN_DIST and narrow-band scaling intact and makes lerpPose a straight
    // line between targets.
    if (jpmPose.orbit) {
      const o = jpmPose.orbit
      // Pull framing inward from the extreme tips to avoid empty air. Biases
      // are asymmetric because the copy plate occupies the left column and the
      // leg panel sits upper-right; pushing DKA_BIAS further (0.92 vs 0.62)
      // clears both. (0.34 ended the sweep near mid-span.)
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

  // Ordered as a geographic sweep: Manggarai -> Cikarang chain -> MRT corridor
  // -> Dukuh Atas gate (counter-example to tarif pricing) -> Rasuna Said ->
  // Pancoran..Pasar Minggu -> whole network -> Rasuna Said JSON -> wordmark.
  //
  // cakupan sits before api to end on the CTA beat and keep the stasiun/api
  // Rasuna Said pair adjacent in narrative order. Emphasis dips to 0 at each
  // midpoint when highlightSet changes.
  return [
    { id: 'hero', selector: '[data-beat=\'hero\']', pose: hero, highlight: 0, highlightSet: 'none', logo: 0, jpm: 0 },
    { id: 'jadwal', selector: '[data-beat=\'jadwal\']', pose: jadwal, highlight: 0, highlightSet: 'none', logo: 0, jpm: 0 },
    { id: 'topologi', selector: '[data-beat=\'topologi\']', pose: topologi, highlight: 1, highlightSet: 'cikarang', logo: 0, jpm: 0 },
    { id: 'tarif', selector: '[data-beat=\'tarif\']', pose: tarif, highlight: 1, highlightSet: 'mrt-lbb-bhi', logo: 0, jpm: 0 },
    // Skipped entirely if the corridor's stations are missing from the baked
    // network: the section still scrolls past, and the director simply
    // interpolates tarif -> stasiun across it.
    // Three anchors declared; mobile renders `jpm` (inside the copy plate),
    // desktop renders `jpm-sud` and `jpm-dka` (`jpm` is md:hidden because the
    // sticky plate rect would be meaningless). liveBeats() skips display:none
    // anchors. All carry jpm: 1 so the structure stays unfolded through the
    // beat.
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
      // The one beat whose subject changes as you scroll THROUGH it: each rail
      // operator lights in turn, largest network first. Order matches the roster
      // in overlay/coverage-panel.ts, so the lit lines and the marked row agree.
      highlightCycle: ['rail-kci', 'rail-mrtj', 'rail-lrtj', 'rail-lrtjbdb'],
      logo: 0,
      jpm: 0
    },
    { id: 'api', selector: '[data-beat=\'api\']', pose: api, highlight: 0.45, highlightSet: 'rasuna', logo: 0, jpm: 0 },
    { id: 'footer', selector: '[data-beat=\'footer\']', pose: footer, highlight: 0, highlightSet: 'none', logo: 1, jpm: 0 }
  ]
}
