import { useDeferredValue, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import clsx from 'clsx'
import { OPERATORS } from '@commute/constants'
import { haptic } from 'utils/haptics'
import { LIST_STAGGER, LIST_STAGGER_MAX_INDEX, staggerDelay } from 'utils/stagger'
import HighlightMatch from '~/components/highlight-match'
import LineRoundel from '~/components/line-roundel'
import type { PickableStation } from './pickable-station'
import {
  quickPickStations,
  rankStations,
  readRecentPicks,
  recordRecentPick
} from './station-ranking'

/** Keys from the input: arrows move, Enter picks. */
export interface StationListNav {
  onKey: (event: KeyboardEvent<HTMLInputElement>) => void
}

/** A screenful; the card shows 8. */
const INITIAL_ROWS = 12

interface Props {
  stations: PickableStation[]
  /** The input is the field above, not here. */
  query: string
  /** Resets the scroll. Never use it as a `key`; remounting makes the list jump. */
  field: 'from' | 'to'
  /** Marked in the list. */
  current: PickableStation | null
  onSelect: (station: PickableStation) => void
  /** Nothing below it, so show more rows and quick picks. */
  tall?: boolean
  /** Makes the list the input's listbox. */
  nav?: RefObject<StationListNav | null>
  listId?: string
  onActiveChange?: (optionId: string | undefined) => void
}

/**
 * Station search for a column, without the dialog's slide or scrim. Mounts in two steps, or the
 * card's opening drops frames. Measure on a production build.
 */
export default function StationSearchList({ stations, query, field, current, onSelect, tall = false, nav, listId, onActiveChange }: Props) {
  // Search on a deferred query, or typing lags.
  const deferredQuery = useDeferredValue(query)
  // Read on first render, or the chips swap a frame later.
  const [recentIds, setRecentIds] = useState<readonly string[]>(readRecentPicks)
  // Hold back the rest until the card has opened.
  const [renderAll, setRenderAll] = useState(false)
  // Stagger only on arrival; doing it per keystroke drops frames.
  const entering = query.length === 0
  const listRef = useRef<HTMLUListElement>(null)
  // Scroll up for the new field.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [field])

  useEffect(() => {
    /** Just after the card's 200ms. */
    const timer = setTimeout(() => setRenderAll(true), 220)
    return () => clearTimeout(timer)
  }, [])

  const results = useMemo(
    () => rankStations(stations, deferredQuery),
    [stations, deferredQuery]
  )
  const quickPicks = useMemo(
    () => quickPickStations(stations, recentIds),
    [stations, recentIds]
  )

  // Never both; the list is already the popular ones.
  const searching = deferredQuery.length >= 2
  const all = searching || tall ? results : quickPicks
  // The cap is for the first paint only.
  const shown = renderAll ? all : all.slice(0, INITIAL_ROWS)

  const pick = (station: PickableStation) => {
    haptic()
    setRecentIds(current => recordRecentPick(station.id, current))
    onSelect(station)
  }

  // -1: nothing highlighted.
  const [active, setActive] = useState(-1)
  const optionId = (index: number) => `${listId}-${index}`
  useEffect(() => {
    setActive(-1)
  }, [deferredQuery, field])
  useEffect(() => {
    onActiveChange?.(listId && active >= 0 ? optionId(active) : undefined)
    if (active >= 0) listRef.current?.querySelector(`#${CSS.escape(optionId(active))}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, listId, onActiveChange])
  useImperativeHandle(nav, () => ({
    onKey(event) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive(index => Math.max(-1, Math.min(shown.length - 1, index + step)))
      } else if (event.key === 'Enter') {
        // Enter takes the best match.
        const station = shown[active >= 0 ? active : searching ? 0 : -1]
        if (!station) return
        event.preventDefault()
        pick(station)
      }
    }
  }))

  return (
    <div className="flex flex-col min-h-0">
      {/* One heading that fits both, since recents are padded. */}
      {!searching && !tall && (
        <div className="px-4 pt-1 text-xs font-bold uppercase tracking-wide text-slate-600">
          Sering dipilih
        </div>
      )}
      {!searching && tall && quickPicks.length > 0 && (
        <div className="pb-3">
          <span className="block px-1 text-sm font-semibold text-slate-600">Sering dipilih</span>
          <div className="pt-2 flex flex-wrap gap-2">
            {quickPicks.map(station => (
              <button
                key={station.id}
                type="button"
                onClick={() => pick(station)}
                className="rounded-full bg-stone-100 pl-1.5 pr-3 py-1.5 flex items-center gap-2 text-sm font-bold cursor-pointer"
              >
                {station.sortedLines?.length
                  ? (
                      <span className="flex gap-0.5">
                        {station.sortedLines.map(line => (
                          <LineRoundel key={line.lineCode} size="SM" code={line.lineCode} color={line.colorCode} operator={station.operator} />
                        ))}
                      </span>
                    )
                  : null}
                { station.name }
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Capped at about five rows, so it stays above the pane. */}
      {/* Show the scrollbar only while searching, or rows shift sideways on opening. */}
      <ul
        ref={listRef}
        id={listId}
        role={listId && shown.length > 0 ? 'listbox' : undefined}
        aria-label={listId && shown.length > 0 ? 'Stasiun' : undefined}
        className={clsx(
          'overflow-y-auto overscroll-contain py-1',
          tall ? 'max-h-112 rounded-xl bg-stone-100/80' : 'max-h-56',
          searching ? '[scrollbar-gutter:stable]' : 'no-scrollbar'
        )}
      >
        {shown.map((station, index) => (
          // Stagger the first screenful, on arrival only. Key by station alone.
          <li
            key={station.id}
            role={listId ? 'none' : undefined}
            className={entering && index <= LIST_STAGGER_MAX_INDEX ? 'search-result-enter' : undefined}
            style={entering && index <= LIST_STAGGER_MAX_INDEX
              ? { animationDelay: staggerDelay(index, LIST_STAGGER) }
              : undefined}
          >
            <button
              type="button"
              onClick={() => pick(station)}
              id={listId ? optionId(index) : undefined}
              role={listId ? 'option' : undefined}
              aria-selected={listId ? index === active : undefined}
              tabIndex={listId ? -1 : undefined}
              className={clsx(
                'px-4 py-1.5 flex items-center gap-3 w-full text-left cursor-pointer',
                // `ease` for the hover.
                'transition-colors duration-150 ease',
                station.id === current?.id || index === active ? 'bg-rose-50' : 'hover:bg-rose-50/60'
              )}
            >
              <span className="flex flex-col flex-1 min-w-0">
                <span className="truncate text-sm font-bold">
                  <HighlightMatch text={station.name} query={searching ? deferredQuery : undefined} />
                </span>
                <span className="text-sm text-slate-600 truncate">
                  {OPERATORS[station.operator]?.name ?? station.operator}
                </span>
              </span>
              {station.sortedLines.length > 0 && (
                <span className="flex flex-row gap-1 shrink-0">
                  {station.sortedLines.slice(0, 3).map(line => (
                    <LineRoundel
                      key={line.lineCode}
                      size="SM"
                      code={line.lineCode}
                      color={line.colorCode}
                      operator={station.operator}
                    />
                  ))}
                </span>
              )}
            </button>
          </li>
        ))}

        {searching && shown.length === 0 && (
          <li className="px-4 py-6 text-center text-sm text-slate-600">
            Stasiun tidak ditemukan
          </li>
        )}
      </ul>
    </div>
  )
}
