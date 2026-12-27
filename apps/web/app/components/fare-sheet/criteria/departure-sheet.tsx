import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { haptic } from 'utils/haptics'
import {
  composeDeparture,
  departureDays,
  formatDepartureDay,
  isSameLocalDay,
  minutesFor,
  nextHalfHour,
  quantiseToSlot,
  shiftBySlot,
  stepOf,
  type TimeMode
} from 'utils/departure-time'
import { LEAVE_NOW, type FareCriteria } from 'utils/fare-criteria'
import CriteriaSheetShell from './criteria-sheet-shell'
import Segmented from './segmented'
import TimeWheels, { PILL } from './time-wheels'

interface Props {
  open: boolean
  /** `'now'` or an ISO instant. */
  value: string
  mode: TimeMode
  onSelect: (time: Pick<FareCriteria, 'fareTime' | 'timeMode'>) => void
  onClose: () => void
}

const MODES: Array<{ value: TimeMode, label: string }> = [
  { value: 'depart', label: 'Berangkat' },
  { value: 'arrive', label: 'Tiba' }
]

/** Pick when to leave or when to be there. Nothing is sent until the button. */
export default function DepartureSheet({ open, value, mode: chosenMode, onSelect, onClose }: Props) {
  /** Rebuild on each opening; "today" goes stale. */
  const days = useMemo(() => departureDays(), [open])

  const [draft, setDraft] = useState<Date>(() => quantiseToSlot(new Date()))
  const [mode, setMode] = useState<TimeMode>(chosenMode)
  const step = stepOf(mode)
  const minutes = minutesFor(mode)
  const word = mode === 'arrive' ? 'tiba' : 'berangkat'

  // Reset on opening, so a cancelled edit is gone. `'now'` starts at the current slot.
  useEffect(() => {
    if (!open) return
    setMode(chosenMode)
    setDraft(quantiseToSlot(value === 'now' ? new Date() : new Date(value), stepOf(chosenMode)))
  }, [open, value, chosenMode])

  /** Keep a time the rider set. "Now" is no deadline, so start ahead of it. */
  const switchMode = (next: TimeMode) => {
    if (next === mode) return
    haptic()
    setMode(next)
    const slotted = quantiseToSlot(draft, stepOf(next))
    setDraft(next === 'arrive' && slotted <= new Date() ? nextHalfHour() : slotted)
  }

  const dayIndex = Math.max(0, days.findIndex(day => isSameLocalDay(day, draft)))

  const setDay = (index: number) =>
    setDraft(composeDeparture(days[index]!, draft.getHours(), draft.getMinutes()))
  const setHour = (hour: number) =>
    setDraft(composeDeparture(draft, hour, draft.getMinutes()))
  const setMinute = (minute: number) =>
    setDraft(composeDeparture(draft, draft.getHours(), minute))

  const nudge = (slots: number) => {
    haptic()
    setDraft(shiftBySlot(draft.toISOString(), slots, new Date(), step))
  }

  const commit = () => {
    haptic()
    onSelect({ fareTime: draft.toISOString(), timeMode: mode })
    onClose()
  }

  const useNow = () => {
    haptic()
    onSelect(LEAVE_NOW)
    onClose()
  }

  return (
    <CriteriaSheetShell open={open} title={`Kapan ${word}`} onClose={onClose}>
      <div className="px-4 pb-6 max-w-3xl mx-auto flex flex-col gap-3">
        <Segmented label="Waktu yang dipilih" options={MODES} value={mode} onChange={switchMode} />

        {/* A few days, all visible. */}
        <div role="radiogroup" aria-label={`Tanggal ${word}`} className="-mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar">
          {days.map((day, index) => (
            <button
              key={day.toISOString()}
              type="button"
              role="radio"
              aria-checked={index === dayIndex}
              onClick={() => {
                haptic()
                setDay(index)
              }}
              className={clsx(
                'shrink-0 rounded-full px-4 py-2 text-sm font-bold cursor-pointer transition-colors duration-150',
                index === dayIndex ? 'bg-brand text-white' : 'bg-stone-100 text-slate-600'
              )}
            >
              { formatDepartureDay(day) }
            </button>
          ))}
        </div>

        <TimeWheels hour={draft.getHours()} minute={draft.getMinutes()} minutes={minutes} word={word} onHour={setHour} onMinute={setMinute} />

        {/* Whole slots; less would change only the label. */}
        <div className="flex gap-2">
          <button type="button" onClick={() => nudge(-1)} className={PILL}>
            {`−${step} mnt`}
          </button>
          {mode === 'depart'
            ? (
                <button type="button" onClick={useNow} className={clsx(PILL, 'bg-rose-50! text-pink-700!')}>
                  Sekarang
                </button>
              )
            : null}
          <button type="button" onClick={() => nudge(1)} className={PILL}>
            {`+${step} mnt`}
          </button>
          <button type="button" onClick={() => nudge(60 / step)} className={PILL}>
            +1 jam
          </button>
        </div>

        <button
          type="button"
          onClick={commit}
          className="mt-1 w-full rounded-full bg-brand text-white font-bold py-3.5 cursor-pointer"
        >
          Atur
        </button>
      </div>
    </CriteriaSheetShell>
  )
}
