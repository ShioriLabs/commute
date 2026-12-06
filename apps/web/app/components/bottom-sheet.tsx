import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import clsx from 'clsx'
import { haptic } from 'utils/haptics'
import { lineInk, lineScrim } from 'utils/oklch'
import { sheetBackground } from 'utils/sheet-tint'

// Sheet height as a fraction of viewport height. Peek is tall enough that
// the content head + a few rows are visible without dragging. Exported so the
// map's fly-to can center a selection in the area left visible above the sheet.
export const PEEK_FRACTION = 0.3
const FULL_FRACTION = 0.9
// The longest an opening sheet waits at the bottom for its body before sliding
// anyway, with the skeleton (see contentReady). Long enough for a cached
// station to render on a phone, short enough that a tap still answers at once.
const OPEN_HOLD_MS = 200
// Below this fraction at gesture-end, dismiss.
const DISMISS_FRACTION = 0.18
// Pointer-velocity (CSS px/ms) threshold for snap-on-flick.
const FLICK_THRESHOLD = 0.5
/*
 * Below a flick, where a release lands is decided by intent rather than by
 * position alone. Snapping on the midpoint between peek and full meant any
 * short swipe moved the sheet and then pulled it back, which felt like jitter.
 * - PROJECTION_MS: how far the release speed would have carried it, in ms of
 *   travel at that speed, as iOS projects a decelerating gesture
 * - COMMIT_PX: a deliberate drag this far toward the other snap takes it there
 *   even when slow (between peek and full only; dismissing still needs a real
 *   pull down or a flick, so the sheet is never thrown away by accident)
 */
const PROJECTION_MS = 200
const COMMIT_PX = 40
// A tap, for the dropped-click stand-in (tapRef): released within this far and
// this soon of where and when it was pressed. How long to wait for the
// browser's own click before standing in for it.
const TAP_SLOP_PX = 10
const TAP_MAX_MS = 500
const TAP_CLICK_GRACE_MS = 80
// How long a wheel-triggered snap swallows further wheel input: about the
// sheet's own ease, so a notched burst lands as one move.
const WHEEL_SNAP_LOCK_MS = 350
// Body-scroll fling: native momentum is unavailable here (we drive scrollTop
// manually under touch-action:none), so we replay the release velocity with
// exponential decay. TAU = glide length (ms); MIN = velocity floor (px/ms).
const SCROLL_MOMENTUM_TAU = 325
const SCROLL_MIN_VELOCITY = 0.02

type SnapState = 'closed' | 'peek' | 'full'

/*
 * The sheet's snap, for content that changes LAYOUT with it: the station page's
 * action row opens when a docked sheet settles at full (StationContent). Snap
 * changes once per gesture, so this re-renders consumers once, never per
 * frame; anything that follows the finger reads --sheet-progress instead.
 * Null outside a sheet.
 */
const SheetSnapContext = createContext<SnapState | null>(null)
export function useSheetSnap(): SnapState | null {
  return useContext(SheetSnapContext)
}

// Exported because SidePane implements the same contract and DetailSurface
// picks between the two by viewport width.
export interface BottomSheetProps {
  // Parent-controlled open state. The sheet opens to peek when this flips true
  // and animates closed (then calls onClose) when it flips false or the user
  // dismisses it.
  open: boolean
  onClose: () => void
  // Fires the moment a close *begins* (dismiss flick, close button, backdrop
  // tap, or parent flipping `open` off) — before the close animation runs.
  // Use for effects that should exit alongside the sheet rather than after it
  // settles (onClose). May fire without a subsequent user action reversing it;
  // it is never followed by a re-open without `open` cycling.
  onDismissStart?: () => void
  ariaLabel: string
  // Snap the sheet lands on when `open` flips true. Defaults to 'peek', which
  // is what every caller wanted until the map's fare sheet: a cold open with
  // empty fields has nothing to peek at. Read on the open transition only —
  // changing it while open does not re-snap, and a drag always wins after.
  // SidePane accepts and ignores it; it has no snap states.
  initialSnap?: 'peek' | 'full'
  // Drag handle / header. Rendered inside the grabbable handle region. Receives
  // a `close` callback to animate the sheet shut (e.g. a header close button).
  // Interactive controls (here and in the body) stay tappable because pointer
  // capture is deferred until a drag commits — a plain tap never captures, so
  // its click lands on the control as usual.
  header: (close: () => void) => ReactNode
  // Body content, mounted only once the open animation lands (`ready`) so the
  // first render of heavy subtrees doesn't drop frames during the slide.
  children: (ready: boolean) => ReactNode
  /*
   * Phone map only: render `header` floating over the top of the screen,
   * Transit style, instead of inside the sheet, over a scrim washed in the
   * colours of what it shows (a station's lines; empty = neutral). The
   * sheet keeps just its grab bar and opens straight onto its content.
   *
   * SidePane ignores it; the desktop pane has room for its own header.
   */
  floatingHeader?: { tints: readonly string[] }
  /*
   * The hairline under the header. On by default; a sheet whose first content
   * is a box (Cek Tarif's Dari/Ke card) turns it off, since the box already
   * edges the header and a rule above it reads as a double border.
   */
  headerDivider?: boolean
  // The floating header's measured height, so the map can keep the selected
  // station out from under it.
  onFloatingHeaderHeight?: (px: number) => void
  /*
   * Phone map: actions riding just above the sheet's top edge (a station's OTW
   * and pin), moving with it as it peeks and expands, the way Apple Maps docks
   * buttons to its sheet. The full snap leaves room for them under the
   * floating header. SidePane ignores it; the desktop pane keeps them inline.
   */
  dock?: ReactNode
  /*
   * Called on every frame the sheet moves (drag, lerp, wheel) with its visible
   * height, its peek-to-full progress and, when it has one, the dock's
   * measured vertical centre on screen; imperatively, no React render. For
   * something outside the sheet that has to travel with it frame for frame,
   * like the map's route pill riding up to become the station's OTW: it lines
   * itself up with the MEASURED dock rather than recomputing where the dock
   * should be, so no size assumption can put the two out of step.
   */
  onFrame?: (heightPx: number, progress: number, dockCentreY: number | null) => void
}

// How far the scrim runs past the header before it has faded out.
const SCRIM_FADE_PX = 48
// The sheet's handle strip under a floating header: no grab bar, just room to
// drag, transparent at the top of the colour's feather.
const SHEET_FADE_PX = 32
/*
 * How the sheet's colour feathers in from the map (floating header only). It
 * starts FEATHER_LIFT_PX above the sheet's top edge, behind the docked
 * buttons, and reaches full strength FEATHER_PX below that, so the fade
 * straddles the edge instead of all landing inside it.
 *
 * Eased, not linear: a straight ramp has a visible start and end, which read
 * as an edge at 32px. These are the classic "easing gradient" stops, an
 * ease-in-out alpha curve, so there is no point where the fade begins.
 */
const FEATHER_PX = 96
const FEATHER_LIFT_PX = 48
// Where the docked pills' centre sits, below the sheet's top edge (floating
// header only). Tuned by eye on a phone: centring on the feather's very start
// (48px above the edge) floated them too high. Keep map.tsx's
// DOCK_RESERVE_PX in step.
const DOCK_CENTRE_PX = 16
const EASED_ALPHA: [number, number][] = [
  [0, 0], [0.081, 0.013], [0.155, 0.049], [0.225, 0.104], [0.29, 0.175],
  [0.352, 0.259], [0.412, 0.352], [0.471, 0.45], [0.529, 0.55], [0.588, 0.648],
  [0.648, 0.741], [0.71, 0.825], [0.775, 0.896], [0.845, 0.951], [0.919, 0.987], [1, 1]
]
/*
 * Where the feathered colour layers sit. At peek the feather straddles the
 * sheet's edge, so the edge itself is only about half opaque, which is what
 * lets the map run into the sheet. As the sheet rises they slide up by the
 * lift, so at full the feather lies entirely above the edge, under the
 * header (which sits above the sheet), and the sheet is solid from its edge:
 * no see-through strip, and no separate hard-edged layer to fade in. They
 * reach the same distance below the sheet's foot so the slide never uncovers
 * its bottom. A translate, so nothing reflows.
 */
const FEATHER_LAYER = {
  top: -FEATHER_LIFT_PX,
  bottom: -FEATHER_LIFT_PX,
  translate: `0 calc(var(--sheet-progress, 0) * -${FEATHER_LIFT_PX}px)`
}
const FEATHER_MASK = `linear-gradient(to bottom, ${EASED_ALPHA
  .map(([at, alpha]) => `rgb(0 0 0 / ${alpha}) ${Math.round(at * FEATHER_PX)}px`)
  .join(', ')})`

export default function BottomSheet({ open, onClose, onDismissStart, ariaLabel, initialSnap, header, children, floatingHeader, onFloatingHeaderHeight, dock, onFrame, headerDivider = true }: BottomSheetProps) {
  // Snap state controlled by parent open/close; persists open height across renders.
  const [snap, setSnap] = useState<SnapState>('closed')
  const [viewportH, setViewportH] = useState(0)
  /*
   * Whether the heavy body is mounted, and how the open waits for it.
   *
   * History, because each simpler version failed one way:
   * - Rendering it synchronously in the commit that opens the sheet dropped
   *   frames off the 0→peek slide.
   * - Waiting for the landing to start rendering it held a skeleton for the
   *   whole slide on every open, even a re-open with its data cached.
   * - Rendering it in the background and committing whenever done landed a
   *   heavier frame mid-slide, while the sheet moved several px a frame: a hitch.
   * - Pre-rendering it hidden and revealing near landing kept the skeleton for
   *   most of the slide again.
   *
   * So the open prepares, then animates, as native sheets do: the body renders
   * as a transition straight away, and the slide HOLDS at the bottom until it
   * commits (`holding`), for at most OPEN_HOLD_MS. With cached data that is a
   * ~0.1–0.2s wait, after which the sheet rises with its content already in
   * it: no skeleton, nothing inserted mid-flight. Past the cap (a slow device,
   * a heavy body) the slide goes anyway with the skeleton, so a tap never
   * waits longer than that to answer.
   */
  const [contentReady, setContentReady] = useState(false)
  const [holdExpired, setHoldExpired] = useState(false)
  const [, startContentTransition] = useTransition()
  const sheetRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const dragStartRef = useRef<{
    y: number
    sheetTopAtStart: number
    time: number
  } | null>(null)
  // Velocity samples (clientY, timestamp) over the last ~100ms for flick detection.
  const velocityRef = useRef<Array<{ t: number, y: number }>>([])
  // Current sheet height in CSS px. The ref is the *only* source of truth —
  // drag handlers and the rAF lerp write it imperatively without going
  // through React state. There deliberately is no state mirror: every prior
  // attempt to keep a state copy in sync produced a stale-value flash on
  // release (the parent map route re-renders constantly, and any render
  // mid-drag would paint with the state value while the ref had moved on).
  const heightRef = useRef(0)

  // Ref-mirrored so the open effect below can keep `[open]` as its sole
  // dependency. With initialSnap in the deps directly, a parent re-render that
  // changed it would yank a sheet the user had already dragged somewhere else.
  const initialSnapRef = useRef(initialSnap)
  useEffect(() => {
    initialSnapRef.current = initialSnap
  })

  // Open the sheet to its initial snap whenever it becomes open; close
  // otherwise. Keyed on the open edge, so each re-open re-reads the snap the
  // caller wants for *that* opening.
  useEffect(() => {
    if (open) {
      setContentReady(false)
      setHoldExpired(false)
      setSnap(initialSnapRef.current ?? 'peek')
    } else {
      setSnap('closed')
    }
  }, [open])
  // Render the body in the background from the moment the sheet opens, and
  // stop holding the slide for it after OPEN_HOLD_MS (see contentReady).
  useEffect(() => {
    if (!open) return
    startContentTransition(() => setContentReady(true))
    const timer = window.setTimeout(() => setHoldExpired(true), OPEN_HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [open])

  useLayoutEffect(() => {
    const update = () => setViewportH(window.innerHeight)
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  /*
   * The floating header's height, measured. With one, `full` stops below it
   * rather than at 90%, so the expanded sheet never slides under the header
   * that names what it shows.
   */
  const floatingRef = useRef<HTMLDivElement>(null)
  const [floatingPx, setFloatingPx] = useState(0)
  const hasFloating = !!floatingHeader
  const onFloatingHeaderHeightRef = useRef(onFloatingHeaderHeight)
  useEffect(() => {
    onFloatingHeaderHeightRef.current = onFloatingHeaderHeight
  })
  useLayoutEffect(() => {
    const node = floatingRef.current
    if (!hasFloating || !node) return
    const observer = new ResizeObserver(() => {
      setFloatingPx(node.offsetHeight)
      onFloatingHeaderHeightRef.current?.(node.offsetHeight)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasFloating, open, viewportH])

  // Compute target height in px for the active snap.
  const peekPx = Math.round(viewportH * PEEK_FRACTION)
  // Only the header is reserved, not the dock: by full the docked pills have
  // faded out (see --sheet-progress) and the page's own action row has taken
  // their place inside the sheet.
  const reservedTop = hasFloating ? floatingPx : 0
  const fullPx = Math.round(reservedTop > 0
    ? Math.min(viewportH * FULL_FRACTION, viewportH - reservedTop)
    : viewportH * FULL_FRACTION)
  // Opening, the slide waits at the bottom for the body (see contentReady).
  const holding = open && snap !== 'closed' && !contentReady && !holdExpired
  const targetPx = holding ? 0 : snap === 'full' ? fullPx : snap === 'peek' ? peekPx : 0

  // Imperative DOM write: position the sheet and dim the backdrop. Used by
  // both the rAF lerp and the drag move handler so we never round-trip
  // through React state during animation (which would re-render the heavy
  // body subtree on every frame).
  /*
   * Floating-header sheets also morph into the station page as they rise:
   * peek-to-full progress goes out as --sheet-progress (0..1) on the three
   * elements that change, and their styles read it through calc(). Written
   * here, with the transform, so it follows the finger frame by frame without
   * a React render.
   */
  const floatingLayerRef = useRef<HTMLDivElement>(null)
  // Ref-mirrored so the per-frame call always reaches the latest handler
  // without it being a dependency of anything.
  const dockSlotRef = useRef<HTMLDivElement>(null)
  const onFrameRef = useRef(onFrame)
  useEffect(() => {
    onFrameRef.current = onFrame
  })
  const washRef = useRef<HTMLDivElement>(null)
  /*
   * The geometry applyHeight places the sheet with, read through a ref. The
   * open/snap lerp's rAF loop captures applyHeight once, when it starts, and
   * runs on that copy until it lands. If the floating header grows meanwhile
   * (the name and crowd badge arriving), `full` shrinks, and a copy still
   * holding the old value placed the sheet that much too low until the next
   * render corrected it: a visible jump when the content resolved, on slower
   * devices where the lerp hadn't landed yet. Reading the current values
   * here keeps even an early copy right.
   */
  const geometryRef = useRef({ peekPx, fullPx, viewportH, floatingPx, open })
  geometryRef.current = { peekPx, fullPx, viewportH, floatingPx, open }
  const applyHeight = (h: number) => {
    heightRef.current = h
    const { peekPx, fullPx, viewportH, floatingPx, open } = geometryRef.current
    const progress = Math.max(0, Math.min(1, (h - peekPx) / Math.max(1, fullPx - peekPx)))
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translateY(${fullPx - h}px)`
      sheetRef.current.style.setProperty('--sheet-progress', String(progress))
    }
    floatingLayerRef.current?.style.setProperty('--sheet-progress', String(progress))
    // The open map between the header's bottom and the sheet's top. The
    // header's page white fades across exactly this, so it is solid only
    // once the sheet has closed the gap.
    floatingLayerRef.current?.style.setProperty('--sheet-gap', `${Math.max(0, viewportH - h - floatingPx)}px`)
    washRef.current?.style.setProperty('--sheet-progress', String(progress))
    if (backdropRef.current) {
      backdropRef.current.style.opacity = String(progress * 0.35)
    }
    // Only while open: every sheet on the map stays mounted, and a closed one
    // re-applies its 0 height on each render, which would read as "this sheet
    // is at 0" to whatever is riding on a different, open one.
    if (open && onFrameRef.current) {
      // Read after the transform write above: transform-only, so nothing has
      // to be laid out again to answer.
      const dock = dockSlotRef.current?.getBoundingClientRect()
      onFrameRef.current(h, progress, dock ? dock.top + dock.height / 2 : null)
    }
  }

  // Re-apply the imperative transform/opacity before paint on every render.
  // The rAF loop writes these directly to the DOM during animation/drag while
  // React state stays stale on purpose (re-rendering on each frame would
  // thrash the heavy body subtree). Without this, the render that setSnap
  // triggers on pointer-up would paint with the *pre-drag* state-derived
  // inline styles for one frame before the next rAF tick corrects them —
  // visible as a flash/jitter on release.
  useLayoutEffect(() => {
    applyHeight(heightRef.current)
  })

  // Tracks whether the sheet has ever been opened. Used so the initial-mount
  // close (before we open) doesn't immediately call onClose.
  const wasOpenRef = useRef(false)
  useEffect(() => {
    if (snap !== 'closed') wasOpenRef.current = true
  }, [snap])
  // Notify the parent as soon as a close starts (any path that sets snap to
  // 'closed'), guarded against the initial-mount close. Runs after the
  // wasOpenRef effect above, so open→closed transitions see it still true.
  const onDismissStartRef = useRef(onDismissStart)
  useEffect(() => {
    onDismissStartRef.current = onDismissStart
  }, [onDismissStart])
  useEffect(() => {
    if (snap === 'closed' && wasOpenRef.current) onDismissStartRef.current?.()
  }, [snap])
  // Ref-mirror onClose so the rAF effect can call the latest callback without
  // re-creating the effect (which would interrupt the lerp) on parent renders.
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  // Re-arms the lerp loop after it parks. Set by the rAF effect below; called
  // from gesture release and wheel input, which move the sheet *without*
  // changing `targetPx`/`snap` (a snap change re-runs the effect instead).
  const lerpWakeRef = useRef<() => void>(() => {})

  // Animate height toward targetPx using rAF + exponential lerp. The loop
  // parks (stops rescheduling) while a pointer gesture owns the height and
  // once the sheet has settled at its target, instead of spinning at 60fps
  // for the whole time the sheet is open; every path that moves the sheet
  // outside this loop wakes it again via lerpWakeRef.
  useEffect(() => {
    if (viewportH === 0) return
    let raf = 0
    let scheduled = false
    /*
     * The previous frame's rAF timestamp, or null right after a wake.
     *
     * Kept on the frames' own clock. This used to be reset to
     * performance.now() on every reschedule, i.e. to wherever inside its frame
     * the last callback happened to run. The next frame's dt then varied with
     * that offset, so each step's size wandered (measured: one step ~4x its
     * predecessor on a slide whose frames were all on time). A stutter with no
     * dropped frame. Only a real wake from rest starts a fresh clock, and its
     * first frame takes one nominal frame's step.
     */
    let last: number | null = null
    const TAU = 80
    const NOMINAL_FRAME_MS = 1000 / 60
    const requestTick = () => {
      if (scheduled) return
      scheduled = true
      raf = requestAnimationFrame(tick)
    }
    // A wake from parked: the gap was rest, not a stall.
    const schedule = () => {
      if (scheduled) return
      last = null
      requestTick()
    }
    const tick = (now: number) => {
      scheduled = false
      const dt = last === null ? NOMINAL_FRAME_MS : Math.min(64, Math.max(0, now - last))
      last = now
      if (dragStartRef.current || scrollDragRef.current) {
        // Pointer gesture in progress (dragging the sheet OR passthrough-
        // scrolling the body). The finger owns the height/scroll. Park until
        // release (handlePointerUp wakes the loop) — parking rather than
        // idling also means the rAF closure (captured with the *old*
        // targetPx) can't lerp a just-handed-off sheet back toward the
        // pre-handoff snap before the effect re-runs.
        return
      }
      const current = heightRef.current
      const delta = targetPx - current
      if (Math.abs(delta) < 0.5) {
        if (current !== targetPx) {
          applyHeight(targetPx)
        }
        // Animation landed — safe to mount the heavy content now. Not while
        // holding: "landed" at the bottom is the wait for that very content,
        // and mounting it here, synchronously, would undo the hold.
        if (snap !== 'closed' && !holding) setContentReady(true)
        if (snap === 'closed' && current <= 0.5) {
          // Closed and settled — notify parent if this was a user-initiated
          // close (not the initial-mount close before we ever opened).
          if (wasOpenRef.current) {
            wasOpenRef.current = false
            onCloseRef.current()
          }
          return
        }
        // Settled at an open snap — park until something moves the sheet.
        return
      }
      const alpha = 1 - Math.exp(-dt / TAU)
      const next = current + delta * alpha
      applyHeight(next)
      requestTick()
    }
    lerpWakeRef.current = schedule
    schedule()
    return () => {
      lerpWakeRef.current = () => {}
      cancelAnimationFrame(raf)
    }
  }, [targetPx, snap, viewportH])

  // Track whether the current pointer interaction has committed to dragging
  // the sheet (vs. forwarding the gesture to body scroll). We delay
  // committing until the user moves a few pixels so we can choose the right
  // behavior based on direction + sheet state + body scroll position.
  const dragCandidateRef = useRef<{
    y: number
    sheetTopAtStart: number
    pointerId: number
    fromHandle: boolean
  } | null>(null)
  // Active "passthrough scroll": the sheet root captured the pointer but the
  // gesture should drive body scrolling rather than resize the sheet.
  const scrollDragRef = useRef<{ pointerId: number, lastY: number } | null>(null)
  // Swallow the click that follows a committed drag/scroll gesture. Capture
  // retargeting usually prevents it, but engines have differed — a fling that
  // started on a hub member link must never also navigate to that station.
  const suppressClickRef = useRef(false)
  // Committing a gesture (sheet drag or passthrough scroll): take pointer
  // capture so the stream survives the pointer leaving the sheet, and arm the
  // click suppressor. Not done at pointerdown — see handlePointerDown.
  const commitGesture = (pointerId: number) => {
    sheetRef.current?.setPointerCapture(pointerId)
    suppressClickRef.current = true
    tapRef.current = null
  }
  /*
   * A plain tap that the browser never turned into a click.
   *
   * Chrome treats the first tap shortly after a fling as "stop the fling" and
   * drops its click (tap suppression), even though this sheet consumed the
   * fling itself (touch-action: none). So right after flicking the sheet to
   * full, the first tap on any of its buttons did nothing, for up to about a
   * second (measured: lost at 100-700ms after release, fine from ~1s).
   *
   * Clean taps (pressed and released in place, quickly, never committed as a
   * drag) are remembered; if no click follows within TAP_CLICK_GRACE_MS, the
   * tapped control is clicked on the browser's behalf. A real click cancels
   * the stand-in first, so it never fires twice.
   */
  const tapRef = useRef<{ target: HTMLElement, x: number, y: number, at: number, pointerId: number } | null>(null)
  const pendingTapRef = useRef<HTMLElement | null>(null)
  /*
   * The stand-in's three steps, shared by the sheet and the floating header.
   * The header is its own fixed layer outside the sheet, so its buttons (the
   * close ✕) lost their first tap after a fling the same way and need the
   * same cover.
   */
  const armTap = (e: React.PointerEvent) => {
    tapRef.current = { target: e.target as HTMLElement, x: e.clientX, y: e.clientY, at: performance.now(), pointerId: e.pointerId }
  }
  const releaseTap = (e: React.PointerEvent) => {
    const tap = tapRef.current
    tapRef.current = null
    if (
      !tap
      || tap.pointerId !== e.pointerId
      || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) >= TAP_SLOP_PX
      || performance.now() - tap.at >= TAP_MAX_MS
    ) return
    const control = tap.target.closest<HTMLElement>('button, a[href], [role="button"], summary, label')
    if (!control || control.closest('[inert]') || (control as HTMLButtonElement).disabled) return
    pendingTapRef.current = control
    window.setTimeout(() => {
      if (pendingTapRef.current !== control) return
      pendingTapRef.current = null
      if (control.isConnected) control.click()
    }, TAP_CLICK_GRACE_MS)
  }
  // A real click arrived: the stand-in stands down, so it never fires twice.
  const standDownTap = () => {
    pendingTapRef.current = null
  }
  // rAF id for the post-release inertial body scroll (0 = none).
  const momentumRef = useRef(0)
  // Cancel any in-flight inertial scroll if the sheet unmounts mid-glide.
  useEffect(() => () => {
    if (momentumRef.current) cancelAnimationFrame(momentumRef.current)
  }, [])
  const DRAG_COMMIT_THRESHOLD = 6 // CSS px

  const handlePointerDown = (e: React.PointerEvent) => {
    // A new touch cancels any in-flight inertial scroll glide.
    if (momentumRef.current) {
      cancelAnimationFrame(momentumRef.current)
      momentumRef.current = 0
    }
    suppressClickRef.current = false
    const target = e.target as HTMLElement
    armTap(e)
    const fromHandle = !!target.closest('[data-sheet-handle]')
    // Every pointerdown is a drag candidate, even on links and buttons — the
    // hub sheet's body is tiled edge-to-edge with member links, and bailing on
    // interactive targets made that whole sheet undraggable. Pointer capture
    // is deferred to the commit in handlePointerMove: capturing here would
    // retarget the eventual click to this root and break plain taps on those
    // controls. Touch pointers are implicitly captured by the target itself,
    // so the move stream reaches us (bubbling) either way; nothing native can
    // reclaim the gesture because the sheet is touch-action: none.
    dragCandidateRef.current = {
      y: e.clientY,
      sheetTopAtStart: heightRef.current,
      pointerId: e.pointerId,
      fromHandle
    }
    velocityRef.current = []
  }

  const pushVelocity = (t: number, y: number) => {
    velocityRef.current.push({ t, y })
    const cutoff = t - 100
    while (velocityRef.current.length > 1 && velocityRef.current[0].t < cutoff) {
      velocityRef.current.shift()
    }
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    // Already committed to dragging the sheet.
    if (dragStartRef.current) {
      const start = dragStartRef.current
      const dy = e.clientY - start.y
      const wanted = start.sheetTopAtStart - dy
      const next = Math.max(0, Math.min(fullPx, wanted))
      applyHeight(next)
      pushVelocity(e.timeStamp, e.clientY)
      // Android-style handoff: if the sheet hit fullPx and the finger wants
      // to keep going up, switch to scrolling the body. We re-baseline the
      // scroll-drag using the *current* pointer Y so there's no jump.
      // Also commit snap to 'full' so the rAF lerp doesn't pull the sheet
      // back to whatever the pre-drag snap was when the gesture ends.
      if (wanted > fullPx && bodyRef.current) {
        dragStartRef.current = null
        scrollDragRef.current = { pointerId: e.pointerId, lastY: e.clientY }
        if (snap !== 'full') setSnap('full')
      }
      return
    }

    // Already committed to passthrough scroll — drive bodyRef.scrollTop.
    if (scrollDragRef.current && scrollDragRef.current.pointerId === e.pointerId) {
      const body = bodyRef.current
      const dy = e.clientY - scrollDragRef.current.lastY
      scrollDragRef.current.lastY = e.clientY
      if (!body) return
      // Android-style handoff: if the user is dragging down and the body is
      // already at the top, switch from scrolling to shrinking the sheet.
      // Re-baseline the sheet drag from fullPx so the next move continues
      // smoothly from the current finger position.
      if (dy > 0 && body.scrollTop <= 0) {
        scrollDragRef.current = null
        dragStartRef.current = {
          y: e.clientY,
          sheetTopAtStart: fullPx,
          time: e.timeStamp
        }
        velocityRef.current = []
        pushVelocity(e.timeStamp, e.clientY)
        return
      }
      body.scrollTop -= dy
      pushVelocity(e.timeStamp, e.clientY)
      return
    }

    // Not yet committed — decide whether to start dragging.
    const cand = dragCandidateRef.current
    if (!cand || cand.pointerId !== e.pointerId) return
    const dy = e.clientY - cand.y
    if (Math.abs(dy) < DRAG_COMMIT_THRESHOLD) return

    // From handle: always drag. From body: drag when the gesture should
    // resize the sheet; scroll otherwise. The mid-gesture handoff logic
    // above bridges the two modes when the sheet or scroll hits its bound.
    const draggingDown = dy > 0
    const body = bodyRef.current
    const atTop = !body || body.scrollTop <= 0
    const isFullSnap = snap === 'full'

    // Start in scroll mode when the user is at full snap and the body has
    // scroll room in the direction they're going. Otherwise start in sheet-
    // drag mode — the handoff in the committed branches will swap modes if
    // we reach a bound.
    const startScroll = !cand.fromHandle
      && isFullSnap
      && (!draggingDown || !atTop)

    if (startScroll) {
      dragCandidateRef.current = null
      scrollDragRef.current = { pointerId: e.pointerId, lastY: e.clientY }
      commitGesture(e.pointerId)
      return
    }

    dragStartRef.current = {
      y: cand.y,
      sheetTopAtStart: cand.sheetTopAtStart,
      time: e.timeStamp
    }
    dragCandidateRef.current = null
    commitGesture(e.pointerId)

    // Apply the move we just observed so the sheet jumps to where the finger
    // already is (rather than lagging by DRAG_COMMIT_THRESHOLD pixels).
    const next = Math.max(0, Math.min(fullPx, cand.sheetTopAtStart - dy))
    applyHeight(next)
    pushVelocity(e.timeStamp, e.clientY)
  }

  // Inertial body scroll after a flick: native momentum doesn't exist here
  // (touch-action:none + manual scrollTop), so glide the release velocity with
  // exponential decay until it drops below the floor or hits a scroll bound.
  const startScrollMomentum = (releaseVy: number) => {
    const body = bodyRef.current
    if (!body) return
    // scrollTop moves opposite to the finger; releaseVy is finger velocity.
    let v = -releaseVy
    if (Math.abs(v) < SCROLL_MIN_VELOCITY) return
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(64, now - last)
      last = now
      const max = body.scrollHeight - body.clientHeight
      const next = body.scrollTop + v * dt
      if (next <= 0 || next >= max) {
        body.scrollTop = next <= 0 ? 0 : max
        momentumRef.current = 0
        return
      }
      body.scrollTop = next
      v *= Math.exp(-dt / SCROLL_MOMENTUM_TAU)
      if (Math.abs(v) < SCROLL_MIN_VELOCITY) {
        momentumRef.current = 0
        return
      }
      momentumRef.current = requestAnimationFrame(step)
    }
    momentumRef.current = requestAnimationFrame(step)
  }

  const handlePointerUp = () => {
    dragCandidateRef.current = null
    const wasScrolling = scrollDragRef.current !== null
    scrollDragRef.current = null
    const start = dragStartRef.current
    // The gesture parked the lerp; re-arm it. The rAF fires after this handler
    // finishes, so it sees the cleared drag refs (and the snap set below) and
    // eases the sheet home even when the snap didn't change.
    lerpWakeRef.current()

    // Release velocity (CSS px/ms); positive = finger moving down. Require >1
    // frame of movement so sub-pixel jitter on the final sample can't
    // masquerade as a flick. Shared by the sheet-snap decision and the
    // body-scroll momentum below.
    const samples = velocityRef.current
    let vy = 0
    if (samples.length >= 2) {
      const first = samples[0]
      const last = samples[samples.length - 1]
      const dt = last.t - first.t
      if (dt >= 16) vy = (last.y - first.y) / dt
    }

    if (!start) {
      // Gesture was a body scroll, not a sheet drag — fling the body.
      if (wasScrolling) startScrollMomentum(vy)
      return
    }
    dragStartRef.current = null

    const current = heightRef.current
    const fraction = viewportH > 0 ? current / viewportH : 0
    // Height gained since the drag started (negative = pulled down).
    // `sheetTopAtStart` is the height the drag started from, re-based when a
    // body scroll hands off to the sheet.
    const travelled = current - start.sheetTopAtStart
    const projected = current - vy * PROJECTION_MS

    // Flick decides direction over position when above threshold.
    let nextSnap: SnapState
    if (vy > FLICK_THRESHOLD) {
      nextSnap = fraction < PEEK_FRACTION * 0.9 ? 'closed' : 'peek'
    } else if (vy < -FLICK_THRESHOLD) {
      nextSnap = 'full'
    } else if (viewportH > 0 && projected / viewportH < DISMISS_FRACTION) {
      nextSnap = 'closed'
    } else if (travelled >= COMMIT_PX && start.sheetTopAtStart < fullPx - 1) {
      nextSnap = 'full'
    } else if (travelled <= -COMMIT_PX && start.sheetTopAtStart > peekPx + 1) {
      nextSnap = 'peek'
    } else {
      nextSnap = Math.abs(projected - peekPx) <= Math.abs(projected - fullPx) ? 'peek' : 'full'
    }
    if (nextSnap !== snap) haptic()
    setSnap(nextSnap)
  }

  const handleClose = useCallback(() => setSnap('closed'), [])

  /*
   * Wheel/trackpad: the same order as touch. Wheel down (scrolling "down" in
   * content terms, a swipe up) expands the sheet before the body scrolls; wheel
   * up scrolls the body to its top before the sheet shrinks.
   *
   * The sheet moves between snaps on the first wheel step rather than by the
   * wheel's distance. Following the distance meant a notched wheel nudged the
   * sheet one notch's worth and the lerp, still aimed at the old snap, pulled
   * it back between notches: a bob instead of a scroll. Committing on intent
   * matches the touch release rule (COMMIT_PX).
   *
   * While the sheet animates, the rest of that wheel burst is swallowed, so
   * the notches that asked for the expansion don't also scroll the body
   * straight away.
   *
   * Attached via native addEventListener with passive: false so preventDefault
   * actually suppresses the native scroll. React's synthetic onWheel is
   * passive by default in modern versions.
   */
  useEffect(() => {
    const body = bodyRef.current
    if (!body) return
    let lockUntil = 0
    const onWheel = (e: WheelEvent) => {
      const now = performance.now()
      if (now < lockUntil) {
        e.preventDefault()
        return
      }
      const dy = e.deltaY
      const commit = (next: SnapState) => {
        e.preventDefault()
        lockUntil = now + WHEEL_SNAP_LOCK_MS
        haptic()
        setSnap(next)
        lerpWakeRef.current()
      }
      if (dy > 0 && fullPx - heightRef.current > 0.5) {
        commit('full')
      } else if (dy < 0 && body.scrollTop <= 0 && heightRef.current - peekPx > 0.5) {
        commit('peek')
      }
    }
    body.addEventListener('wheel', onWheel, { passive: false })
    return () => body.removeEventListener('wheel', onWheel)
    // `open` too: the sheet renders no body while closed, so an effect that ran
    // then (the map mounts every sheet closed) found none, and nothing else
    // changed on opening to run it again. Wheel-to-expand never attached.
  }, [fullPx, peekPx, open])

  // When the sheet is fully closed AND the parent isn't requesting open, don't render.
  if (!open) return null
  if (viewportH === 0) return null

  const isFull = snap === 'full'
  const ink = floatingHeader ? lineInk(floatingHeader.tints) : null
  const tint = floatingHeader ? sheetBackground(floatingHeader.tints) : null

  return (
    <>
      {floatingHeader
        ? (
            /* The same colours washed over the whole map, multiplied: the
               spotlight already fades the map toward white, and multiplying
               tints that white while the lines underneath keep their own
               colour. White (no colours yet) multiplies to nothing. Under the
               backdrop and the sheet, and no taps. A faint cast, not a glow:
               the barely chromatic 'wash' colours at low opacity, because
               multiplying the header's pastels over coloured lines read as
               neon. Experimental. */
            <div
              ref={washRef}
              aria-hidden
              className="fixed inset-0 pointer-events-none mix-blend-multiply transition-opacity duration-300 ease-ios-spring motion-reduce:transition-none"
              style={{
                zIndex: 'calc(var(--z-index-detail-surface) - 2)',
                opacity: snap === 'closed' || !floatingHeader.tints.length ? 0 : 0.15
              }}
            >
              {/* Drains as the sheet rises: the page it becomes has no map
                  behind it to tint. */}
              <div
                className="absolute inset-0"
                style={{ background: lineScrim(floatingHeader.tints, 'wash'), opacity: 'calc(1 - var(--sheet-progress, 0))' }}
              />
            </div>
          )
        : null}
      {floatingHeader
        ? (
            /* Above the backdrop, so the expanded sheet dims the map but not
               the header naming it. Fades with the sheet's own snap: in as it
               opens, out the moment a close starts. Only the header block
               takes taps; the scrim's fade lets them through to the map. */
            <div
              ref={floatingLayerRef}
              className="fixed inset-x-0 top-0 pointer-events-none transition-[opacity,translate] duration-300 ease-ios-spring motion-reduce:transition-none"
              data-floating-header
              style={{
                // One above the sheet. The sheet's colour layer reaches 48px
                // above its edge (FEATHER_LIFT_PX), so at full, with the sheet
                // risen to the header, it would wash over the header's last
                // line (a two-line name) from underneath.
                zIndex: 'calc(var(--z-index-detail-surface) + 1)',
                opacity: snap === 'closed' ? 0 : 1,
                translate: snap === 'closed' ? '0 -8px' : '0 0',
                // The name's ink (lineInk), read by `.floating-name-ink`.
                ...(ink ? { '--name-ink': ink } : {})
              } as React.CSSProperties}
            >
              {/* The scrim, which drains away as the sheet rises. Its fade
                  runs 48px past the header, onto the map; at full that same
                  band would lie over the page's action row, so the whole
                  scrim goes, not just its colour. */}
              <div
                aria-hidden
                className="absolute inset-x-0 top-0"
                style={{
                  height: floatingPx + SCRIM_FADE_PX,
                  maskImage: `linear-gradient(to bottom, black calc(100% - ${SCRIM_FADE_PX}px), transparent)`,
                  opacity: 'calc(1 - var(--sheet-progress, 0))'
                }}
              >
                <div className="absolute inset-0" style={{ background: lineScrim([]) }} />
                {/* The colours over the neutral base, cross-faded, so they wash
                    in when the station's lines arrive rather than snapping. */}
                <div
                  className="absolute inset-0 transition-opacity duration-300 ease-ios-spring motion-reduce:transition-none"
                  style={{ background: lineScrim(floatingHeader.tints), opacity: floatingHeader.tints.length ? 1 : 0 }}
                />
              </div>
              {/* In its place, page white rising with the sheet: solid under
                  the header, then fading out across whatever map is still
                  showing between the header and the sheet (--sheet-gap). An
                  edge only belongs where it meets the sheet, so it reaches
                  down to the sheet and dissolves there; as the gap closes the
                  fade shrinks to nothing and the white ends exactly at the
                  header's bottom, where the sheet begins. */}
              <div
                aria-hidden
                className="absolute inset-x-0 top-0 bg-white"
                style={{
                  height: `calc(${floatingPx}px + var(--sheet-gap, 0px))`,
                  maskImage: `linear-gradient(to bottom, black ${floatingPx}px, transparent 100%)`,
                  opacity: 'var(--sheet-progress, 0)'
                }}
              />
              {/* Top padding matches the station page's header (p-8), so at
                  full, when the sheet has become that page, the name sits
                  where the page puts it. A notch's inset wins if larger. */}
              <div
                ref={floatingRef}
                className="relative pointer-events-auto px-6 pb-3 pt-[max(2rem,env(safe-area-inset-top))]"
                onPointerDown={armTap}
                onPointerUp={releaseTap}
                onPointerCancel={standDownTap}
                onClickCapture={standDownTap}
              >
                {header(handleClose)}
              </div>
            </div>
          )
        : null}
      {/* Backdrop: pointer-events only when at or past peek-to-full progress.
          At peek the map remains interactive (pointer-events: none).
          Opacity is owned by `applyHeight` (imperative); not rendered from
          React state. */}
      <div
        ref={backdropRef}
        className="fixed inset-0 bg-black"
        style={{
          // One below the sheet rather than sharing its layer. The two were
          // both bare `z-30`, so which covered which came down to their order
          // in this JSX — same silent dependency the deck's cards used to have.
          // The backdrop belongs under the sheet as a fact, not as a
          // consequence of being written first.
          zIndex: 'calc(var(--z-index-detail-surface) - 1)',
          pointerEvents: isFull ? 'auto' : 'none'
        }}
        onClick={handleClose}
        aria-hidden
      />

      <div
        ref={sheetRef}
        className={clsx(
          'fixed inset-x-0 bottom-0 z-detail-surface flex flex-col',
          // With a floating header the sheet has no hard top edge: its colour
          // layer fades in from transparent, so a white card's corners and
          // shadow would only draw the edge back.
          floatingHeader ? 'isolate' : 'bg-white rounded-t-2xl shadow-2xl'
        )}
        style={{
          // The sticky jump bar inside goes translucent so it doesn't sit on
          // the tint as a white band.
          ...(floatingHeader ? { '--jump-bar-bg': 'oklch(100% 0 0 / 0.55)' } : {}),
          // Sheet is always sized to its `full` height; we translate it down
          // off-screen and only show the requested portion. This avoids
          // relaying out the (heavy) body on every drag frame.
          // `transform` is owned by `applyHeight` (imperative) — not rendered
          // from React state.
          height: fullPx,
          willChange: 'transform',
          // Own all touch gestures ourselves. Native pan-y would otherwise
          // claim vertical touches on the body and cancel our pointer stream
          // mid-drag.
          touchAction: 'none'
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => {
          releaseTap(e)
          handlePointerUp()
        }}
        onPointerCancel={handlePointerUp}
        onClickCapture={(e) => {
          standDownTap()
          if (!suppressClickRef.current) return
          suppressClickRef.current = false
          e.preventDefault()
          e.stopPropagation()
        }}
        // Mouse-dragging the sheet from a link would otherwise start a native
        // HTML5 link drag, which cancels the pointer stream mid-gesture.
        onDragStart={e => e.preventDefault()}
        role="dialog"
        aria-label={ariaLabel}
      >
        {floatingHeader
          ? (
              /* The sheet's colour, Transit style: feathered in from the map
                 (FEATHER_MASK, starting above the sheet's edge), then the line
                 pastel (sheetBackground), deepening downward. Its own layer
                 because the fade is a mask, and masking the sheet would clip
                 the dock riding above it. White until the colours arrive. */
              <>
                <div
                  aria-hidden
                  className="absolute inset-x-0 -z-10 pointer-events-none"
                  style={{
                    ...FEATHER_LAYER,
                    background: tint ?? 'white',
                    maskImage: FEATHER_MASK
                  }}
                />
                {/* Page white over the tint, rising with the sheet, so at full
                    it is the station page's white. */}
                <div
                  aria-hidden
                  className="absolute inset-x-0 -z-10 pointer-events-none bg-white"
                  style={{
                    ...FEATHER_LAYER,
                    maskImage: FEATHER_MASK,
                    opacity: 'var(--sheet-progress, 0)'
                  }}
                />
              </>
            )
          : null}
        {dock
          ? (
              /* Above the sheet's top edge, inside it so it travels with every
                 drag and snap for free. Hidden while closed: the sheet slides
                 off the bottom, but this would still peek above the edge. */
              <div
                ref={dockSlotRef}
                className={clsx(
                  'absolute inset-x-0 px-4 transition-opacity duration-300 ease-ios-spring motion-reduce:transition-none',
                  !floatingHeader && 'pb-3'
                )}
                style={{
                  opacity: snap === 'closed' ? 0 : 1,
                  // Under a floating header the pills are CENTRED a little
                  // into the sheet (DOCK_CENTRE_PX below its edge), inside the
                  // feather where the tint is coming up: half on the map, half
                  // on the colour. Centred by translating half its own height,
                  // so it holds whatever the pills measure.
                  ...(floatingHeader
                    ? { bottom: `calc(100% - ${DOCK_CENTRE_PX}px)`, translate: '0 50%' }
                    : { bottom: '100%' })
                }}
              >
                {/* Fades and lifts away as the sheet rises; at full the page's
                    own action row has opened inside the sheet in its place, so
                    the pills stop taking taps there. */}
                <div
                  style={{
                    // Gone by halfway; the page row only appears after it
                    // (StationContent), so the two never show at once.
                    // Opacity clamps, so going below 0 is harmless.
                    opacity: 'calc(1 - 2 * var(--sheet-progress, 0))',
                    translate: '0 calc(var(--sheet-progress, 0) * -8px)',
                    pointerEvents: snap === 'full' ? 'none' : undefined
                  }}
                >
                  {dock}
                </div>
              </div>
            )
          : null}
        <div
          data-sheet-handle
          className={clsx(
            'shrink-0 px-6 cursor-grab active:cursor-grabbing select-none',
            // With a floating header: no grab bar, just the transparent fade
            // strip, still draggable.
            !floatingHeader && 'pt-3 pb-4',
            !floatingHeader && headerDivider && 'border-b border-slate-100'
          )}
          style={floatingHeader ? { height: SHEET_FADE_PX } : undefined}
        >
          {floatingHeader
            ? null
            : (
                <>
                  <div className="flex justify-center mb-2">
                    <div className="w-10 h-1 rounded-full bg-slate-300" />
                  </div>
                  {header(handleClose)}
                </>
              )}
        </div>
        <div
          ref={bodyRef}
          className="flex-1 overflow-y-auto overscroll-contain"
          // touch-action: none on the body too — overflow-y-auto would
          // otherwise let the browser do its own native pan-y scrolling
          // alongside our pointer-driven scroll, double-counting the gesture.
          //
          // Under a floating header the body also rises over the (invisible)
          // drag strip as the sheet morphs into the page: at full that strip
          // is dead space under the header. The body itself moves, not its
          // content, because content moved above the body's own top would be
          // clipped by its overflow. Leaves an equal strip at the sheet's foot,
          // which the sheet's colour fills.
          style={{
            touchAction: 'none',
            ...(floatingHeader ? { translate: `0 calc(var(--sheet-progress, 0) * -${SHEET_FADE_PX}px)` } : {})
          }}
        >
          <SheetSnapContext.Provider value={snap}>
            {children(contentReady)}
          </SheetSnapContext.Provider>
        </div>
      </div>
    </>
  )
}
