import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { CaretLeftIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { pageTitleBackdrop } from '~/components/page-header'

// Scrolls with the page until its end is on screen, then holds there. One that fits never moves.
const PANE = 'sticky top-[min(0px,calc(100dvh-var(--pane-h,100dvh)))] pt-6 pb-10'

function usePaneHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane) return
    const measure = () => pane.style.setProperty('--pane-h', `${pane.offsetHeight}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])
  return ref
}

interface Props {
  tints: readonly string[]
  onClose: () => void
  closeLabel: string
  // What the left panel is, for readers.
  label: string
  // On the back chevron's line.
  lead?: ReactNode
  panel: ReactNode
  children: ReactNode
}

/*
 * A desktop page in home's frame: a panel where home's rail is, the content
 * beside it. Both scroll with the page, and the shorter one waits at its end
 * while the other finishes. Used by the station and hub pages.
 */
export default function TwoPanes({ tints, onClose, closeLabel, label, lead, panel, children }: Props) {
  const panelRef = usePaneHeight<HTMLElement>()
  const contentRef = usePaneHeight<HTMLDivElement>()
  return (
    <div className="relative" data-nosnippet>
      <div aria-hidden className="absolute inset-x-0 top-0 h-52" style={{ background: pageTitleBackdrop(tints) }} />
      <div className="relative max-w-6xl mx-auto px-6 flex gap-8 items-start">
        <aside ref={panelRef} className={clsx('w-87 shrink-0', PANE)} aria-label={label}>
          <div className="flex items-center gap-2 min-h-9 mb-2">
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              className="-ml-1 rounded-full w-7 h-7 shrink-0 flex items-center justify-center cursor-pointer"
            >
              <CaretLeftIcon weight="bold" className="w-5 h-5" />
            </button>
            {lead}
          </div>
          {panel}
        </aside>
        <div ref={contentRef} className={clsx('flex-1 min-w-0', PANE)}>{children}</div>
      </div>
    </div>
  )
}
