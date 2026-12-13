import { useDeferredValue, useMemo, type ReactNode } from 'react'
import clsx from 'clsx'
import type { ResolvedSearchableStation } from '@commute/schemas'
import { getTintFromColor } from 'utils/colors'
import { splitSponsor } from 'utils/labels'
import { readRecents } from 'utils/recents'
import { readSavedStations } from 'utils/saved-stations'
import { Link } from 'react-router'
import LineRoundel from '~/components/line-roundel'
import { useSearchables } from '~/hooks/use-searchables'
import SearchableItem, { SEARCH_BOX } from '~/components/search-sheet/searchable-item'
import { rankSearchables } from '~/components/search-sheet/rank-searchables'
import { sortMixedLinesForDisplay } from '~/utils/lines'

const TILE_ROUNDELS = 3
// Two rows of three; the rest are a link away.
const TILES_SHOWN = 6
const RECENTS_SHOWN = 5

/*
 * The desktop map search bar's empty state: Temukan's, trimmed to what the map
 * can open in place. Saved stations as tinted tiles, then the latest stations
 * searched. Saved routes and hubs stay in Temukan. With neither to show, the
 * caller's own list (`fallback`) stands in.
 */
export default function MapSearchSuggestions({ onSelect, fallback }: { onSelect: (stationId: string) => void, fallback: ReactNode }) {
  const { searchables } = useSearchables()
  const byId = useMemo(() => {
    const index = new Map<string, ResolvedSearchableStation>()
    for (const searchable of searchables) {
      const id = searchable.type === 'STATION' ? searchable.data?.['station-id'] : undefined
      if (id && searchable.type === 'STATION') index.set(id, searchable)
    }
    return index
  }, [searchables])

  // Read once per open; the bar remounts this each time it is focused.
  const saved = useMemo(() => readSavedStations().map(id => byId.get(id)).filter(s => s !== undefined), [byId])
  const recents = useMemo(() => readRecents()
    .filter(entry => entry.type === 'STATION')
    .map(entry => byId.get(entry.id))
    .filter(s => s !== undefined)
    .slice(0, RECENTS_SHOWN), [byId])

  if (saved.length === 0 && recents.length === 0) return <>{fallback}</>
  const idOf = (station: ResolvedSearchableStation) => station.data?.['station-id'] ?? ''

  return (
    <div className="py-3 flex flex-col gap-4">
      {saved.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="px-4 text-xs font-bold text-slate-600">Disimpan</h3>
          {/* A grid, not Temukan's sideways row: a mouse wheel cannot scroll one. */}
          <ul className="px-4 grid grid-cols-3 gap-2">
            {saved.slice(0, TILES_SHOWN).map((station) => {
              const lines = sortMixedLinesForDisplay(station.lines)
              return (
                <li key={idOf(station)} className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onSelect(idOf(station))}
                    className="w-full h-20 rounded-xl p-2.5 flex flex-col justify-between text-left cursor-pointer transition-transform duration-150 ease-out active:scale-[0.97]"
                    style={{ backgroundColor: lines[0] ? getTintFromColor(lines[0].colorCode, 0.15, 'light') : 'var(--color-stone-100)' }}
                  >
                    {/* A long sponsor on its own small line, like everywhere else; the name gets one line then. */}
                    {(() => {
                      const { name, sponsor } = splitSponsor(station.title)
                      return (
                        <span className="min-w-0 flex flex-col">
                          <span className={clsx('text-sm font-bold leading-tight', sponsor ? 'truncate' : 'line-clamp-2')}>{name}</span>
                          {sponsor && <span className="text-[11px] leading-tight font-semibold text-slate-600 truncate">{sponsor}</span>}
                        </span>
                      )
                    })()}
                    <span className="flex items-center gap-1 min-w-0">
                      {lines.slice(0, TILE_ROUNDELS).map(line => (
                        <LineRoundel key={line.lineCode} size="SM" code={line.lineCode} color={line.colorCode} operator={line.operator} />
                      ))}
                      {lines.length > TILE_ROUNDELS ? <span className="text-xs font-bold text-slate-600">{`+${lines.length - TILE_ROUNDELS}`}</span> : null}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {saved.length > TILES_SHOWN && (
            <Link to="/settings/saved-stations" className="px-4 self-start text-sm font-bold text-brand">
              {`+${saved.length - TILES_SHOWN} lainnya`}
            </Link>
          )}
        </section>
      )}
      {recents.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="px-4 text-xs font-bold text-slate-600">Terakhir Dicari</h3>
          {/* Temukan's own rows and box, with only the pick wired (no pin, no OTW). */}
          <ul className={clsx('mx-4', SEARCH_BOX)}>
            {recents.map((station, index) => (
              <SearchableItem
                key={idOf(station)}
                searchable={station}
                index={index}
                onPick={e => onSelect(e.currentTarget.dataset.stationId ?? '')}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

// Enough to cover any real query; the box scrolls past it.
const RESULTS_SHOWN = 30

/*
 * The bar's results while typing: Temukan's ranking and rows, stations only
 * (hubs and lines are opened from Temukan), pick wired and nothing else.
 */
export function MapSearchResults({ query, onSelect }: { query: string, onSelect: (stationId: string) => void }) {
  const { searchables } = useSearchables()
  const deferredQuery = useDeferredValue(query)
  const results = useMemo(
    () => rankSearchables(searchables, deferredQuery.trim()).filter(s => s.type === 'STATION').slice(0, RESULTS_SHOWN),
    [searchables, deferredQuery]
  )
  if (deferredQuery.trim().length < 2) return null
  if (results.length === 0) {
    return <p className="px-4 py-4 text-sm font-semibold text-slate-600">{`Tidak ada stasiun "${deferredQuery.trim()}"`}</p>
  }
  return (
    <div className="max-h-[60vh] overflow-y-auto overscroll-contain py-3">
      {/* No row entrance: the list changes per keystroke, and Temukan's stagger replayed on every letter. */}
      <ul className={clsx('mx-4 no-row-entrance', SEARCH_BOX)}>
        {results.map((station, index) => (
          <SearchableItem
            key={station.data?.['station-id'] ?? station.to}
            searchable={station}
            query={deferredQuery}
            index={index}
            onPick={e => onSelect(e.currentTarget.dataset.stationId ?? '')}
          />
        ))}
      </ul>
    </div>
  )
}
