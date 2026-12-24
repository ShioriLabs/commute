import { useEffect, useRef, type KeyboardEvent } from 'react'
import clsx from 'clsx'
import type { PickableStation } from './pickable-station'
import EndpointMark from './endpoint-mark'
import { endpointRoundelLines } from './journeys'

interface Props {
  label: string
  station: PickableStation | null
  onClick: () => void
  /*
   * Armed, the field IS the search input, the way the map rail's EndpointRow
   * works: the search page picks the other end inline from the list below
   * rather than over a second screen. The rest of these only matter then.
   */
  armed?: boolean
  query?: string
  onQueryChange?: (value: string) => void
  onCancel?: () => void
  // Armed over a listbox (StationSearchList's `listId`): the input is its combobox.
  listId?: string
  activeOption?: string
  onNavKey?: (event: KeyboardEvent<HTMLInputElement>) => void
  // Room on the right for two straddling controls (swap and close) rather
  // than FarePanel's one.
  wide?: boolean
  // Tags for the search page's fold into the O/D summary (RouteSelector `collapse`).
  morph?: 'from' | 'to'
}

/*
 * One end of a fare query — the tappable "Dari"/"Ke" field that opens the
 * station picker. Purely presentational: the parent owns the selection, decides
 * what tapping does, and — since Dari and Ke sit in one shared card — owns the
 * rounded/bordered surface and the divider between the two fields.
 *
 * Signed with the stop's own lines, never a ridden one. There is no journey in
 * scope at an input: the answer renders below it, and this is where a rider
 * comes to CHANGE the query, so a roundel naming the line of a route they are
 * about to discard would be describing the wrong thing. The rail card can sign
 * a ride because the rail card is the summary of one.
 *
 * The label stays beside the mark rather than giving up its slot. It is the
 * button's only accessible name, and "Dari"/"Ke" is what says which end this is
 * before a station has been picked at all.
 */
export default function StationField({ label, station, onClick, armed = false, query = '', onQueryChange, onCancel, listId, activeOption, onNavKey, wide = false, morph }: Props) {
  /*
   * Two deep, where the map rail takes three: the stack grows leftward out of
   * the mark column, and this field has only its card's `px-4` to grow into
   * before the wrapper's `overflow-hidden` slices the third roundel against a
   * rounded corner — which reads as a rendering fault rather than as a deck.
   */
  const marks = endpointRoundelLines(station, null, 2)
  const inputRef = useRef<HTMLInputElement>(null)
  // On arming, not on mount: the field is mounted the whole time, and it is
  // becoming the input that should take the caret.
  const buttonRef = useRef<HTMLButtonElement>(null)
  const wasArmed = useRef(armed)
  useEffect(() => {
    if (armed) inputRef.current?.focus()
    // Disarmed with the caret still in it (a pick, Escape): unmounting the input drops focus to <body>, so the field takes it back.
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
          // Backs out rather than clearing, like the rail: an emptied field the
          // rider did not ask for reads as the app losing their work.
          onKeyDown={(e) => {
            if (e.key !== 'Escape') {
              onNavKey?.(e)
              return
            }
            if (!onCancel) return
            // Only the field backs out: the pane's window listener would close the whole card.
            e.stopPropagation()
            onCancel()
          }}
          placeholder={station ? station.name : 'Ketik nama stasiun'}
          /*
           * Armed but blurred (the rider tapped away without picking), a field
           * that holds a station reads as filled again: its name in the
           * button's weight, not as a hint. It stays armed rather than backing
           * out on blur, because tapping a result row blurs first, and swapping
           * the list out then would drop the very tap that picks.
           */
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
      {/*
        * A fixed width, not an intrinsic one: "Dari" is wider than "Ke", so
        * letting each label size itself started the two rows' marks and names on
        * different x and left the card looking ragged down its left edge. Sized
        * to the longer of the two, which is what the column has to hold anyway.
        */}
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
