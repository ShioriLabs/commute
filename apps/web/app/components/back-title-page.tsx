import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { CaretLeftIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { clearFlip, writeFlip } from '~/lib/flip'
import { collapseSnap } from '~/lib/collapse-snap'
import { usePane } from '~/components/desktop-pane'

// Slide and shrink run ahead of the rise, so the title arcs round the back chevron (One UI, measured).
const TITLE_ARC = 2.5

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
 * add the slide right and the shrink (eased ahead, see TITLE_ARC), so --flip-dy stays 0 and the collapse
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
  // In desktop home's pane: a page picked from the panel has no back (the
  // panel's own chevron leaves Settings); a page pushed under it steps back.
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
      const reach = maxScroll() - pad
      const need = reach > 0 && reach < distance ? Math.ceil(distance - reach) : 0
      if (need !== pad) root.style.paddingBottom = need ? `${need}px` : ''
      apply()
    }

    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(root)
    // Capture: a scrolling container's events don't bubble to the document.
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
