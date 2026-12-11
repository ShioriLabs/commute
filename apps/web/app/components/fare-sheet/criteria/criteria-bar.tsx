import { useState } from 'react'
import clsx from 'clsx'
import type { ReactNode } from 'react'
import {
  BusIcon,
  CheckIcon,
  ClockIcon,
  CreditCardIcon,
  ProhibitIcon
} from '@phosphor-icons/react'
import { haptic } from 'utils/haptics'
import { formatDepartureLabel } from 'utils/departure-time'
import { DEFAULT_FARE_CRITERIA, type FareCriteria } from 'utils/fare-criteria'
import CriteriaSettingsSheet from './criteria-settings-sheet'
import DepartureSheet from './departure-sheet'
import WalkingIcon from './walking-icon'
import {
  MODES_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_SHORT_LABELS,
  WALKING_LABELS,
  WALKING_SHORT_LABELS
} from './labels'

// Icon stacked over value, tinted only when off the default.
function ChipSegment({ icon, value, modified, last }: {
  icon: ReactNode
  value: ReactNode
  modified: boolean
  last?: boolean
}) {
  return (
    <span
      className={clsx(
        'flex-1 basis-0 min-w-0 flex flex-col items-center justify-center gap-0.5 px-2 py-2',
        !last && 'border-r-2 border-stone-200/60',
        modified ? 'bg-rose-100 text-pink-800' : 'text-slate-500'
      )}
    >
      { icon }
      <span className="flex items-center h-lh text-xs font-bold whitespace-nowrap">{ value }</span>
    </span>
  )
}

interface Props {
  criteria: FareCriteria
  onChange: (criteria: FareCriteria) => void
  // The bottom row of the Dari/Ke card, which supplies the border and corners.
  attached?: boolean
}

// One union, so the two sheets can never both be open.
type OpenCriterion = 'all' | 'departure' | null

/*
 * The persistent settings rail under the Dari/Ke fields.
 *
 * Each chip shows its label above its *current value* and opens a sheet, rather
 * than toggling in place — borrowed from JR East's route search, where the same
 * row carries walk speed, fare settings and transport modes. That shape is why
 * it is worth building now: docs/go-mode.md's Tier 1 wants "fewest transfers /
 * least walk / cheapest", and each of those is another chip here rather than a
 * redesign.
 *
 * Attached, it is the Dari/Ke card's bottom row; alone (the search page), it
 * is its own box at the panel's edge.
 */
export default function CriteriaBar({ criteria, onChange, attached = false }: Props) {
  const [open, setOpen] = useState<OpenCriterion>(null)

  return (
    <>
      {/* Always rendered: revealing it once both stations land would jump the layout.
          Three equal settings cells, then the departure, weighted wider and never
          narrower than its label ("Sen, 14 Sep 13.20"). */}
      <div
        className={clsx(
          'flex items-stretch divide-x-2 divide-stone-200/60 bg-stone-100/80',
          !attached && 'mt-3 rounded-xl border-2 border-stone-200/40 overflow-hidden'
        )}
      >
        <button
          type="button"
          onClick={() => {
            haptic()
            setOpen('all')
          }}
          aria-haspopup="dialog"
          aria-label={`Pengaturan tarif: ${PAYMENT_METHOD_LABELS[criteria.paymentMethod]}, ${MODES_LABELS[criteria.modes]}, ${WALKING_LABELS[criteria.walking]}`}
          className="flex-[3_1_0%] min-w-0 flex items-stretch cursor-pointer transition-colors duration-150 hover:bg-rose-50/40"
        >
          <ChipSegment
            icon={<CreditCardIcon weight="bold" className="w-4 h-4 shrink-0" />}
            value={PAYMENT_METHOD_SHORT_LABELS[criteria.paymentMethod]}
            modified={criteria.paymentMethod !== DEFAULT_FARE_CRITERIA.paymentMethod}
          />
          <ChipSegment
            icon={<BusIcon weight="bold" className="w-4 h-4 shrink-0" />}
            value={criteria.modes === 'all'
              ? <CheckIcon weight="bold" className="w-3.5 h-3.5 shrink-0" aria-hidden />
              : <ProhibitIcon weight="bold" className="w-3.5 h-3.5 shrink-0" aria-hidden />}
            modified={criteria.modes !== DEFAULT_FARE_CRITERIA.modes}
          />
          <ChipSegment
            icon={<WalkingIcon level={criteria.walking} reserve={false} className="h-4" />}
            value={WALKING_SHORT_LABELS[criteria.walking]}
            modified={criteria.walking !== DEFAULT_FARE_CRITERIA.walking}
            last
          />
        </button>

        <button
          type="button"
          onClick={() => {
            haptic()
            setOpen('departure')
          }}
          aria-haspopup="dialog"
          aria-label={`Berangkat ${formatDepartureLabel(criteria.fareTime).toLowerCase()}`}
          className={clsx(
            'flex-[1.75_1_0%] min-w-fit flex flex-col items-center justify-center gap-0.5 px-3 py-2 cursor-pointer transition-colors duration-150',
            criteria.fareTime !== 'now' ? 'bg-rose-100 text-pink-800' : 'text-slate-500 hover:bg-rose-50/40'
          )}
        >
          <ClockIcon weight="bold" className="w-4 h-4 shrink-0" />
          <span className="figure text-xs font-bold whitespace-nowrap">
            { formatDepartureLabel(criteria.fareTime) }
          </span>
        </button>
      </div>

      <CriteriaSettingsSheet
        open={open === 'all'}
        criteria={criteria}
        onChange={onChange}
        onClose={() => setOpen(null)}
      />
      <DepartureSheet
        open={open === 'departure'}
        value={criteria.fareTime}
        onSelect={fareTime => onChange({ ...criteria, fareTime })}
        onClose={() => setOpen(null)}
      />
    </>
  )
}
