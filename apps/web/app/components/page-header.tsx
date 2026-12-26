import { useEffect, useRef, type ReactNode, type Ref } from 'react'
import clsx from 'clsx'
import { XIcon } from '@phosphor-icons/react'
import { lineInk, lineScrim } from 'utils/oklch'
import { splitSponsor } from 'utils/labels'
import { PageTitleSkeleton, type TitleSkeletonShape } from './skeletons'

/** Keeps the close button in place. */
export const PAGE_BAR_PX = 80
/** Longer names wrap to three lines on a phone. */
const LONG_TITLE_CHARS = 20
/** Lines a sheet's title up with its X. */
export const SHEET_PAGE_TITLE_TOP = 'pt-[max(2rem,env(safe-area-inset-top))]'
/** Start the bar's fade this close to the top. */
const BAR_FADE_START_PX = 40
const BAR_FADE_PX = 24

/** The bar's progress, 0 to 1, from the title's bottom edge. */
export function barProgress(scrollTop: number, titleBottom: number): number {
  const start = Math.max(0, titleBottom - BAR_FADE_START_PX)
  return Math.min(1, Math.max(0, (scrollTop - start) / BAR_FADE_PX))
}

interface PageTitleBlockProps {
  /** Line colours behind the title. */
  tints: readonly string[]
  isLoading: boolean
  /** What the placeholder shows. */
  skeleton?: TitleSkeletonShape
  /** Usually MD roundels. */
  eyebrow?: ReactNode
  title: string | null
  /** Replaces the heading, for hub tiles. */
  titleSlot?: ReactNode
  /** Subtitle, summary or switchers. */
  children?: ReactNode
  titleRef?: Ref<HTMLDivElement>
  as?: 'h1' | 'h2'
  className?: string
}

export function pageTitleBackdrop(tints: readonly string[]): string {
  return `linear-gradient(to bottom, transparent 55%, var(--color-ground)), ${lineScrim(tints)}`
}

/** The large title that scrolls away. */
export function PageTitleBlock({ tints, isLoading, skeleton, eyebrow, title, titleSlot, children, titleRef, as: Heading = 'h1', className }: PageTitleBlockProps) {
  const ink = lineInk(tints) ?? undefined
  // A sponsor gets its own smaller line.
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

/** The name in the bar. Screen readers get the large heading. */
export function CompactTitle({ tints, title, extra, className, style }: { tints: readonly string[], title: string | null, extra?: ReactNode, className?: string, style?: React.CSSProperties }) {
  // A short sponsor stays on the name's line.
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
  /** Usually SM roundels, before the name. */
  compactExtra?: ReactNode
  onClose: () => void
  closeLabel: string
}

/** A tinted large title, and a bar that fades in over it. Writes --bar-p on scroll, without rendering. */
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
