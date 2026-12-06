import { useMemo, useState } from 'react'
import clsx from 'clsx'
import type { ReactNode } from 'react'
import {
  BusIcon,
  CaretRightIcon,
  CheckIcon,
  ClockIcon,
  CreditCardIcon,
  ProhibitIcon
} from '@phosphor-icons/react'
import { haptic } from 'utils/haptics'
import { formatDepartureLabel } from 'utils/departure-time'
import { DEFAULT_FARE_CRITERIA, WALKING_PREFERENCES, type FareCriteria } from 'utils/fare-criteria'
import CriterionListSheet from './criterion-list-sheet'
import CriterionSheet, { type CriterionOption } from './criterion-sheet'
import DepartureSheet from './departure-sheet'
import WalkingIcon from './walking-icon'
import {
  MODES_DESCRIPTIONS,
  MODES_LABELS,
  OFFERED_PAYMENT_METHODS,
  PAYMENT_METHOD_DESCRIPTIONS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_SHORT_LABELS,
  WALKING_DESCRIPTIONS,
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

// 'all' is the list sheet itself; the rest are the individual sheets it opens.
// One union rather than several pieces of state, so the parent closing as a
// child opens is a single transition and two can never both be open.
//
// 'departure' is reachable from the row directly rather than through the list:
// it is not one of the standing settings, so it does not appear in 'all'.
type OpenCriterion = 'all' | 'departure' | 'payment' | 'modes' | 'walking' | null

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

  const paymentOptions = useMemo<CriterionOption<FareCriteria['paymentMethod']>[]>(
    () => OFFERED_PAYMENT_METHODS.map(method => ({
      value: method,
      label: PAYMENT_METHOD_LABELS[method],
      description: PAYMENT_METHOD_DESCRIPTIONS[method]
    })),
    []
  )

  const modesOptions = useMemo<CriterionOption<FareCriteria['modes']>[]>(
    () => (['all', 'rail'] as const).map(mode => ({
      value: mode,
      label: MODES_LABELS[mode],
      description: MODES_DESCRIPTIONS[mode]
    })),
    []
  )

  const walkingOptions = useMemo<CriterionOption<FareCriteria['walking']>[]>(
    () => WALKING_PREFERENCES.map(preference => ({
      value: preference,
      label: WALKING_LABELS[preference],
      description: WALKING_DESCRIPTIONS[preference],
      icon: <WalkingIcon level={preference} className="h-7 w-10 justify-end text-slate-600" />
    })),
    []
  )

  /*
   * One row of the settings sheet: what the setting is, what it is set to.
   *
   * The same two-line shape the chips used to carry, unrolled into a list —
   * which is what buys the descriptions room. WALKING_DESCRIPTIONS.SLOWEST is a
   * full sentence about when to pick it, and there was nowhere to put it on a
   * 120px chip.
   */
  const row = (
    key: Exclude<OpenCriterion, null>,
    label: string,
    value: string,
    modified: boolean
  ) => (
    <button
      key={key}
      type="button"
      onClick={() => {
        haptic()
        setOpen(key)
      }}
      aria-haspopup="dialog"
      className="px-8 py-3 flex items-center gap-3 w-full text-left cursor-pointer hover:bg-rose-50/60"
    >
      <span className="flex flex-col flex-1 min-w-0">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">{ label }</span>
        <b className={clsx('text-lg truncate', modified ? 'text-pink-800' : 'text-slate-900')}>{ value }</b>
      </span>
      <CaretRightIcon weight="bold" className="w-4 h-4 shrink-0 text-slate-400" />
    </button>
  )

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

      {/*
        * The four criteria as one list.
        *
        * Its own Dialog rather than a nested one: tapping a row swaps `open` to
        * that criterion, so the parent closes as the child opens and only ever
        * one sheet is mounted open at a time. Closing the child returns to
        * `null`, not to the parent — a rider who has just set the thing they
        * came for is done, and bouncing them back up a level to dismiss a
        * second sheet is a tax on the common path.
        */}
      <CriterionListSheet
        open={open === 'all'}
        onClose={() => setOpen(null)}
      >
        {row(
          'payment',
          'Pembayaran',
          PAYMENT_METHOD_LABELS[criteria.paymentMethod],
          criteria.paymentMethod !== DEFAULT_FARE_CRITERIA.paymentMethod
        )}
        {row(
          'modes',
          'Jalur',
          MODES_LABELS[criteria.modes],
          criteria.modes !== DEFAULT_FARE_CRITERIA.modes
        )}
        {row(
          'walking',
          'Jalan kaki',
          WALKING_LABELS[criteria.walking],
          criteria.walking !== DEFAULT_FARE_CRITERIA.walking
        )}
      </CriterionListSheet>

      <CriterionSheet
        open={open === 'payment'}
        title="Pembayaran"
        options={paymentOptions}
        selected={criteria.paymentMethod}
        onSelect={paymentMethod => onChange({ ...criteria, paymentMethod })}
        onClose={() => setOpen(null)}
      />
      <DepartureSheet
        open={open === 'departure'}
        value={criteria.fareTime}
        onSelect={fareTime => onChange({ ...criteria, fareTime })}
        onClose={() => setOpen(null)}
      />
      <CriterionSheet
        open={open === 'modes'}
        title="Jalur"
        options={modesOptions}
        selected={criteria.modes}
        onSelect={modes => onChange({ ...criteria, modes })}
        onClose={() => setOpen(null)}
      />
      <CriterionSheet
        open={open === 'walking'}
        title="Kecepatan jalan"
        options={walkingOptions}
        selected={criteria.walking}
        onSelect={walking => onChange({ ...criteria, walking })}
        onClose={() => setOpen(null)}
      />
    </>
  )
}
