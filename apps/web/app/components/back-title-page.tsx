import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { CaretLeftIcon } from '@phosphor-icons/react'
import { writeFlip } from '~/lib/flip'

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
export default function BackTitlePage({ title, onBack, backLabel = 'Kembali', children }: {
  title: string
  onBack: () => void
  backLabel?: string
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

    const apply = () => {
      const top = scroller ? scroller.scrollTop : window.scrollY
      root.style.setProperty('--flip-p', String(Math.min(1, Math.max(0, top / distance))))
    }
    const measure = () => {
      // The bar sits at the root's top, so bar-relative is root-relative.
      writeFlip(big, twin, { fromRoot: root, toRoot: bar, size: 'scale' })
      big.style.setProperty('--flip-dy', '0px')
      scroller = scrollerOf(root)
      // From rects, not offsetTop: whole pixels would land the swap half a pixel off.
      // The big title's top ignores its translate-x and top-left scale.
      const top = scroller ? scroller.scrollTop : window.scrollY
      distance = Math.max(1, big.getBoundingClientRect().top + top - twin.getBoundingClientRect().top)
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
      document.removeEventListener('scroll', apply, { capture: true })
    }
  }, [title])

  return (
    <div ref={rootRef} data-flip-root className="relative">
      <div ref={barRef} className="sticky top-0 z-20">
        <div className="absolute inset-0 bg-white/90 backdrop-blur border-b border-slate-100 opacity-(--flip-p,0)" />
        <div className="relative max-w-3xl mx-auto px-4 pt-8 pb-3 flex items-center gap-2">
          <button
            type="button"
            aria-label={backLabel}
            className="rounded-full leading-0 flex items-center justify-center w-8 h-8 shrink-0 cursor-pointer"
            onClick={onBack}
          >
            <CaretLeftIcon weight="bold" className="w-6 h-6" />
          </button>
          <span ref={twinRef} aria-hidden data-flip-to className="min-w-0 truncate font-bold text-xl leading-tight">{title}</span>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-8 pb-4">
        <h1 ref={bigRef} className="relative z-30 font-bold text-3xl leading-tight">{title}</h1>
      </div>
      {children}
    </div>
  )
}
