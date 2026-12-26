import clsx from 'clsx'
import { type CSSProperties } from 'react'
import { getForegroundColor } from 'utils/colors'
import { formatClock } from 'utils/format'
import { CHIP_ROW_MAX, type LegOption } from './leg-departures'

const minutesOf = (gapS: number) => Math.round(gapS / 60)

/** The change between two trains. Tight means little time beyond the engine's allowance. */
export function ConnectionNote({ gapS, tight }: { gapS: number, tight: boolean }) {
  return (
    <span className={clsx('figure text-xs', tight ? 'text-amber-700 font-bold' : 'text-slate-600')}>
      {tight ? `${minutesOf(gapS)} mnt · mepet` : `${minutesOf(gapS)} mnt`}
    </span>
  )
}

/**
 * What a departure leads to: the change's length, or the arrival on the last leg. Name only a tight
 * change.
 */
export function optionNote(option: LegOption): { text: string, tight: boolean } {
  if (option.blocked === 'MISSED') return { text: 'tak terkejar', tight: false }
  if (option.blocked === 'NO_ONWARD') return { text: 'tak tersambung', tight: false }
  if (option.gapToNextS === null) return { text: `tiba ${formatClock(option.departure.arrivalAt)}`, tight: false }
  const minutes = minutesOf(option.gapToNextS)
  return { text: option.tight ? `mepet ${minutes} mnt` : `transit ${minutes} mnt`, tight: option.tight }
}

/** The chosen train takes the line's colour, the rest stay plain. */
function toneOf(selected: boolean, color: string): { className: string, style?: CSSProperties } {
  if (!selected) return { className: 'bg-stone-100 text-slate-900' }
  const onLight = getForegroundColor(color) === 'LIGHT'
  return { className: onLight ? 'text-white' : 'text-ink', style: { backgroundColor: color } }
}

/**
 * The trains on one leg: chips up to CHIP_ROW_MAX, then a ladder. Keep unreachable ones, disabled
 * and with a reason.
 */
export default function DeparturePicker({ options, color, onPick }: {
  options: LegOption[]
  color: string
  onPick: (tripId: string) => void
}) {
  if (options.length < 2) return null

  if (options.length > CHIP_ROW_MAX) {
    return (
      <ul className="w-full flex flex-col gap-px overflow-hidden rounded-xl">
        {options.map((option) => {
          const tone = toneOf(option.selected, color)
          const note = optionNote(option)
          return (
            <li key={option.departure.tripId}>
              <button
                type="button"
                disabled={option.blocked !== null}
                aria-pressed={option.selected}
                onClick={() => onPick(option.departure.tripId)}
                className={clsx(
                  'w-full grid grid-cols-[3.25rem_1fr] items-baseline gap-2 px-3 py-2 text-left',
                  tone.className,
                  option.blocked === null ? 'cursor-pointer' : 'cursor-default opacity-50'
                )}
                style={tone.style}
              >
                <b className={clsx('figure text-base tabular-nums', option.blocked !== null && 'line-through')}>{ formatClock(option.departure.departureAt) }</b>
                <span className={clsx('figure text-xs truncate', option.selected ? 'opacity-80' : 'text-slate-600', note.tight && !option.selected && 'text-amber-700 font-bold')}>{ note.text }</span>
              </button>
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <ul className="flex gap-1.5 overflow-x-auto max-w-full pb-0.5">
      {options.map((option) => {
        const tone = toneOf(option.selected, color)
        const note = optionNote(option)
        return (
          <li key={option.departure.tripId} className="shrink-0">
            <button
              type="button"
              disabled={option.blocked !== null}
              aria-pressed={option.selected}
              onClick={() => onPick(option.departure.tripId)}
              className={clsx(
                'flex flex-col items-start gap-0.5 rounded-xl px-3 py-2 text-left',
                tone.className,
                option.blocked === null ? 'cursor-pointer' : 'cursor-default opacity-50'
              )}
              style={tone.style}
            >
              <b className={clsx('figure text-base leading-none tabular-nums', option.blocked !== null && 'line-through')}>{ formatClock(option.departure.departureAt) }</b>
              <span className={clsx('figure text-[11px] leading-none whitespace-nowrap', option.selected ? 'opacity-80' : 'text-slate-600', note.tight && !option.selected && 'text-amber-700 font-bold')}>
                { note.text }
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
