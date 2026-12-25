import type { Searchable } from '@commute/schemas'
import { memo, useMemo, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { NavigationArrowIcon, PushPinIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { LIST_STAGGER, staggerDelay } from 'utils/stagger'
import HighlightMatch from '~/components/highlight-match'
import LineRoundel from '~/components/line-roundel'
import { roundelList } from '~/components/station-roundels'
import { sortMixedLinesForDisplay } from '~/utils/lines'
import { usePane } from '~/components/desktop-pane'

interface Props {
  // The resolved union: useSearchables swaps each entry's line keys for the
  // lines themselves before anything renders.
  searchable: Searchable
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void
  // Query text to highlight inside the title (substring hits only; pure-fuzzy
  // matches render plain).
  query?: string
  // Position in the result list, drives the staggered entrance delay.
  index?: number
  /*
   * Pin state, for STATION rows only: saved-stations holds station ids, so a
   * hub or a line has nothing to pin. The toggle reads the id back off the
   * button's dataset (like onClick does off the link) so one stable callback
   * serves every row and memo() still bails out per keystroke.
   */
  saved?: boolean
  onToggleSave?: (e: MouseEvent<HTMLButtonElement>) => void
  /*
   * Route picking: the row body becomes a button that fills the armed end of
   * the Dari/Ke selector instead of navigating. Reads the id off the dataset,
   * like onClick, so one stable callback serves every row.
   */
  onPick?: (e: MouseEvent<HTMLButtonElement>) => void
  /*
   * The OTW pill, STATION rows only (a hub or a line cannot be a fare end).
   * Tapping it opens the row onto "Dari Sini" / "Ke Sini"; the choice arrives
   * through onOtwChoose with `data-end` on the button.
   */
  onOtw?: (e: MouseEvent<HTMLButtonElement>) => void
  otwOpen?: boolean
  onOtwChoose?: (e: MouseEvent<HTMLButtonElement>) => void
}

// Memoized: rendered from the deferred filter pass, so the urgent keystroke
// render must bail out here — otherwise every result re-renders per keystroke
// and blocks the input.
export default memo(function SearchableItem({
  searchable,
  onClick,
  query,
  index = 0,
  saved = false,
  onToggleSave,
  onPick,
  onOtw,
  otwOpen = false,
  onOtwChoose
}: Props) {
  const pane = usePane()
  const dataset = useMemo(() => {
    if (!searchable.data) return {}
    return Object.fromEntries(
      Object.entries(searchable.data).map(([key, value]) => [`data-${key}`, value.toString()])
    )
  }, [searchable.data])

  // Narrowing proves the shape: a LINE carries exactly one line, a station or
  // hub carries a list. Neither can be read as the other.
  const lineBody = searchable.type === 'LINE' ? searchable.line : undefined
  const lines = searchable.type === 'LINE' ? [] : searchable.lines
  const stationId = searchable.type === 'STATION' ? searchable.data?.['station-id'] : undefined

  // Marks sit under the name rather than beside it: a hub can carry a dozen lines.
  const marks = lineBody ? [lineBody] : sortMixedLinesForDisplay(lines)
  const content = (
    <span className="flex flex-col gap-1 min-w-0">
      <span className="font-bold leading-tight">
        <HighlightMatch text={searchable.title} query={query} />
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {marks.length > 0
          ? (
              <ul className={roundelList(marks.length, 'SM').list}>
                {marks.map((line, index) => (
                  <li key={line.lineCode} {...roundelList(marks.length, 'SM').item(index)}>
                    {/* Read off the line itself, not the entry: a hub spans operators and carries none. */}
                    <LineRoundel size="SM" code={line.lineCode} color={line.colorCode} operator={line.operator} />
                    <span className="sr-only">{line.name}</span>
                  </li>
                ))}
              </ul>
            )
          : null}
        {searchable.subtitle ? <span className="text-xs font-semibold text-slate-600">{searchable.subtitle}</span> : null}
      </span>
    </span>
  )

  // Unlike the fare picker, every row animates — this list is short enough that
  // rows past the cap sharing the maximum delay reads fine.
  // Rows sit in a stone box (SEARCH_BOX), which draws the dividers.
  return (
    <li
      className="search-result-enter ps-4 pe-2"
      style={{ animationDelay: staggerDelay(index, LIST_STAGGER) }}
    >
      <div className="flex items-center">
        {onPick
          ? (
              <button
                type="button"
                className="flex flex-1 min-w-0 items-center py-2.5 min-h-14 text-left cursor-pointer"
                onClick={onPick}
                {...dataset}
              >
                {content}
              </button>
            )
          : (
              <Link
                to={searchable.to}
                className="flex flex-1 min-w-0 items-center py-2.5 min-h-14"
                onClick={onClick}
                // On phone the station takes the sheet's entry, so back lands on the feed; desktop's pane stays to come back to.
                replace={!pane}
                {...dataset}
              >
                {content}
              </Link>
            )}
        {stationId && onOtw
          ? (
              <button
                type="button"
                onClick={onOtw}
                data-station-id={stationId}
                aria-expanded={otwOpen}
                aria-label={`OTW dari atau ke ${searchable.title}`}
                className={clsx(
                  'shrink-0 w-11 h-11 rounded-full flex items-center justify-center cursor-pointer transition-colors duration-150 ease',
                  otwOpen ? 'text-brand' : 'text-slate-500 hover:text-slate-600'
                )}
              >
                <NavigationArrowIcon weight={otwOpen ? 'fill' : 'bold'} mirrored className="w-6 h-6" />
              </button>
            )
          : null}
        {stationId && onToggleSave
          ? (
              <button
                type="button"
                onClick={onToggleSave}
                data-station-id={stationId}
                aria-pressed={saved}
                aria-label={saved ? `Hapus ${searchable.title} dari simpanan` : `Simpan ${searchable.title}`}
                className={clsx(
                  'shrink-0 w-11 h-11 rounded-full flex items-center justify-center cursor-pointer transition-colors duration-150 ease',
                  saved ? 'text-brand' : 'text-slate-500 hover:text-slate-600'
                )}
              >
                <PushPinIcon weight={saved ? 'fill' : 'bold'} className="w-6 h-6" />
              </button>
            )
          : null}
      </div>
      {stationId && otwOpen && onOtwChoose
        ? (
            <div className="search-result-enter flex gap-2 pe-2 pb-3">
              <button
                type="button"
                onClick={onOtwChoose}
                data-station-id={stationId}
                data-end="origin"
                className="flex-1 py-2.5 rounded-xl bg-paper border-2 border-stone-200/60 font-bold cursor-pointer"
              >
                Dari Sini
              </button>
              <button
                type="button"
                onClick={onOtwChoose}
                data-station-id={stationId}
                data-end="destination"
                className="flex-1 py-2.5 rounded-xl bg-paper border-2 border-stone-200/60 font-bold cursor-pointer"
              >
                Ke Sini
              </button>
            </div>
          )
        : null}
    </li>
  )
})

// The stone box every search list sits in.
export const SEARCH_BOX = 'rounded-xl border-2 border-stone-200/40 bg-stone-100/80 divide-y divide-stone-200/70 overflow-hidden'
