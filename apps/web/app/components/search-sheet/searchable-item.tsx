import type { Searchable } from '@commute/schemas'
import { memo, useMemo, type MouseEvent } from 'react'
import { Link } from 'react-router'
import { NavigationArrowIcon, PushPinIcon, XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { LIST_STAGGER, staggerDelay } from 'utils/stagger'
import HighlightMatch from '~/components/highlight-match'
import LineRoundel from '~/components/line-roundel'
import { OTW_CHOICE } from '~/components/station-actions'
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

const RAISED = 'inset-ring-1 inset-ring-edge/10 shadow-sm'

const SLIDE = 'flex items-center motion-reduce:transition-none!'
const EASE = 'var(--ease-ios-spring)'
const LEAVING = { transition: `translate 200ms ${EASE}, opacity 100ms ${EASE} 50ms` }
const ARRIVING = { transition: `translate 200ms ${EASE}, opacity 130ms ${EASE}` }

/** Fades the name out where the open choices cover it. */
const NAME_MASK = 'mask-no-repeat mask-[linear-gradient(to_right,#000_calc(100%-1.5rem),transparent)] transition-[mask-size] duration-200 ease-ios-spring motion-reduce:transition-none'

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

  const canOtw = !!stationId && !!onOtw && !!onOtwChoose

  // Under the name; a hub can have many.
  const marks = lineBody ? [lineBody] : sortMixedLinesForDisplay(lines)
  const content = (
    <span
      className={clsx(
        'flex flex-1 flex-col gap-1 min-w-0',
        canOtw && NAME_MASK,
        canOtw && (otwOpen ? 'mask-size-[calc(100%-7.75rem)_100%]' : 'mask-size-[calc(100%+1.5rem)_100%]')
      )}
    >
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
        {stationId && (canOtw || onToggleSave)
          ? (
              // The swap from StationActions, only faster. Clipped to the row's height.
              <div className="relative shrink-0 self-stretch overflow-y-clip">
                <div
                  className={clsx(SLIDE, 'h-full', otwOpen && '-translate-y-full opacity-0')}
                  style={otwOpen ? LEAVING : ARRIVING}
                  inert={otwOpen}
                >
                  {canOtw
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
                  {onToggleSave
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
                {canOtw
                  ? (
                      <div
                        data-connected=""
                        className={clsx(SLIDE, 'absolute inset-y-0 end-1 w-max gap-0.75', !otwOpen && 'translate-y-full opacity-0')}
                        style={otwOpen ? ARRIVING : LEAVING}
                        inert={!otwOpen}
                      >
                        <button type="button" onClick={onOtwChoose} data-station-id={stationId} data-end="origin" className={clsx('px-3 whitespace-nowrap', OTW_CHOICE, RAISED)}>
                          Dari Sini
                        </button>
                        <button type="button" onClick={onOtwChoose} data-station-id={stationId} data-end="destination" className={clsx('px-3 whitespace-nowrap', OTW_CHOICE, RAISED)}>
                          Ke Sini
                        </button>
                        <button
                          type="button"
                          onClick={onOtw}
                          data-station-id={stationId}
                          aria-label="Batal OTW"
                          className={clsx('flex items-center justify-center w-11 h-11 bg-paper text-brand cursor-pointer', RAISED)}
                        >
                          <XIcon weight="bold" className="w-6 h-6" />
                        </button>
                      </div>
                    )
                  : null}
              </div>
            )
          : null}
      </div>
    </li>
  )
})

/** The box around every search list. */
export const SEARCH_BOX = 'rounded-xl border-2 border-stone-200/40 bg-stone-100/80 divide-y divide-stone-200/70 overflow-hidden'
