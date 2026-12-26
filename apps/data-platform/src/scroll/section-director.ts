/**
 * Turn scroll position into a camera pose and highlight, blended between the two nearest beats.
 * Reduced motion snaps instead.
 */
import { lerpAngle, orbit, type Camera, type Pose, type Vec3Tuple } from '../gl/camera'
import type { Renderer } from '../gl/renderer'
import type { HighlightId } from '../scene/network-scene'
import type { Beat, BeatId } from './beats'

interface AnchoredBeat extends Beat {
  el: HTMLElement
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function lerpVec(a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

/** Interpolate by orbit, or the camera dives through the map. */
function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const target = lerpVec(a.target, b.target, t)
  const fovY = lerp(a.fovY, b.fovY, t)
  if (a.orbit && b.orbit) {
    return orbit(
      target,
      {
        yaw: lerpAngle(a.orbit.yaw, b.orbit.yaw, t),
        pitch: lerp(a.orbit.pitch, b.orbit.pitch, t),
        dist: lerp(a.orbit.dist, b.orbit.dist, t)
      },
      fovY
    )
  }
  return {
    eye: lerpVec(a.eye, b.eye, t),
    target,
    up: lerpVec(a.up, b.up, t),
    fovY
  }
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

export interface SectionDirector {
  start(): void
  stop(): void
  /** Measure the anchors again. */
  refresh(): void
  /** Refit the poses to a new canvas shape. Safe inside evaluate(). */
  reframe(): void
}

export function createSectionDirector(opts: {
  camera: Camera
  renderer: Renderer
  /** Poses for the current viewport. */
  buildBeats: () => Beat[]
  reduceMotion: boolean
  /** The nearest beat changed. */
  onActiveBeat?: (id: BeatId) => void
  /** A cycling beat moved to its next subject. */
  onHighlightSet?: (id: HighlightId) => void
}): SectionDirector {
  const { camera, renderer, buildBeats, reduceMotion, onActiveBeat, onHighlightSet } = opts

  let anchored: AnchoredBeat[] = []
  let activeBeat: BeatId | null = null

  function setActive(id: BeatId): void {
    if (id === activeBeat) return
    activeBeat = id
    onActiveBeat?.(id)
  }

  // Start cycling late, once the camera has left the previous beat's tilt.
  const CYCLE_LEAD_IN = 0.34
  const CYCLE_TAIL = 0.08

  function cycledSet(beat: AnchoredBeat, t: number): HighlightId {
    const cycle = beat.highlightCycle
    if (!cycle || cycle.length === 0) return beat.highlightSet
    const span = 1 - CYCLE_LEAD_IN - CYCLE_TAIL
    const eased = Math.min(1, Math.max(0, (t - CYCLE_LEAD_IN) / span))
    const i = Math.min(cycle.length - 1, Math.floor(eased * cycle.length))
    return cycle[i]!
  }

  function onCycleStep(id: HighlightId): void {
    if (id === lastCycleStep) return
    lastCycleStep = id
    onHighlightSet?.(id)
  }

  let lastCycleStep: HighlightId | null = null

  function rebuild(): void {
    anchored = buildBeats()
      .map((b) => {
        const el = document.querySelector<HTMLElement>(b.selector)
        return el ? { ...b, el } : null
      })
      .filter((b): b is AnchoredBeat => b !== null)
  }

  let running = false
  let ticking = false

  /**
   * Beats on the page now, in ascending order. Skip `display:none` ones: their anchor is negative
   * and breaks the scan. Check here, since the band changes layout without a resize.
   */
  function liveBeats(): { beat: AnchoredBeat, anchor: number }[] {
    const out: { beat: AnchoredBeat, anchor: number }[] = []
    for (const beat of anchored) {
      const rect = beat.el.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) continue
      const anchor = rect.top + window.scrollY + rect.height / 2 - window.innerHeight / 2
      const prev = out[out.length - 1]
      if (prev && anchor <= prev.anchor) continue
      out.push({ beat, anchor })
    }

    // Pull the last anchors back into reach, or the footer's reveal never finishes.
    const maxScroll = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight
    )
    // Dead scroll after the reveal, so keep it small.
    const TAIL_INSET = 32
    for (let i = out.length - 1; i >= 0; i--) {
      const seat = maxScroll - TAIL_INSET - (out.length - 1 - i)
      if (out[i]!.anchor <= seat) break
      const floor = i > 0 ? out[i - 1]!.anchor + 1 : 0
      out[i]!.anchor = Math.max(floor, seat)
    }
    return out
  }

  function evaluate(): void {
    if (anchored.length === 0) return
    const y = window.scrollY

    // See liveBeats().
    const live = liveBeats()
    if (live.length === 0) return
    const anchors = live.map(e => e.anchor)
    const beats = live.map(e => e.beat)

    // Clamp at both ends.
    if (y <= anchors[0]!) {
      setActive(beats[0]!.id)
      apply(beats[0]!.pose, beats[0]!.highlight, beats[0]!.highlightSet, beats[0]!.logo, beats[0]!.jpm)
      return
    }
    const last = beats.length - 1
    if (y >= anchors[last]!) {
      setActive(beats[last]!.id)
      apply(beats[last]!.pose, beats[last]!.highlight, beats[last]!.highlightSet, beats[last]!.logo, beats[last]!.jpm)
      return
    }

    // The two beats around y, and how far between.
    for (let i = 0; i < last; i++) {
      const a0 = anchors[i]!
      const a1 = anchors[i + 1]!
      if (y >= a0 && y <= a1) {
        const raw = (y - a0) / Math.max(a1 - a0, 1)
        const t = smoothstep(raw)
        const from = beats[i]!
        const to = beats[i + 1]!
        const near = t < 0.5 ? from : to
        setActive(near.id)
        if (reduceMotion) {
          // Snap to the closer beat, morph included.
          apply(near.pose, near.highlight, near.highlightSet, near.logo, near.jpm)
        } else {
          const pose = lerpPose(from.pose, to.pose, t)
          // Dip to zero before swapping subjects, or the highlight jumps. A cycling beat spans two
          // halves; map them to one 0..1 pass.
          const nearSet = near.highlightCycle
            ? cycledSet(near, near === to ? (t - 0.5) : (t + 0.5))
            : near.highlightSet
          if (near.highlightCycle) onCycleStep(nearSet)

          const swapping = from.highlightSet !== to.highlightSet
          const hl = swapping
            ? lerp(from.highlight, to.highlight, t) * Math.abs(t - 0.5) * 2
            : lerp(from.highlight, to.highlight, t)
          // Keep the wordmark dark for the first 60%, so it belongs to the footer.
          const logoT = from.logo === to.logo
            ? t
            : Math.max(0, (t - 0.6) / 0.4)
          // Unfold over the last 40% on the way in, fold over the first 40% on the way out.
          const jpmT = from.jpm === to.jpm
            ? from.jpm
            : to.jpm > from.jpm
              ? Math.max(0, (t - 0.6) / 0.4)
              : Math.max(0, 1 - t / 0.4)
          apply(pose, hl, nearSet, lerp(from.logo, to.logo, logoT), jpmT)
        }
        return
      }
    }
  }

  function apply(
    pose: Pose,
    highlight: number,
    highlightSet: HighlightId,
    logo: number,
    jpm: number
  ): void {
    if (reduceMotion) camera.snap(pose)
    else camera.setTarget(pose)
    // Uploads only when it changes.
    renderer.setHighlightSet(highlightSet)
    renderer.setHighlightMix(highlight)
    renderer.setLogoMix(logo)
    renderer.setJpmMorph(jpm)
    document.documentElement.setAttribute('data-active-beat-hl', highlight > 0.5 ? '1' : '0')
  }

  function onScroll(): void {
    if (ticking) return
    ticking = true
    requestAnimationFrame(() => {
      ticking = false
      evaluate()
    })
  }

  function start(): void {
    if (running) return
    running = true
    rebuild()
    window.addEventListener('scroll', onScroll, { passive: true })
    evaluate()
  }

  function stop(): void {
    running = false
    window.removeEventListener('scroll', onScroll)
  }

  function refresh(): void {
    rebuild()
    evaluate()
  }

  /** Rebuild poses without evaluating. refresh() here would loop. */
  function reframe(): void {
    rebuild()
  }

  return { start, stop, refresh, reframe }
}
