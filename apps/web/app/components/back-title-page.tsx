import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { CaretLeftIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { clearFlip, writeFlip } from '~/lib/flip'
import { collapseSnap } from '~/lib/collapse-snap'
import { usePane } from '~/components/desktop-pane'

/** Slide and shrink ahead of the rise, for an arc round the chevron. */
const TITLE_ARC = 2.5

/** The nearest scrolling ancestor, else the page. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) return node
  }
  return null
}

/**
 * Large title that scrolls into the sticky bar, beside the back chevron. Scrolling lifts it; the
 * FLIP only slides and shrinks.
 */
export default function BackTitlePage({ title, onBack, backLabel = 'Kembali', trailing, children }: {
  title: string
  /** Without it, there is no chevron. */
  onBack?: () => void
  backLabel?: string
  /** Right of the bar, e.g. a close button. */
  trailing?: ReactNode
  /** The page body, under the bar. */
  children?: ReactNode
}) {
  // In the pane, only a pushed page has a back button.
  const pane = usePane()
  const handleBack = onBack && pane ? (pane.depth > 1 ? pane.back : undefined) : onBack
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
    const maxScroll = () => scroller ? scroller.scrollHeight - scroller.clientHeight : document.documentElement.scrollHeight - window.innerHeight
    const snap = collapseSnap({
      scrolled: scrollTop,
      distance: () => distance,
      scrollTo: top => scroller ? scroller.scrollTo(0, top) : window.scrollTo(0, top),
      maxScrolled: maxScroll
    })
    const apply = () => {
      const p = Math.min(1, Math.max(0, scrollTop() / distance))
      root.style.setProperty('--flip-p', String(p))
      root.style.setProperty('--flip-lead', String(1 - (1 - p) ** TITLE_ARC))
      snap.onScroll()
    }
    const measure = () => {
      // A wrapped title can't shrink onto one line, so crossfade.
      const wrapped = big.offsetHeight > parseFloat(getComputedStyle(big).lineHeight) * 1.5
      if (wrapped) {
        clearFlip(big)
        delete twin.dataset.flipTo
        twin.dataset.flipIn = ''
      } else {
        // The bar is at the root's top.
        writeFlip(big, twin, { fromRoot: root, toRoot: bar, size: 'scale' })
        big.style.setProperty('--flip-dy', '0px')
        delete twin.dataset.flipIn
        twin.dataset.flipTo = ''
      }
      scroller = scrollerOf(root)
      // Read rects; offsetTop rounds and lands half a pixel off.
      const top = scroller ? scroller.scrollTop : window.scrollY
      distance = Math.max(1, big.getBoundingClientRect().top + top - twin.getBoundingClientRect().top)
      // Pages that scroll must scroll far enough to collapse.
      const pad = parseFloat(root.style.paddingBottom) || 0
      const reach = maxScroll() - pad
      const need = reach > 0 && reach < distance ? Math.ceil(distance - reach) : 0
      if (need !== pad) root.style.paddingBottom = need ? `${need}px` : ''
      apply()
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    // A container's scroll events don't bubble.
    document.addEventListener('scroll', apply, { capture: true, passive: true })
    void document.fonts?.ready.then(measure)
    return () => {
      observer.disconnect()
      snap.dispose()
      document.removeEventListener('scroll', apply, { capture: true })
    }
  }, [title])

  return (
    <div ref={rootRef} data-flip-root className="relative">
      <div ref={barRef} className="sticky top-0 z-20">
        <div className="absolute inset-0 bg-ground/90 backdrop-blur border-b border-slate-100 opacity-(--flip-p,0)" />
        <div className="relative max-w-3xl mx-auto px-4 pt-8 pb-3 flex items-center gap-2">
          {handleBack && (
            <button
              type="button"
              aria-label={backLabel}
              className="rounded-full leading-0 flex items-center justify-center w-8 h-8 shrink-0 cursor-pointer"
              onClick={handleBack}
            >
              <CaretLeftIcon weight="bold" className="w-6 h-6" />
            </button>
          )}
          <span ref={twinRef} aria-hidden data-flip-to className={clsx('flex-1 min-w-0 truncate font-bold text-xl leading-tight', !handleBack && 'pl-4')}>{title}</span>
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
