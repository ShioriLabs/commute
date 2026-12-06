import type { ReactNode, Ref } from 'react'
import { lineInk, lineScrim } from 'utils/oklch'
import { sheetBackground } from 'utils/sheet-tint'

// These layers read --sheet-progress and --sheet-gap, written per frame by
// BottomSheet's applyHeight.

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

export function MapWash({ ref, tints, closed }: { ref: Ref<HTMLDivElement>, tints: readonly string[], closed: boolean }) {
  return (
    <div
      ref={ref}
      aria-hidden
      className="fixed inset-0 pointer-events-none mix-blend-multiply transition-opacity duration-300 ease-ios-spring motion-reduce:transition-none"
      style={{
        zIndex: 'calc(var(--z-index-detail-surface) - 2)',
        opacity: closed || !tints.length ? 0 : 0.15
      }}
    >
      <div
        className="absolute inset-0"
        style={{ background: lineScrim(tints, 'wash'), opacity: 'calc(1 - var(--sheet-progress, 0))' }}
      />
    </div>
  )
}

interface FloatingHeaderProps {
  ref: Ref<HTMLDivElement>
  headerRef: Ref<HTMLDivElement>
  tints: readonly string[]
  closed: boolean
  headerPx: number
  tapHandlers: React.HTMLAttributes<HTMLDivElement>
  children: ReactNode
}

export function FloatingHeader({ ref, headerRef, tints, closed, headerPx, tapHandlers, children }: FloatingHeaderProps) {
  const ink = lineInk(tints)
  return (
    <div
      ref={ref}
      className="fixed inset-x-0 top-0 pointer-events-none transition-[opacity,translate] duration-300 ease-ios-spring motion-reduce:transition-none"
      data-floating-header
      style={{
        // Above the sheet: its feather reaches up over a two-line name at full.
        zIndex: 'calc(var(--z-index-detail-surface) + 1)',
        opacity: closed ? 0 : 1,
        translate: closed ? '0 -8px' : '0 0',
        ...(ink ? { '--name-ink': ink } : {})
      } as React.CSSProperties}
    >
      <div
        aria-hidden
        className="absolute inset-x-0 top-0"
        style={{
          height: headerPx + SCRIM_FADE_PX,
          maskImage: `linear-gradient(to bottom, black calc(100% - ${SCRIM_FADE_PX}px), transparent)`,
          opacity: 'calc(1 - var(--sheet-progress, 0))'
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
        className="absolute inset-x-0 top-0 bg-white"
        style={{
          height: `calc(${headerPx}px + var(--sheet-gap, 0px))`,
          maskImage: `linear-gradient(to bottom, black ${headerPx}px, transparent 100%)`,
          opacity: 'var(--sheet-progress, 0)'
        }}
      />
      {/* pt-8 matches the station page header, so the name lines up at full */}
      <div
        ref={headerRef}
        className="relative pointer-events-auto px-6 pb-3 pt-[max(2rem,env(safe-area-inset-top))]"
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
        style={{ ...FEATHER_LAYER, background: sheetBackground(tints) ?? 'white' }}
      />
      <div
        aria-hidden
        className="absolute inset-x-0 -z-10 pointer-events-none bg-white"
        style={{ ...FEATHER_LAYER, opacity: 'var(--sheet-progress, 0)' }}
      />
    </>
  )
}
