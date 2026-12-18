import { cubicBezierAt, type CubicBezier } from 'utils/morph'

// --ease-ios-spring, sampled in JS because the snap drives the scroll position.
const IOS_SPRING: CubicBezier = [0.36, 0.66, 0.04, 1]
const SNAP_MS = 300
const IDLE_MS = 120
const SUPPORTS_SCROLLEND = typeof window !== 'undefined' && 'onscrollend' in window

interface CollapseSnapOptions {
  // How far scrolling has carried the collapse, in px, and how far it goes.
  scrolled: () => number
  distance: () => number
  // Moves the scroll so that scrolled() reads `value`.
  scrollTo: (value: number) => void
  // The most scrolled() can reach; a collapse it can't finish snaps open instead.
  maxScrolled: () => number
}

/*
 * Like M3 and One UI: a scroll-driven collapse left mid-flight settles to the
 * nearer end once scrolling stops (scrollend, or a quiet moment without it).
 * A touch or wheel cancels a settle in flight. Call onScroll from the owner's
 * scroll handler; the returned dispose removes everything.
 */
export function collapseSnap({ scrolled, distance, scrollTo, maxScrolled }: CollapseSnapOptions) {
  let frame = 0
  let touching = false
  let idle: ReturnType<typeof setTimeout> | undefined

  const stop = () => {
    cancelAnimationFrame(frame)
    frame = 0
  }
  const snap = () => {
    const d = distance()
    const from = scrolled()
    // data-no-collapse-snap on <html>: tests that sample fixed mid-collapse positions.
    if (frame || touching || d <= 0 || from <= 0 || from >= d || document.documentElement.hasAttribute('data-no-collapse-snap')) return
    const to = from < d / 2 || maxScrolled() < d ? 0 : d
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scrollTo(to)
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / SNAP_MS)
      scrollTo(from + (to - from) * cubicBezierAt(IOS_SPRING, t))
      frame = t < 1 ? requestAnimationFrame(step) : 0
    }
    frame = requestAnimationFrame(step)
  }
  const later = () => {
    clearTimeout(idle)
    idle = setTimeout(snap, IDLE_MS)
  }
  const onScroll = () => {
    if (!SUPPORTS_SCROLLEND && !frame) later()
  }
  const onTouchStart = () => {
    touching = true
    stop()
  }
  const onTouchEnd = () => {
    touching = false
    if (!SUPPORTS_SCROLLEND) later()
  }

  // Capture: a scrolling container's scrollend doesn't bubble to the document.
  document.addEventListener('scrollend', snap, { capture: true })
  window.addEventListener('touchstart', onTouchStart, { passive: true })
  window.addEventListener('touchend', onTouchEnd, { passive: true })
  window.addEventListener('touchcancel', onTouchEnd, { passive: true })
  window.addEventListener('wheel', stop, { passive: true })

  return {
    onScroll,
    dispose: () => {
      stop()
      clearTimeout(idle)
      document.removeEventListener('scrollend', snap, { capture: true })
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('wheel', stop)
    }
  }
}
