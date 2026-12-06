import { useEffect, useRef, type RefObject } from 'react'
import { haptic } from 'utils/haptics'
import { PEEK_FRACTION, type SnapState } from './constants'

const DISMISS_FRACTION = 0.18
const FLICK_THRESHOLD = 0.5 // px/ms
const PROJECTION_MS = 200
const COMMIT_PX = 40
const DRAG_COMMIT_THRESHOLD = 6
const TAP_SLOP_PX = 10
const TAP_MAX_MS = 500
const TAP_CLICK_GRACE_MS = 80
const WHEEL_SNAP_LOCK_MS = 350
const SCROLL_MOMENTUM_TAU = 325
const SCROLL_MIN_VELOCITY = 0.02 // px/ms

interface SheetGestureOptions {
  sheetRef: RefObject<HTMLDivElement | null>
  bodyRef: RefObject<HTMLDivElement | null>
  heightRef: RefObject<number>
  applyHeight: (h: number) => void
  lerpWakeRef: RefObject<() => void>
  snap: SnapState
  setSnap: (snap: SnapState) => void
  open: boolean
  viewportH: number
  peekPx: number
  fullPx: number
}

// The sheet is touch-action: none, so it drives both its own height and its
// body's scroll by hand, including the fling.
export function useSheetGestures({ sheetRef, bodyRef, heightRef, applyHeight, lerpWakeRef, snap, setSnap, open, viewportH, peekPx, fullPx }: SheetGestureOptions) {
  const dragStartRef = useRef<{ y: number, sheetTopAtStart: number } | null>(null)
  const velocityRef = useRef<Array<{ t: number, y: number }>>([])
  const dragCandidateRef = useRef<{
    y: number
    sheetTopAtStart: number
    pointerId: number
    fromHandle: boolean
  } | null>(null)
  const scrollDragRef = useRef<{ pointerId: number, lastY: number } | null>(null)
  const suppressClickRef = useRef(false)
  // Chrome drops the first click up to ~1s after a fling (tap suppression),
  // so a clean tap with no click is clicked on the browser's behalf.
  const tapRef = useRef<{ target: HTMLElement, x: number, y: number, at: number, pointerId: number } | null>(null)
  const pendingTapRef = useRef<HTMLElement | null>(null)
  const momentumRef = useRef(0)
  useEffect(() => () => {
    if (momentumRef.current) cancelAnimationFrame(momentumRef.current)
  }, [])

  const clampHeight = (h: number) => Math.max(0, Math.min(fullPx, h))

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
  const standDownTap = () => {
    pendingTapRef.current = null
  }

  const commitGesture = (pointerId: number) => {
    sheetRef.current?.setPointerCapture(pointerId)
    suppressClickRef.current = true
    tapRef.current = null
  }

  const pushVelocity = (t: number, y: number) => {
    velocityRef.current.push({ t, y })
    const cutoff = t - 100
    while (velocityRef.current.length > 1 && velocityRef.current[0].t < cutoff) {
      velocityRef.current.shift()
    }
  }

  const handlePointerDown = (e: React.PointerEvent) => {
    if (momentumRef.current) {
      cancelAnimationFrame(momentumRef.current)
      momentumRef.current = 0
    }
    suppressClickRef.current = false
    armTap(e)
    // No pointer capture until the drag commits: capturing here would retarget
    // the click and break taps on links and buttons inside the sheet.
    dragCandidateRef.current = {
      y: e.clientY,
      sheetTopAtStart: heightRef.current,
      pointerId: e.pointerId,
      fromHandle: !!(e.target as HTMLElement).closest('[data-sheet-handle]')
    }
    velocityRef.current = []
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    if (dragStartRef.current) {
      const start = dragStartRef.current
      const wanted = start.sheetTopAtStart - (e.clientY - start.y)
      applyHeight(clampHeight(wanted))
      pushVelocity(e.timeStamp, e.clientY)
      if (wanted > fullPx && bodyRef.current) {
        dragStartRef.current = null
        scrollDragRef.current = { pointerId: e.pointerId, lastY: e.clientY }
        if (snap !== 'full') setSnap('full')
      }
      return
    }

    if (scrollDragRef.current && scrollDragRef.current.pointerId === e.pointerId) {
      const body = bodyRef.current
      const dy = e.clientY - scrollDragRef.current.lastY
      scrollDragRef.current.lastY = e.clientY
      if (!body) return
      if (dy > 0 && body.scrollTop <= 0) {
        scrollDragRef.current = null
        dragStartRef.current = { y: e.clientY, sheetTopAtStart: fullPx }
        velocityRef.current = []
        pushVelocity(e.timeStamp, e.clientY)
        return
      }
      body.scrollTop -= dy
      pushVelocity(e.timeStamp, e.clientY)
      return
    }

    const cand = dragCandidateRef.current
    if (!cand || cand.pointerId !== e.pointerId) return
    const dy = e.clientY - cand.y
    if (Math.abs(dy) < DRAG_COMMIT_THRESHOLD) return
    dragCandidateRef.current = null
    commitGesture(e.pointerId)

    const body = bodyRef.current
    const atTop = !body || body.scrollTop <= 0
    if (!cand.fromHandle && snap === 'full' && (dy < 0 || !atTop)) {
      scrollDragRef.current = { pointerId: e.pointerId, lastY: e.clientY }
      return
    }

    dragStartRef.current = { y: cand.y, sheetTopAtStart: cand.sheetTopAtStart }
    applyHeight(clampHeight(cand.sheetTopAtStart - dy))
    pushVelocity(e.timeStamp, e.clientY)
  }

  const startScrollMomentum = (releaseVy: number) => {
    const body = bodyRef.current
    if (!body) return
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
    lerpWakeRef.current()

    const samples = velocityRef.current
    let vy = 0
    if (samples.length >= 2) {
      const first = samples[0]
      const last = samples[samples.length - 1]
      const dt = last.t - first.t
      if (dt >= 16) vy = (last.y - first.y) / dt
    }

    if (!start) {
      if (wasScrolling) startScrollMomentum(vy)
      return
    }
    dragStartRef.current = null

    const current = heightRef.current
    const fraction = viewportH > 0 ? current / viewportH : 0
    const travelled = current - start.sheetTopAtStart
    const projected = current - vy * PROJECTION_MS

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

  // Wheel snaps on the first notch rather than following distance, then
  // swallows the rest of the burst. Native listener: React's onWheel is
  // passive, so preventDefault would not work there.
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
    // `open`: the body only exists while open, so the listener attaches then.
  }, [fullPx, peekPx, open, bodyRef, heightRef, lerpWakeRef, setSnap])

  return {
    isGesturing: () => !!(dragStartRef.current || scrollDragRef.current),
    sheetHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: (e: React.PointerEvent) => {
        releaseTap(e)
        handlePointerUp()
      },
      onPointerCancel: handlePointerUp,
      onClickCapture: (e: React.MouseEvent) => {
        standDownTap()
        if (!suppressClickRef.current) return
        suppressClickRef.current = false
        e.preventDefault()
        e.stopPropagation()
      },
      // A native link drag would cancel the pointer stream.
      onDragStart: (e: React.DragEvent) => e.preventDefault()
    },
    headerTapHandlers: {
      onPointerDown: armTap,
      onPointerUp: releaseTap,
      onPointerCancel: standDownTap,
      onClickCapture: standDownTap
    }
  }
}
