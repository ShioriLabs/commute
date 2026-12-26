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

/** pending: pressed, not yet a drag or scroll. */
type Gesture =
  | { mode: 'pending', pointerId: number, y: number, startHeight: number, fromHandle: boolean }
  | { mode: 'drag', y: number, startHeight: number }
  | { mode: 'scroll', pointerId: number, lastY: number }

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

/** The sheet is touch-action: none, so it moves and scrolls by hand, fling included. */
export function useSheetGestures({ sheetRef, bodyRef, heightRef, applyHeight, lerpWakeRef, snap, setSnap, open, viewportH, peekPx, fullPx }: SheetGestureOptions) {
  const gestureRef = useRef<Gesture | null>(null)
  const velocityRef = useRef<Array<{ t: number, y: number }>>([])
  const suppressClickRef = useRef(false)
  // Chrome drops the first click after a fling, so click for it.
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
    // A second finger never takes over.
    if (gestureRef.current && gestureRef.current.mode !== 'pending') return
    // Capture only once dragging, or taps on links break.
    gestureRef.current = {
      mode: 'pending',
      pointerId: e.pointerId,
      y: e.clientY,
      startHeight: heightRef.current,
      fromHandle: !!(e.target as HTMLElement).closest('[data-sheet-handle]')
    }
    velocityRef.current = []
  }

  const handlePointerMove = (e: React.PointerEvent) => {
    const g = gestureRef.current
    if (!g) return

    if (g.mode === 'drag') {
      const wanted = g.startHeight - (e.clientY - g.y)
      applyHeight(clampHeight(wanted))
      pushVelocity(e.timeStamp, e.clientY)
      // Past full: scroll the body.
      if (wanted > fullPx && bodyRef.current) {
        gestureRef.current = { mode: 'scroll', pointerId: e.pointerId, lastY: e.clientY }
        if (snap !== 'full') setSnap('full')
      }
      return
    }

    if (g.pointerId !== e.pointerId) return

    if (g.mode === 'scroll') {
      const body = bodyRef.current
      const dy = e.clientY - g.lastY
      g.lastY = e.clientY
      if (!body) return
      // Pulled down at the top: drag the sheet.
      if (dy > 0 && body.scrollTop <= 0) {
        gestureRef.current = { mode: 'drag', y: e.clientY, startHeight: fullPx }
        velocityRef.current = []
        pushVelocity(e.timeStamp, e.clientY)
        return
      }
      body.scrollTop -= dy
      pushVelocity(e.timeStamp, e.clientY)
      return
    }

    const dy = e.clientY - g.y
    if (Math.abs(dy) < DRAG_COMMIT_THRESHOLD) return
    commitGesture(e.pointerId)

    const body = bodyRef.current
    const atTop = !body || body.scrollTop <= 0
    if (!g.fromHandle && snap === 'full' && (dy < 0 || !atTop)) {
      gestureRef.current = { mode: 'scroll', pointerId: e.pointerId, lastY: e.clientY }
      return
    }

    gestureRef.current = { mode: 'drag', y: g.y, startHeight: g.startHeight }
    applyHeight(clampHeight(g.startHeight - dy))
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
    const g = gestureRef.current
    gestureRef.current = null
    lerpWakeRef.current()

    const samples = velocityRef.current
    let vy = 0
    if (samples.length >= 2) {
      const first = samples[0]
      const last = samples[samples.length - 1]
      const dt = last.t - first.t
      if (dt >= 16) vy = (last.y - first.y) / dt
    }

    if (g?.mode === 'scroll') startScrollMomentum(vy)
    if (g?.mode !== 'drag') return

    const current = heightRef.current
    const fraction = viewportH > 0 ? current / viewportH : 0
    const travelled = current - g.startHeight
    const projected = current - vy * PROJECTION_MS

    let nextSnap: SnapState
    if (vy > FLICK_THRESHOLD) {
      nextSnap = fraction < PEEK_FRACTION * 0.9 ? 'closed' : 'peek'
    } else if (vy < -FLICK_THRESHOLD) {
      nextSnap = 'full'
    } else if (viewportH > 0 && projected / viewportH < DISMISS_FRACTION) {
      nextSnap = 'closed'
    } else if (travelled >= COMMIT_PX && g.startHeight < fullPx - 1) {
      nextSnap = 'full'
    } else if (travelled <= -COMMIT_PX && g.startHeight > peekPx + 1) {
      nextSnap = 'peek'
    } else {
      nextSnap = Math.abs(projected - peekPx) <= Math.abs(projected - fullPx) ? 'peek' : 'full'
    }
    if (nextSnap !== snap) haptic()
    setSnap(nextSnap)
  }

  // Snap on the first notch and swallow the rest. Native listener, since React's is passive.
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
    // The body only exists while open.
  }, [fullPx, peekPx, open, bodyRef, heightRef, lerpWakeRef, setSnap])

  /** A drag that starts on the map's fare chip. Released to the nearest of closed, peek and full. */
  const externalDrag = {
    start: (clientY: number) => {
      gestureRef.current = { mode: 'drag', y: clientY, startHeight: heightRef.current }
      velocityRef.current = []
    },
    move: (clientY: number, t: number) => {
      const g = gestureRef.current
      if (g?.mode !== 'drag') return
      applyHeight(clampHeight(g.startHeight - (clientY - g.y)))
      pushVelocity(t, clientY)
    },
    end: () => {
      gestureRef.current = null
      lerpWakeRef.current()
      const samples = velocityRef.current
      let vy = 0
      if (samples.length >= 2) {
        const first = samples[0]!
        const last = samples[samples.length - 1]!
        if (last.t - first.t >= 16) vy = (last.y - first.y) / (last.t - first.t)
      }
      const projected = heightRef.current - vy * PROJECTION_MS
      const next: SnapState = vy < -FLICK_THRESHOLD && heightRef.current > peekPx * 0.5
        ? 'full'
        : projected < peekPx * 0.5
          ? 'closed'
          : Math.abs(projected - peekPx) <= Math.abs(projected - fullPx) ? 'peek' : 'full'
      if (next !== snap) haptic()
      setSnap(next)
    }
  }

  return {
    externalDrag,
    isGesturing: () => gestureRef.current?.mode === 'drag' || gestureRef.current?.mode === 'scroll',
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
      // A link drag would cancel the pointer.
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
