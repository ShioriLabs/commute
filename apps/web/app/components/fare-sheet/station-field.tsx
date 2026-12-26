import { useEffect, useRef, type KeyboardEvent } from 'react'
import clsx from 'clsx'
import type { PickableStation } from './pickable-station'
import EndpointMark from './endpoint-mark'
import { endpointRoundelLines } from './journeys'

interface Props {
  label: string
  station: PickableStation | null
  onClick: () => void
  /** Armed, the field is the search input. The next props only matter then. */
  armed?: boolean
  query?: string
  onQueryChange?: (value: string) => void
  onCancel?: () => void
  /** The list it controls. */
  listId?: string
  activeOption?: string
  onNavKey?: (event: KeyboardEvent<HTMLInputElement>) => void
  /** Leave room for two buttons on the right. */
  wide?: boolean
  /** Tags for the fold into the summary. */
  morph?: 'from' | 'to'
}

/**
 * The "Dari" or "Ke" field. Show the stop's own lines, never a ridden one. Keep the label, which is
 * its accessible name.
 */
export default function StationField({ label, station, onClick, armed = false, query = '', onQueryChange, onCancel, listId, activeOption, onNavKey, wide = false, morph }: Props) {
  // Two at most, or the card cuts the third.
  const marks = endpointRoundelLines(station, null, 2)
  const inputRef = useRef<HTMLInputElement>(null)
  // Focus on arming, not on mount.
  const buttonRef = useRef<HTMLButtonElement>(null)
  const wasArmed = useRef(armed)
  useEffect(() => {
    if (armed) inputRef.current?.focus()
    // Take focus back, or it drops to <body>.
    else if (wasArmed.current && (!document.activeElement || document.activeElement === document.body)) buttonRef.current?.focus({ preventScroll: true })
    wasArmed.current = armed
  }, [armed])

  if (armed) {
    return (
      <label className={clsx('flex items-center gap-2 w-full px-4 py-2.5 bg-stone-100/80 focus-within:bg-ground in-data-tinted-boxes:focus-within:bg-stone-100/80', wide ? 'pr-28' : 'pr-16')}>
        <span className="w-8 shrink-0 text-sm font-semibold text-slate-600">{ label }</span>
        <EndpointMark marks={marks} />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={e => onQueryChange?.(e.target.value)}
          role={listId ? 'combobox' : undefined}
          aria-controls={listId}
          aria-expanded={listId ? true : undefined}
          aria-autocomplete={listId ? 'list' : undefined}
          aria-activedescendant={activeOption}
          // Back out, never clear.
          onKeyDown={(e) => {
            if (e.key !== 'Escape') {
              onNavKey?.(e)
              return
            }
            if (!onCancel) return
            // Or the pane's listener closes the card.
            e.stopPropagation()
            onCancel()
          }}
          placeholder={station ? station.name : 'Ketik nama stasiun'}
          // Look filled when blurred, but stay armed: tapping a result blurs first.
          className={clsx(
            'flex-1 min-w-0 bg-transparent font-bold outline-none',
            station
              ? 'placeholder:text-slate-900 focus:placeholder:font-normal focus:placeholder:text-slate-500'
              : 'placeholder:font-normal placeholder:text-slate-500'
          )}
        />
      </label>
    )
  }

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      className={clsx('flex items-center gap-2 w-full text-left px-4 py-2.5 bg-stone-100/80 cursor-pointer', wide ? 'pr-28' : 'pr-16')}
    >
      {/* As wide as the longer label, so both rows line up. */}
      <span data-flip-out={morph ? '' : undefined} className="w-8 shrink-0 text-sm font-semibold text-slate-600">{ label }</span>
      {morph
        ? <span data-od-mark={morph} data-flip-out={morph === 'from' ? '' : undefined} className="flex shrink-0"><EndpointMark marks={marks} /></span>
        : <EndpointMark marks={marks} />}
      {station
        ? <b data-od-name={morph} className="truncate">{ station.name }</b>
        : <span className="text-slate-500">Pilih stasiun</span>}
    </button>
  )
}
