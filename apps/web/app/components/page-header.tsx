import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import clsx from 'clsx'
import { XIcon } from '@phosphor-icons/react'
import { lineInk, lineScrim } from 'utils/oklch'
import { splitSponsor } from 'utils/labels'
import { PageTitleSkeleton, type TitleSkeletonShape } from './skeletons'

// Matches the old header's p-8 row, so the close button keeps its spot.
export const PAGE_BAR_PX = 80
// Past this, a 3xl name wraps to three lines on a phone (Dukuh Atas Bank Syariah Indonesia).
const LONG_TITLE_CHARS = 20
// The floating header's top padding, so a sheet's page title lines up with its X.
export const SHEET_PAGE_TITLE_TOP = 'pt-[max(2rem,env(safe-area-inset-top))]'
// The bar starts fading in once the title's bottom is this close to the top.
const BAR_FADE_START_PX = 40
const BAR_FADE_PX = 24

/** Compact-bar progress (0..1) for a scroll position, from the title's bottom edge in scroll-content coordinates. */
export function barProgress(scrollTop: number, titleBottom: number): number {
  const start = Math.max(0, titleBottom - BAR_FADE_START_PX)
  return Math.min(1, Math.max(0, (scrollTop - start) / BAR_FADE_PX))
}

interface PageTitleBlockProps {
  // Line colours behind the large title, blended like the map's floating header.
  tints: readonly string[]
  isLoading: boolean
  // What the loading placeholder traces: the eyebrow roundels and the rows under the name.
  skeleton?: TitleSkeletonShape
  // Above the title: usually MD roundels.
  eyebrow?: ReactNode
  title: string | null
  // Replaces the default heading when the title is richer than a name (hub tiles).
  titleSlot?: ReactNode
  // Below the title: subtitle, summary, switchers.
  children?: ReactNode
  titleRef?: Ref<HTMLDivElement>
  as?: 'h1' | 'h2'
  className?: string
}

export function pageTitleBackdrop(tints: readonly string[]): string {
  return `linear-gradient(to bottom, transparent 55%, var(--color-ground)), ${lineScrim(tints)}`
}

/** The tinted large title that scrolls away with the page. */
export function PageTitleBlock({ tints, isLoading, skeleton, eyebrow, title, titleSlot, children, titleRef, as: Heading = 'h1', className }: PageTitleBlockProps) {
  const ink = lineInk(tints) ?? undefined
  // The place leads; a naming-rights sponsor sits on its own smaller line.
  const { name, sponsor } = splitSponsor(title ?? '')
  return (
    <div className="relative">
      <div
        aria-hidden
        data-page-title-backdrop
        className="absolute inset-0"
        style={{ background: pageTitleBackdrop(tints) }}
      />
      <div className={clsx('relative max-w-3xl mx-auto pl-8 pr-20 pb-6 flex flex-col gap-2', className ?? 'pt-8')}>
        {isLoading
          ? <PageTitleSkeleton {...skeleton} />
          : (
              <>
                {eyebrow}
                <div ref={titleRef} data-page-title data-morph={titleSlot ? 'name' : undefined}>
                  {titleSlot ?? (
                    <Heading className={clsx('font-bold leading-tight', name.length > LONG_TITLE_CHARS ? 'text-2xl' : 'text-3xl')} style={{ color: ink }}>
                      <span data-morph="name" data-morph-text className="block">{name}</span>
                      {sponsor && (
                        <>
                          {' '}
                          <span data-morph="sponsor" data-morph-text className="block text-lg font-semibold opacity-75">{sponsor}</span>
                        </>
                      )}
                    </Heading>
                  )}
                </div>
                {children}
              </>
            )}
      </div>
    </div>
  )
}

/** The compact bar's name echo: readers get the large heading instead. */
export function CompactTitle({ tints, title, extra, className, style }: { tints: readonly string[], title: string | null, extra?: ReactNode, className?: string, style?: React.CSSProperties }) {
  // Same split as the large title: a short sponsor stays on the name line.
  const { name, sponsor } = splitSponsor(title ?? '')
  return (
    <div aria-hidden className={clsx('min-w-0 h-8 flex items-center gap-3', className)} style={style}>
      <div className="flex-1 min-w-0 flex flex-col justify-center">
        <span className="font-bold text-base leading-5 truncate" style={{ color: lineInk(tints) ?? undefined }}>{name}</span>
        {sponsor && <span className="text-xs leading-3 font-semibold text-slate-600 truncate">{sponsor}</span>}
      </div>
      {extra}
    </div>
  )
}

interface PageHeaderProps extends Omit<PageTitleBlockProps, 'titleRef' | 'as' | 'className'> {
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
export default function PageHeader({ compactExtra, onClose, closeLabel, ...block }: PageHeaderProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const apply = () => {
      const rect = titleRef.current?.getBoundingClientRect()
      const p = rect ? barProgress(window.scrollY, rect.bottom + window.scrollY) : 0
      rootRef.current?.style.setProperty('--bar-p', String(p))
    }
    apply()
    window.addEventListener('scroll', apply, { passive: true })
    window.addEventListener('resize', apply)
    return () => {
      window.removeEventListener('scroll', apply)
      window.removeEventListener('resize', apply)
    }
  }, [block.isLoading])

  return (
    <div ref={rootRef} className="contents" data-nosnippet>
      <div className="sticky top-0 z-20 -mb-20 h-20 pointer-events-none">
        <div className="absolute inset-0 bg-ground/90 backdrop-blur border-b border-slate-100 opacity-(--bar-p,0)" />
        <div className="relative h-full max-w-3xl mx-auto px-8 pt-8 pb-4 flex items-start gap-4">
          <CompactTitle
            tints={block.tints}
            title={block.title}
            extra={compactExtra}
            className="flex-1 opacity-(--bar-p,0) translate-y-[calc((1-var(--bar-p,0))*6px)]"
          />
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
      <PageTitleBlock {...block} titleRef={titleRef} />
    </div>
  )
}
