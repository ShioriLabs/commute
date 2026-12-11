import type { ReactNode } from 'react'
import { ArrowsDownUpIcon, XIcon } from '@phosphor-icons/react'
import StationField from '~/components/fare-sheet/station-field'
import type { PickableStation } from '~/components/fare-sheet/pickable-station'

export type RouteEnd = 'origin' | 'destination'

interface Props {
  origin: PickableStation | null
  destination: PickableStation | null
  // The end being typed into, or null while both are just showing.
  armed: RouteEnd | null
  query: string
  onQueryChange: (value: string) => void
  onArm: (end: RouteEnd) => void
  onCancel: () => void
  onSwap: () => void
  // Leaves route picking, back to the plain search bar.
  onClose: () => void
  // The card's bottom row: the criteria bar, attached.
  footer?: ReactNode
}

/*
 * The search bar, turned into the Dari/Ke pair.
 *
 * Same card as FarePanel's, with one difference: the end being filled becomes
 * the text input, and the search page's own list below answers it. FarePanel
 * keeps its copy because /fare and the map still pick over the dialog.
 */
export default function RouteSelector({ origin, destination, armed, query, onQueryChange, onArm, onCancel, onSwap, onClose, footer }: Props) {
  return (
    <div className="flex flex-col rounded-xl border-2 border-stone-200/40 divide-y-2 divide-stone-200/60 overflow-hidden">
      <div className="relative flex flex-col divide-y divide-stone-200/60">
        <StationField
          label="Dari"
          station={origin}
          onClick={() => onArm('origin')}
          armed={armed === 'origin'}
          query={query}
          onQueryChange={onQueryChange}
          onCancel={onCancel}
          wide
        />
        <StationField
          label="Ke"
          station={destination}
          onClick={() => onArm('destination')}
          armed={armed === 'destination'}
          query={query}
          onQueryChange={onQueryChange}
          onCancel={onCancel}
          wide
        />
        {/* Both controls ride the card's right edge, straddling the divider:
          swap acts on the pair, close on the whole selector, so neither
          belongs to one row. The fields reserve room for them (`wide`). */}
        <div className="absolute right-2 top-1/2 -translate-y-1/2 z-[1] flex items-center gap-1">
          <button
            type="button"
            onClick={onSwap}
            aria-label="Tukar stasiun asal dan tujuan"
            className="rounded-full bg-white border-2 border-stone-200/60 shadow-sm p-3 cursor-pointer"
          >
            <ArrowsDownUpIcon weight="bold" className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup rute"
            className="w-10 h-10 rounded-full flex items-center justify-center text-slate-500 cursor-pointer"
          >
            <XIcon weight="bold" className="w-5 h-5" />
          </button>
        </div>
      </div>
      {footer}
    </div>
  )
}
