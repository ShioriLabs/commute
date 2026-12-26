import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { haptic } from 'utils/haptics'
import {
  composeDeparture,
  DEPARTURE_HOURS,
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

/** Height of a wheel step. Must match ROW_CLASS. */
const ROW_H = 44
const ROW_CLASS = 'h-11'
/** Rows on each side of the selected one. */
const PADDING_ROWS = 2
const PILL = 'flex-1 min-w-0 rounded-full bg-stone-100 py-2 text-sm font-semibold text-slate-600 whitespace-nowrap cursor-pointer'
/** Ignore further wheel events this long; a trackpad flick sends dozens. */
const WHEEL_COOLDOWN_MS = 120
/** Movement before a press becomes a drag. At 0, clicks get lost. */
const DRAG_THRESHOLD_PX = 3

/**
 * One wheel column, on native scroll-snap. Use spacers, not padding, or the end rows can't reach
 * the centre.
 */
function WheelColumn<T>({ items, selected, onSettle, render, label, wide }: {
  items: T[]
  selected: number
  onSettle: (index: number) => void
  render: (item: T, isSelected: boolean) => React.ReactNode
  label: string
  wide?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  // Ignore our own scrolling, or two columns settle forever.
  const programmatic = useRef(false)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ startY: number, startTop: number, moved: boolean } | null>(null)

  /** For aria-activedescendant. Slugged, since an id can't hold spaces. */
  const rowId = (index: number) => `wheel-${label.replace(/\s+/g, '-').toLowerCase()}-${index}`

  const clampIndex = (index: number) => Math.max(0, Math.min(items.length - 1, index))

  const settleTo = (index: number) => {
    const clamped = clampIndex(index)
    if (clamped === selected) return
    haptic()
    onSettle(clamped)
  }

  useEffect(() => {
    const node = ref.current
    if (!node) return
    const target = selected * ROW_H
    if (Math.abs(node.scrollTop - target) < 1) return
    programmatic.current = true
    node.scrollTo({ top: target, behavior: 'auto' })
    // One frame is enough; scrollTo lands at once.
    requestAnimationFrame(() => {
      programmatic.current = false
    })
  }, [selected])

  // One notch, one row, by direction only. Native listener, since React's is passive.
  useEffect(() => {
    const node = ref.current
    if (!node) return
    let cooling = false
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < 1) return
      event.preventDefault()
      if (cooling) return
      cooling = true
      window.setTimeout(() => {
        cooling = false
      }, WHEEL_COOLDOWN_MS)
      settleTo(selected + (event.deltaY > 0 ? 1 : -1))
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  })

  const handleSettle = () => {
    const node = ref.current
    // Nothing is chosen until the drag ends.
    if (!node || programmatic.current || drag.current) return
    settleTo(Math.round(node.scrollTop / ROW_H))
  }

  /** Drag to spin, by pointer events. Snap is off meanwhile, or the column judders. */
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const node = ref.current
    if (!node || event.button !== 0) return
    // Capture only once dragging, or row clicks go to the column.
    drag.current = { startY: event.clientY, startTop: node.scrollTop, moved: false }
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const node = ref.current
    const state = drag.current
    if (!node || !state) return
    const dy = event.clientY - state.startY
    if (!state.moved) {
      // Still a click.
      if (Math.abs(dy) <= DRAG_THRESHOLD_PX) return
      state.moved = true
      node.setPointerCapture(event.pointerId)
      setDragging(true)
    }
    node.scrollTop = state.startTop - dy
  }

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const node = ref.current
    const state = drag.current
    if (!node || !state) return
    if (node.hasPointerCapture(event.pointerId)) node.releasePointerCapture(event.pointerId)
    drag.current = null
    setDragging(false)
    // A click; the row handles it.
    if (state.moved) settleTo(Math.round(node.scrollTop / ROW_H))
  }

  /** Arrows, Home and End. */
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step !== 0) {
      event.preventDefault()
      settleTo(selected + step)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      settleTo(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      settleTo(items.length - 1)
    }
  }

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label={label}
      aria-activedescendant={rowId(selected)}
      tabIndex={0}
      onScrollEnd={handleSettle}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      className={clsx(
        'relative overflow-y-auto no-scrollbar overscroll-contain touch-pan-y rounded-lg',
        // Focus-visible only; a ring on click looks like a selection.
        'focus:outline-none focus-visible:outline-2 focus-visible:outline-brand/60',
        // No snap mid-drag.
        dragging ? 'cursor-grabbing select-none' : 'snap-y snap-mandatory cursor-grab',
        wide ? 'flex-1 min-w-0' : 'w-16 shrink-0'
      )}
      style={{ height: ROW_H * (PADDING_ROWS * 2 + 1) }}
    >
      <div style={{ height: ROW_H * PADDING_ROWS }} aria-hidden />
      {items.map((item, index) => {
        const isSelected = index === selected
        return (
          <div
            key={index}
            id={rowId(index)}
            role="option"
            aria-selected={isSelected}
            onClick={() => settleTo(index)}
            className={clsx(
              ROW_CLASS,
              'snap-center flex items-center justify-center cursor-pointer transition-colors duration-150',
              // The parent draws the frame.
              isSelected ? 'text-slate-900 font-bold' : 'text-slate-500'
            )}
          >
            { render(item, isSelected) }
          </div>
        )
      })}
      <div style={{ height: ROW_H * PADDING_ROWS }} aria-hidden />
    </div>
  )
}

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
  const hourIndex = draft.getHours()
  const minuteIndex = Math.max(0, minutes.indexOf(draft.getMinutes()))

  const setDay = (index: number) =>
    setDraft(composeDeparture(days[index]!, draft.getHours(), draft.getMinutes()))
  const setHour = (index: number) =>
    setDraft(composeDeparture(draft, DEPARTURE_HOURS[index]!, draft.getMinutes()))
  const setMinute = (index: number) =>
    setDraft(composeDeparture(draft, draft.getHours(), minutes[index]!))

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

        {/* One band behind both columns. */}
        <div className="relative rounded-xl bg-stone-100 py-1 flex justify-center">
          <div
            aria-hidden
            className="absolute inset-x-3 top-1/2 -translate-y-1/2 rounded-lg bg-raised pointer-events-none"
            style={{ height: ROW_H }}
          />
          <div className="relative flex items-center gap-8 figure text-lg">
            <WheelColumn
              items={DEPARTURE_HOURS}
              selected={hourIndex}
              onSettle={setHour}
              label={`Jam ${word}`}
              render={hour => <span className="tabular-nums">{ String(hour).padStart(2, '0') }</span>}
            />
            <WheelColumn
              items={minutes}
              selected={minuteIndex}
              onSettle={setMinute}
              label={`Menit ${word}`}
              render={minute => <span className="tabular-nums">{ String(minute).padStart(2, '0') }</span>}
            />
          </div>
        </div>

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
