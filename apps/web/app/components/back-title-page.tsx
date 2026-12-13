import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { CaretLeftIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { clearFlip, writeFlip } from '~/lib/flip'
import { cubicBezierAt, type CubicBezier } from 'utils/morph'

// --ease-ios-spring, sampled in JS because the snap drives the scroll position.
const IOS_SPRING: CubicBezier = [0.36, 0.66, 0.04, 1]
const SNAP_MS = 300
const SUPPORTS_SCROLLEND = typeof window !== 'undefined' && 'onscrollend' in window

// The scroller of `el`: the nearest ancestor that scrolls, else the page.
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

/*
 * Material / One UI large title: the title scrolls up into the sticky bar and
 * lands beside the back chevron. Scrolling carries it up, the FLIP pieces only
 * add the slide right and the shrink, so --flip-dy stays 0 and the collapse
 * distance is the measured vertical gap.
 */
export default function BackTitlePage({ title, onBack, backLabel = 'Kembali', trailing, children }: {
  title: string
  // Without it there is no chevron and the title lands where it already starts.
  onBack?: () => void
  backLabel?: string
  // Right of the bar, e.g. a sheet's close button.
  trailing?: ReactNode
  // The page body; the bar stays stuck over all of it.
  children?: ReactNode
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const bigRef = useRef<HTMLHeadingElement>(null)
  const twinRef = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const root = rootRef.current
    const bar = barRef.current
    const big = bigRef.current
    const twin = twinRef.current
    if (!root || !bar || !big || !twin) return
    let distance = 1
    let scroller: HTMLElement | null = null

    const scrollTop = () => scroller ? scroller.scrollTop : window.scrollY
    const scrollToTop = (top: number) => scroller ? scroller.scrollTo(0, top) : window.scrollTo(0, top)
    const progress = () => Math.min(1, Math.max(0, scrollTop() / distance))

    // Like M3 and One UI: a title left mid-flight settles to the nearer end.
    let frame = 0
    let touching = false
    let idle: ReturnType<typeof setTimeout> | undefined
    const stopSnap = () => {
      cancelAnimationFrame(frame)
      frame = 0
    }
    const snap = () => {
      const p = progress()
      if (frame || touching || p <= 0 || p >= 1) return
      const from = scrollTop()
      const max = scroller ? scroller.scrollHeight - scroller.clientHeight : document.documentElement.scrollHeight - window.innerHeight
      const to = p < 0.5 || max < distance ? 0 : distance
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        scrollToTop(to)
        return
      }
      const start = performance.now()
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / SNAP_MS)
        scrollToTop(from + (to - from) * cubicBezierAt(IOS_SPRING, t))
        frame = t < 1 ? requestAnimationFrame(step) : 0
      }
      frame = requestAnimationFrame(step)
    }

    const apply = () => {
      root.style.setProperty('--flip-p', String(progress()))
      // Without scrollend, settle once scrolling has been quiet for a moment.
      if (!SUPPORTS_SCROLLEND && !frame) {
        clearTimeout(idle)
        idle = setTimeout(snap, 120)
      }
    }
    const onTouchStart = () => {
      touching = true
      stopSnap()
    }
    const onTouchEnd = () => {
      touching = false
      if (!SUPPORTS_SCROLLEND) idle = setTimeout(snap, 120)
    }
    const measure = () => {
      // A wrapped title can't shrink onto a one-line twin: crossfade instead.
      const wrapped = big.offsetHeight > parseFloat(getComputedStyle(big).lineHeight) * 1.5
      if (wrapped) {
        clearFlip(big)
        delete twin.dataset.flipTo
        twin.dataset.flipIn = ''
      } else {
        // The bar sits at the root's top, so bar-relative is root-relative.
        writeFlip(big, twin, { fromRoot: root, toRoot: bar, size: 'scale' })
        big.style.setProperty('--flip-dy', '0px')
        delete twin.dataset.flipIn
        twin.dataset.flipTo = ''
      }
      scroller = scrollerOf(root)
      // From rects, not offsetTop: whole pixels would land the swap half a pixel off.
      // The big title's top ignores its translate-x and top-left scale.
      const top = scroller ? scroller.scrollTop : window.scrollY
      distance = Math.max(1, big.getBoundingClientRect().top + top - twin.getBoundingClientRect().top)
      // A page that scrolls at all must scroll far enough to collapse, or the
      // snap chases a position it can never reach. Short pages stay put.
      const pad = parseFloat(root.style.paddingBottom) || 0
      const maxScroll = (scroller ? scroller.scrollHeight - scroller.clientHeight : document.documentElement.scrollHeight - window.innerHeight) - pad
      const need = maxScroll > 0 && maxScroll < distance ? Math.ceil(distance - maxScroll) : 0
      if (need !== pad) root.style.paddingBottom = need ? `${need}px` : ''
      apply()
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    // Capture: a scrolling container's events don't bubble to the document.
    document.addEventListener('scroll', apply, { capture: true, passive: true })
    document.addEventListener('scrollend', snap, { capture: true })
    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    window.addEventListener('wheel', stopSnap, { passive: true })
    void document.fonts?.ready.then(measure)
    return () => {
      observer.disconnect()
      stopSnap()
      clearTimeout(idle)
      document.removeEventListener('scroll', apply, { capture: true })
      document.removeEventListener('scrollend', snap, { capture: true })
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
      window.removeEventListener('wheel', stopSnap)
    }
  }, [title])

  return (
    <div ref={rootRef} data-flip-root className="relative">
      <div ref={barRef} className="sticky top-0 z-20">
        <div className="absolute inset-0 bg-white/90 backdrop-blur border-b border-slate-100 opacity-(--flip-p,0)" />
        <div className="relative max-w-3xl mx-auto px-4 pt-8 pb-3 flex items-center gap-2">
          {onBack && (
            <button
              type="button"
              aria-label={backLabel}
              className="rounded-full leading-0 flex items-center justify-center w-8 h-8 shrink-0 cursor-pointer"
              onClick={onBack}
            >
              <CaretLeftIcon weight="bold" className="w-6 h-6" />
            </button>
          )}
          <span ref={twinRef} aria-hidden data-flip-to className={clsx('flex-1 min-w-0 truncate font-bold text-xl leading-tight', !onBack && 'pl-4')}>{title}</span>
          {trailing}
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-8 pb-4">
        <h1 ref={bigRef} className="relative z-30 font-bold text-3xl leading-tight">{title}</h1>
      </div>
      {children}
    </div>
  )
}
