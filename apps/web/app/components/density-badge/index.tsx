import { useState } from 'react'
import type { DensityRange } from '@commute/schemas'
import CrowdIcon from './crowd-icon'
import DensityLegendSheet from './legend-sheet'
import { densityLabel } from './format'

/**
 * This hour's forecast crowding, as one icon or a `min ~ max` pair. Tap for the legend; the words
 * are its accessible name.
 */
export default function DensityBadge({ range, variant = 'page' }: {
  range: DensityRange | null
  /** `page` sits above the board, `header` under the station's name. */
  variant?: 'page' | 'header'
}) {
  // Used as the key, or reopening mid-close does nothing.
  const [opening, setOpening] = useState(0)
  const [open, setOpen] = useState(false)
  const label = densityLabel(range)
  if (!range || !label) return null
  return (
    <div className={variant === 'header' ? 'flex flex-row' : 'flex flex-row justify-end mb-4'}>
      <button
        type="button"
        // Start with the visible words, for voice control.
        aria-label={`Perkiraan Keramaian: ${label}`}
        onClick={() => {
          setOpening(n => n + 1)
          setOpen(true)
        }}
        className="group relative flex flex-row items-center gap-1.5 text-slate-600 cursor-pointer"
      >
        <span className="text-sm font-semibold mr-0.5">Perkiraan Keramaian</span>
        <CrowdIcon level={range.min} className="w-5 h-5" />
        {range.min !== range.max && (
          <>
            <span className="text-sm font-semibold" aria-hidden>~</span>
            <CrowdIcon level={range.max} className="w-5 h-5" />
          </>
        )}
        <span
          role="tooltip"
          className={`pointer-events-none absolute ${variant === 'header' ? 'left-0' : 'right-0'} top-full mt-2 z-10 hidden whitespace-nowrap rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-ground group-hover:block group-focus-visible:block`}
        >
          {label}
        </span>
      </button>
      <DensityLegendSheet key={opening} open={open} onClose={() => setOpen(false)} />
    </div>
  )
}
