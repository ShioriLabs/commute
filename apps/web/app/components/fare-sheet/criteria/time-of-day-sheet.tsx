import { useEffect, useState } from 'react'
import { minutesFor, stepOf } from 'utils/departure-time'
import { haptic } from 'utils/haptics'
import CriteriaSheetShell from './criteria-sheet-shell'
import TimeWheels, { PILL } from './time-wheels'

const DAY = 24 * 60
const STEP = stepOf('arrive')

/** Pick a time that repeats every day, as a minute of the day. Nothing changes until the button. */
export default function TimeOfDaySheet({ open, title, word, value, onSelect, onClose }: {
  open: boolean
  title: string
  /** Names the wheels, e.g. "Jam masuk". */
  word: string
  value: number
  onSelect: (value: number) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState(value)
  const minute = draft % 60

  // Reset on opening, so a cancelled edit is gone.
  useEffect(() => {
    if (open) setDraft(value - value % STEP)
  }, [open, value])

  const nudge = (minutes: number) => {
    haptic()
    setDraft((draft + minutes + DAY) % DAY)
  }

  return (
    <CriteriaSheetShell open={open} title={title} onClose={onClose}>
      <div className="px-4 pb-6 max-w-3xl mx-auto flex flex-col gap-3">
        <TimeWheels
          hour={Math.floor(draft / 60)}
          minute={minute}
          minutes={minutesFor('arrive')}
          word={word}
          onHour={hour => setDraft(hour * 60 + minute)}
          onMinute={next => setDraft(draft - minute + next)}
        />
        <div className="flex gap-2">
          <button type="button" onClick={() => nudge(-STEP)} className={PILL}>{`−${STEP} mnt`}</button>
          <button type="button" onClick={() => nudge(STEP)} className={PILL}>{`+${STEP} mnt`}</button>
          <button type="button" onClick={() => nudge(60)} className={PILL}>+1 jam</button>
        </div>
        <button
          type="button"
          onClick={() => {
            haptic()
            onSelect(draft)
            onClose()
          }}
          className="mt-1 w-full rounded-full bg-brand text-white font-bold py-3.5 cursor-pointer"
        >
          Atur
        </button>
      </div>
    </CriteriaSheetShell>
  )
}
