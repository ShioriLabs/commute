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
  /** Its lines already resolved by useSearchables. */
  searchable: Searchable
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void
  /** For highlighting. */
  query?: string
  /** For the staggered entrance. */
  index?: number
  /** Stations only. The toggle reads the id off the button, so one callback serves all. */
  saved?: boolean
  onToggleSave?: (e: MouseEvent<HTMLButtonElement>) => void
  /** Fill the armed end instead of navigating. Reads the id off the button. */
  onPick?: (e: MouseEvent<HTMLButtonElement>) => void
  /** Stations only. Opens "Dari Sini" and "Ke Sini"; the choice is in `data-end`. */
  onOtw?: (e: MouseEvent<HTMLButtonElement>) => void
  otwOpen?: boolean
  onOtwChoose?: (e: MouseEvent<HTMLButtonElement>) => void
}

/** Memoized, or every result re-renders per keystroke. */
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

  // A LINE has one line, the others a list.
  const lineBody = searchable.type === 'LINE' ? searchable.line : undefined
  const lines = searchable.type === 'LINE' ? [] : searchable.lines
  const stationId = searchable.type === 'STATION' ? searchable.data?.['station-id'] : undefined

  // Under the name; a hub can have many.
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
                    {/* From the line; a hub has no operator. */}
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

  // Every row animates; the list is short. The box draws the dividers.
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
                // On phones, take the sheet's entry, so back lands on the feed.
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

/** The box around every search list. */
export const SEARCH_BOX = 'rounded-xl border-2 border-stone-200/40 bg-stone-100/80 divide-y divide-stone-200/70 overflow-hidden'
