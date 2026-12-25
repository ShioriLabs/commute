import type { ReactNode } from 'react'
import clsx from 'clsx'
import { haptic } from 'utils/haptics'
import { WALKING_PREFERENCES, type FareCriteria } from 'utils/fare-criteria'
import CriteriaSheetShell from './criteria-sheet-shell'
import WalkingIcon from './walking-icon'
import {
  MODES_DESCRIPTIONS,
  MODES_LABELS,
  OFFERED_PAYMENT_METHODS,
  PAYMENT_METHOD_DESCRIPTIONS,
  PAYMENT_METHOD_SHORT_LABELS,
  WALKING_DESCRIPTIONS,
  WALKING_LABELS
} from './labels'

interface Props {
  open: boolean
  criteria: FareCriteria
  onChange: (criteria: FareCriteria) => void
  onClose: () => void
}

function Section({ title, hint, children }: { title: string, hint?: string, children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-slate-600">{ title }</h3>
      { children }
      {hint && <p className="px-1 text-xs text-slate-600">{ hint }</p>}
    </section>
  )
}

function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string
  options: Array<{ value: T, label: string }>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex p-1 gap-1 rounded-xl bg-stone-100">
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={clsx(
            'flex-1 min-w-0 rounded-lg px-2 py-2 text-sm font-bold cursor-pointer transition-colors duration-150',
            option.value === value ? 'bg-raised text-pink-700 shadow-sm' : 'text-slate-600'
          )}
        >
          { option.label }
        </button>
      ))}
    </div>
  )
}

/*
 * Every standing criterion in one sheet. Changes apply as they are tapped; the
 * descriptions are why these are not inline toggles on the bar.
 */
export default function CriteriaSettingsSheet({ open, criteria, onChange, onClose }: Props) {
  const set = (next: Partial<FareCriteria>) => {
    haptic()
    onChange({ ...criteria, ...next })
  }

  return (
    <CriteriaSheetShell open={open} title="Pengaturan" onClose={onClose}>
      <div className="px-6 pb-8 max-w-3xl mx-auto flex flex-col gap-5">
        <Section title="Pembayaran" hint={PAYMENT_METHOD_DESCRIPTIONS[criteria.paymentMethod]}>
          <Segmented
            label="Pembayaran"
            value={criteria.paymentMethod}
            onChange={paymentMethod => set({ paymentMethod })}
            options={OFFERED_PAYMENT_METHODS.map(method => ({ value: method, label: PAYMENT_METHOD_SHORT_LABELS[method] }))}
          />
        </Section>
        <Section title="Jalur" hint={MODES_DESCRIPTIONS[criteria.modes]}>
          <Segmented
            label="Jalur"
            value={criteria.modes}
            onChange={modes => set({ modes })}
            options={(['all', 'rail'] as const).map(mode => ({ value: mode, label: MODES_LABELS[mode] }))}
          />
        </Section>
        <Section title="Kecepatan jalan">
          <div role="radiogroup" aria-label="Kecepatan jalan" className="grid grid-cols-2 gap-2">
            {WALKING_PREFERENCES.map((walking) => {
              const selected = walking === criteria.walking
              return (
                <button
                  key={walking}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => set({ walking })}
                  className={clsx(
                    'rounded-xl p-3 flex flex-col gap-1.5 text-left cursor-pointer transition-colors duration-150',
                    selected ? 'bg-rose-50 ring-2 ring-brand' : 'bg-stone-100'
                  )}
                >
                  <WalkingIcon level={walking} reserve={false} className="h-6 text-slate-600" />
                  <span className={clsx('text-sm font-bold', selected && 'text-pink-700')}>{ WALKING_LABELS[walking] }</span>
                  <span className="text-xs text-slate-600">{ WALKING_DESCRIPTIONS[walking] }</span>
                </button>
              )
            })}
          </div>
        </Section>
      </div>
    </CriteriaSheetShell>
  )
}
