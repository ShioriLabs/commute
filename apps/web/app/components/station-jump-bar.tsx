import { useEffect, useRef, useState, type RefObject } from 'react'
import clsx from 'clsx'
import { haptic } from 'utils/haptics'

export interface JumpSection {
  key: string
  label: string
  ref: RefObject<HTMLElement | null>
}

/** Find what scrolls: the window, or the sheet's body. */
function scrollParentOf(node: HTMLElement): HTMLElement | Window {
  let current = node.parentElement
  while (current) {
    const { overflowY } = getComputedStyle(current)
    if (overflowY === 'auto' || overflowY === 'scroll') return current
    current = current.parentElement
  }
  return window
}

/**
 * Chips to jump between sections. `--jump-bar-top` corrects a translated page, `--jump-bar-lead`
 * pads the top, `--jump-bar-blur` 0 on a clear bar. Highlights by scroll position.
 */
export default function StationJumpBar({ sections }: { sections: JumpSection[] }) {
  const barRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<string | null>(null)
  const keys = sections.map(section => section.key).join(',')

  useEffect(() => {
    const bar = barRef.current
    if (!bar || sections.length < 2) return
    const scroller = scrollParentOf(bar)
    let frame = 0

    const update = () => {
      frame = 0
      const barBottom = bar.getBoundingClientRect().bottom
      let current: string | null = null
      for (const section of sections) {
        const top = section.ref.current?.getBoundingClientRect().top
        // A pixel of slack for rounding.
        if (top !== undefined && top <= barBottom + 1) current = section.key
      }
      // At the end, the last section counts, however short.
      // Only after scrolling.
      const [top, height, total] = scroller instanceof Window
        ? [window.scrollY, window.innerHeight, document.documentElement.scrollHeight]
        : [scroller.scrollTop, scroller.clientHeight, scroller.scrollHeight]
      if (top > 0 && top + height >= total - 2) current = sections[sections.length - 1]!.key
      setActive(current)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }

    update()
    scroller.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      if (frame) cancelAnimationFrame(frame)
    }
    // The array is new every render, so use the keys.
  }, [keys])

  if (sections.length < 2) return null

  const jump = (section: JumpSection) => {
    haptic()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // The browser's own curve; it can't be set.
    section.ref.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }

  return (
    <nav
      ref={barRef}
      aria-label="Lompat ke bagian"
      className="sticky top-(--jump-bar-top,var(--station-sticky-top,0px)) z-5 -mx-4 px-4 pt-[calc(0.5rem+var(--jump-bar-lead,0px))] pb-2 mt-[calc(1.5rem-var(--jump-bar-lead,0px))] bg-(--jump-bar-bg,var(--color-ground)) backdrop-blur-[var(--jump-bar-blur,var(--blur-md))]"
    >
      <ul className="flex flex-row gap-2 overflow-x-auto">
        {sections.map(section => (
          <li key={section.key} className="shrink-0">
            <button
              type="button"
              onClick={() => jump(section)}
              aria-current={active === section.key ? 'location' : undefined}
              className={clsx(
                'text-sm font-bold px-3 py-1.5 rounded-full cursor-pointer transition-colors duration-200 ease-ios-spring',
                active === section.key ? 'bg-brand text-white' : 'bg-stone-100/80 text-slate-700'
              )}
            >
              {section.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}
