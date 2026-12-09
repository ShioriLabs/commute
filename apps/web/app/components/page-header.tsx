import { useEffect, useRef, type ReactNode } from 'react'
import clsx from 'clsx'
import { XIcon } from '@phosphor-icons/react'
import { lineInk, lineScrim } from 'utils/oklch'
import { splitSponsor } from 'utils/labels'

// Matches the old header's p-8 row, so the close button keeps its spot.
export const PAGE_BAR_PX = 80
// Past this, a 3xl name wraps to three lines on a phone (Dukuh Atas Bank Syariah Indonesia).
const LONG_TITLE_CHARS = 20

interface PageHeaderProps {
  // Line colours behind the large title, blended like the map's floating header.
  tints: readonly string[]
  isLoading: boolean
  // Above the title: usually MD roundels.
  eyebrow?: ReactNode
  title: string | null
  // Replaces the default h1 when the title is richer than a name (hub tiles).
  titleSlot?: ReactNode
  // Below the title: subtitle, summary, switchers.
  children?: ReactNode
  // Before the name in the compact bar, as on station signs: usually SM roundels.
  compactExtra?: ReactNode
  onClose: () => void
  closeLabel: string
}

/*
 * Standalone page header: a tinted large title that scrolls away, and a compact
 * white bar that fades in over it. Progress lives in --bar-p, written on
 * scroll without React renders.
 */
export default function PageHeader({ tints, isLoading, eyebrow, title, titleSlot, children, compactExtra, onClose, closeLabel }: PageHeaderProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const apply = () => {
      const rect = titleRef.current?.getBoundingClientRect()
      // From the title's resting spot: it can already sit inside the bar at rest (hubs).
      const start = rect ? Math.max(0, rect.bottom + window.scrollY - 40) : Infinity
      const p = Math.min(1, Math.max(0, (window.scrollY - start) / 24))
      rootRef.current?.style.setProperty('--bar-p', String(p))
    }
    apply()
    window.addEventListener('scroll', apply, { passive: true })
    window.addEventListener('resize', apply)
    return () => {
      window.removeEventListener('scroll', apply)
      window.removeEventListener('resize', apply)
    }
  }, [isLoading])

  const ink = lineInk(tints) ?? undefined
  // The place leads; a naming-rights sponsor sits on its own smaller line.
  const { name, sponsor } = splitSponsor(title ?? '')

  return (
    <div ref={rootRef} className="contents" data-nosnippet>
      <div className="sticky top-0 z-20 -mb-20 h-20 pointer-events-none">
        <div className="absolute inset-0 bg-white/90 backdrop-blur border-b border-slate-100 opacity-(--bar-p,0)" />
        <div className="relative h-full max-w-3xl mx-auto px-8 pt-8 pb-4 flex items-start gap-4">
          {/* Readers get the large h1; this is its visual echo. */}
          <div aria-hidden className="flex-1 min-w-0 h-8 flex items-center gap-2 opacity-(--bar-p,0) translate-y-[calc((1-var(--bar-p,0))*6px)]">
            {compactExtra}
            <span className="font-bold text-base truncate" style={{ color: ink }}>{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="pointer-events-auto shrink-0 rounded-full leading-0 flex items-center justify-center font-bold w-8 h-8 cursor-pointer"
          >
            <XIcon weight="bold" className="w-6 h-6" />
          </button>
        </div>
      </div>
      <div style={{ background: `linear-gradient(to bottom, rgb(255 255 255 / 0) 55%, #fff), ${lineScrim(tints)}` }}>
        <div className="max-w-3xl mx-auto pl-8 pr-20 pt-8 pb-6 flex flex-col gap-2">
          {isLoading
            ? <div className="animate-pulse w-64 h-8 bg-slate-200/70 rounded-lg" />
            : (
                <>
                  {eyebrow}
                  <div ref={titleRef}>
                    {titleSlot ?? (
                      <h1 className={clsx('font-bold leading-tight', name.length > LONG_TITLE_CHARS ? 'text-2xl' : 'text-3xl')} style={{ color: ink }}>
                        {name}
                        {sponsor && (
                          <>
                            {' '}
                            <span className="block text-lg font-semibold opacity-75">{sponsor}</span>
                          </>
                        )}
                      </h1>
                    )}
                  </div>
                  {children}
                </>
              )}
        </div>
      </div>
    </div>
  )
}
