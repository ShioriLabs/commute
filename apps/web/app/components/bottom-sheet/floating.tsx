import clsx from 'clsx'
import type { ReactNode, Ref } from 'react'
import { lineInk, lineScrim } from 'utils/oklch'
import { sheetBackground } from 'utils/sheet-tint'

// These layers read --sheet-progress, --sheet-top and --bar-p, inherited from
// BottomSheet's layer wrapper.

const SCRIM_FADE_PX = 48
const FEATHER_PX = 96
const FEATHER_LIFT_PX = 48
// Ease-in-out alpha stops: a linear ramp shows a visible edge.
const EASED_ALPHA: [number, number][] = [
  [0, 0], [0.081, 0.013], [0.155, 0.049], [0.225, 0.104], [0.29, 0.175],
  [0.352, 0.259], [0.412, 0.352], [0.471, 0.45], [0.529, 0.55], [0.588, 0.648],
  [0.648, 0.741], [0.71, 0.825], [0.775, 0.896], [0.845, 0.951], [0.919, 0.987], [1, 1]
]
const FEATHER_LAYER = {
  top: -FEATHER_LIFT_PX,
  bottom: -FEATHER_LIFT_PX,
  translate: `0 calc(var(--sheet-progress, 0) * -${FEATHER_LIFT_PX}px)`,
  maskImage: `linear-gradient(to bottom, ${EASED_ALPHA
    .map(([at, alpha]) => `rgb(0 0 0 / ${alpha}) ${Math.round(at * FEATHER_PX)}px`)
    .join(', ')})`
}

export function MapWash({ tints, closed }: { tints: readonly string[], closed: boolean }) {
  return (
    <div
      aria-hidden
      // Classes, not inline: @starting-style can't beat inline styles, and a
      // sheet mounted already open (the fare sheet is keyed) never paints closed.
      className={clsx(
        'fixed inset-0 pointer-events-none mix-blend-multiply transition-opacity duration-300 ease-ios-spring motion-reduce:transition-none starting:opacity-0',
        closed || !tints.length ? 'opacity-0' : 'opacity-15'
      )}
      style={{ zIndex: 'calc(var(--z-index-detail-surface) - 2)' }}
    >
      <div
        className="absolute inset-0"
        style={{ background: lineScrim(tints, 'wash'), opacity: 'calc(1 - var(--sheet-progress, 0))', willChange: 'opacity' }}
      />
    </div>
  )
}

interface FloatingHeaderProps {
  headerRef: Ref<HTMLDivElement>
  tints: readonly string[]
  closed: boolean
  headerPx: number
  // The sheet rises into a page: at full only the buttons take taps, and the page's compact bar shows on scroll.
  pageMode?: boolean
  full?: boolean
  tapHandlers: React.HTMLAttributes<HTMLDivElement>
  children: ReactNode
}

export function FloatingHeader({ headerRef, tints, closed, headerPx, pageMode = false, full = false, tapHandlers, children }: FloatingHeaderProps) {
  const ink = lineInk(tints)
  return (
    <div
      className={clsx(
        'fixed inset-x-0 top-0 pointer-events-none transition-[opacity,translate] duration-300 ease-ios-spring motion-reduce:transition-none starting:opacity-0 starting:-translate-y-2',
        closed ? 'opacity-0 -translate-y-2' : 'opacity-100 translate-y-0'
      )}
      data-floating-header
      data-page-mode={pageMode || undefined}
      data-flip-root={pageMode || undefined}
      style={{
        // Above the sheet: its feather reaches up over a two-line name at full.
        zIndex: 'calc(var(--z-index-detail-surface) + 1)',
        ...(ink ? { '--name-ink': ink } : {})
      } as React.CSSProperties}
    >
      <div
        aria-hidden
        className="absolute inset-x-0 top-0"
        style={{
          height: headerPx + SCRIM_FADE_PX,
          maskImage: `linear-gradient(to bottom, black calc(100% - ${SCRIM_FADE_PX}px), transparent)`,
          opacity: 'calc(1 - var(--sheet-progress, 0))',
          willChange: 'opacity'
        }}
      >
        <div className="absolute inset-0" style={{ background: lineScrim([]) }} />
        <div
          className="absolute inset-0 transition-opacity duration-300 ease-ios-spring motion-reduce:transition-none"
          style={{ background: lineScrim(tints), opacity: tints.length ? 1 : 0 }}
        />
      </div>
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 bg-ground"
        style={{
          height: 'var(--sheet-top, 0px)',
          maskImage: `linear-gradient(to bottom, black ${headerPx}px, transparent 100%)`,
          opacity: 'var(--sheet-progress, 0)'
        }}
      />
      {pageMode && (
        // The page title's backdrop at its full-rise size, so the rising sheet shows no seam.
        // Masked rather than faded to white: over the white sheet at full it equals pageTitleBackdrop.
        <div
          aria-hidden
          data-page-backdrop
          className="absolute inset-x-0 top-0 h-(--page-title-h)"
          style={{ background: lineScrim(tints), maskImage: 'linear-gradient(to bottom, black 55%, transparent)' }}
        />
      )}
      {pageMode && (
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 h-[calc(max(2rem,env(safe-area-inset-top))+3rem)] bg-ground/90 backdrop-blur border-b border-slate-100"
          style={{ opacity: 'calc(var(--bar-p, 0) * var(--sheet-progress, 0))' }}
        />
      )}
      {/* pt-8 matches the station page header, so the name lines up at full */}
      <div
        ref={headerRef}
        className={clsx('relative px-6 pb-3 pt-[max(2rem,env(safe-area-inset-top))]', pageMode && full ? 'pointer-events-none' : 'pointer-events-auto')}
        {...tapHandlers}
      >
        {children}
      </div>
    </div>
  )
}

// Separate layers, because masking the sheet itself would clip the dock.
export function SheetColour({ tints }: { tints: readonly string[] }) {
  return (
    <>
      <div
        aria-hidden
        className="absolute inset-x-0 -z-10 pointer-events-none"
        style={{ ...FEATHER_LAYER, background: sheetBackground(tints) ?? 'var(--color-ground)', willChange: 'translate' }}
      />
      <div
        aria-hidden
        className="absolute inset-x-0 -z-10 pointer-events-none bg-ground"
        style={{ ...FEATHER_LAYER, opacity: 'var(--sheet-progress, 0)', willChange: 'translate, opacity' }}
      />
    </>
  )
}
