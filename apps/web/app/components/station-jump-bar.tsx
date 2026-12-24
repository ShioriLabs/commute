import { useEffect, useRef, useState, type RefObject } from 'react'
import clsx from 'clsx'
import { haptic } from 'utils/haptics'

export interface JumpSection {
  key: string
  label: string
  ref: RefObject<HTMLElement | null>
}

/*
 * The scroller a station's content actually moves in. The standalone page
 * scrolls the window; the map's bottom sheet, side pane and pane cards each
 * scroll their own body. Found by walking up rather than passed down, so no
 * host has to know this bar exists.
 */
function scrollParentOf(node: HTMLElement): HTMLElement | Window {
  let current = node.parentElement
  while (current) {
    const { overflowY } = getComputedStyle(current)
    if (overflowY === 'auto' || overflowY === 'scroll') return current
    current = current.parentElement
  }
  return window
}

/*
 * Jump chips for the reference sections under the live board, so a rider at a
 * big interchange does not scroll past every line card to find an exit.
 *
 * Sticky at `--station-sticky-top`: 0 in the map's surfaces, the measured
 * header height on the standalone page (see routes/station.tsx).
 * `--jump-bar-top` overrides the bar alone, for content that is translated
 * (a docked map sheet mid-morph, see StationContent), where only sticky needs
 * correcting: scrollIntoView already measures the translated position.
 * `--jump-bar-lead` grows its top padding (not its spot), so its background covers the desktop card's top fade.
 * `--jump-bar-blur`: 0 there too; a blur over a clear bar smudges the screen edge into it.
 *
 * The highlight follows scroll position, not an IntersectionObserver: the
 * observer's root would differ per host, and "the last section whose top has
 * passed the bar" is one comparison wherever this is mounted.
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
        // A pixel of slack: a jump lands the heading exactly on the bar's edge,
        // and rounding must not leave the chip just tapped unlit.
        if (top !== undefined && top <= barBottom + 1) current = section.key
      }
      /*
       * Scrolled to the end, the last section counts as reached even though its
       * heading never got up to the bar: a short closing section (Integrasi
       * often is) has nothing below it to push it there, so tapping its chip
       * would otherwise leave the one before it lit.
       */
      //
      // Only once actually scrolled: a page short enough not to scroll is "at
      // the end" from the first paint, and nothing has been jumped to yet.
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
    // Keyed on which sections exist, not on the array: it is rebuilt every
    // render, and the refs inside it are stable.
  }, [keys])

  if (sections.length < 2) return null

  const jump = (section: JumpSection) => {
    haptic()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Native smooth scroll: its curve can't be set, the one place the app's
    // ios-spring rule gives way.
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
