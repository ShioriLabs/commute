import { ArrowCircleRightIcon } from '@phosphor-icons/react'
import { haptic } from 'utils/haptics'
import { splitSponsor } from 'utils/labels'
import CriteriaSheetShell from './criteria/criteria-sheet-shell'
import type { PickableStation } from './pickable-station'

export interface PickableRoute {
  from: PickableStation
  to: PickableStation
}

/** Pick one of the saved routes. */
export default function SavedRouteSheet({ open, title, routes, onSelect, onClose }: {
  open: boolean
  title: string
  routes: PickableRoute[]
  onSelect: (from: string, to: string) => void
  onClose: () => void
}) {
  return (
    <CriteriaSheetShell open={open} title={title} onClose={onClose}>
      <div className="pb-6 max-w-3xl mx-auto">
        <ul className="mx-4 rounded-2xl bg-stone-100 divide-y divide-gap overflow-hidden">
          {routes.map(({ from, to }) => (
            <li key={`${from.id}>${to.id}`}>
              <button
                type="button"
                aria-label={`${from.name} ke ${to.name}`}
                onClick={() => {
                  haptic()
                  onSelect(from.id, to.id)
                  onClose()
                }}
                className="w-full px-4 py-3 flex flex-col text-left font-bold text-base leading-5 cursor-pointer"
              >
                <span className="max-w-full truncate">{splitSponsor(from.name).name}</span>
                <span className="max-w-full flex items-center gap-1.5">
                  <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5 shrink-0 text-brand" />
                  <span className="truncate">{splitSponsor(to.name).name}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </CriteriaSheetShell>
  )
}
