import { useMemo } from 'react'
import { ClockCounterClockwiseIcon, MapPinIcon } from '@phosphor-icons/react'
import { readRecentRoutes } from 'utils/recents'
import { isSavedRoute, readSavedEntries } from 'utils/saved-stations'
import { haptic } from 'utils/haptics'
import SavedRouteCard from '~/components/saved-route-card'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { PickBothHint } from './fare-panel'
import FoldedPairNames from './folded-pair-names'
import type { FareQuery } from './use-fare-query'

const SAVED_SHOWN = 3
const RECENT_SHOWN = 4

/*
 * The OTW sheet's empty state: ways to a pair that skip typing. Picking on the
 * map, the rider's saved routes (with their next departures) and recent pairs.
 * Read once per mount: the sheet remounts on every open.
 */
export default function OtwShortcuts({ query, onPickOnMap }: {
  query: FareQuery
  onPickOnMap?: (end: 'from' | 'to') => void
}) {
  const { origin, pickableStations, setPair } = query
  const byId = useMemo(() => new Map(pickableStations.map(station => [station.id, station])), [pickableStations])
  const saved = useMemo(
    () => readSavedEntries().filter(isSavedRoute).filter(route => byId.has(route.from) && byId.has(route.to)).slice(0, SAVED_SHOWN),
    [byId]
  )
  const recent = useMemo(() => {
    const savedKeys = new Set(saved.map(route => `${route.from}>${route.to}`))
    return readRecentRoutes()
      .filter(route => !savedKeys.has(`${route.from}>${route.to}`) && byId.has(route.from) && byId.has(route.to))
      .slice(0, RECENT_SHOWN)
  }, [byId, saved])

  const pick = (fromId: string, toId: string) => {
    const from = byId.get(fromId)
    const to = byId.get(toId)
    if (!from || !to) return
    haptic()
    setPair(from, to)
  }

  return (
    <>
      {onPickOnMap
        ? (
            <button
              type="button"
              onClick={() => onPickOnMap(origin ? 'to' : 'from')}
              className="text-halo mt-4 w-full flex items-center gap-3 rounded-xl bg-stone-100/80 px-4 py-3 text-left text-sm font-semibold text-slate-600 cursor-pointer"
            >
              <MapPinIcon weight="duotone" className="w-6 h-6 shrink-0" />
              Pilih stasiun di peta
            </button>
          )
        : null}

      {saved.length === 0 && recent.length === 0 ? <PickBothHint /> : null}

      {saved.length > 0
        ? (
            <section className="text-halo mt-6">
              <h3 className="px-4 text-sm font-bold text-slate-600">Rute tersimpan</h3>
              {saved.map(route => (
                <SavedRouteCard key={`${route.from}>${route.to}`} from={route.from} to={route.to} onSelect={() => pick(route.from, route.to)} flush />
              ))}
            </section>
          )
        : null}

      {recent.length > 0
        ? (
            <section className="text-halo mt-6">
              <h3 className="px-4 mb-1 text-sm font-bold text-slate-600">Terakhir dicari</h3>
              <ul>
                {recent.map((route) => {
                  const from = byId.get(route.from)!
                  return (
                    <li key={`${route.from}>${route.to}`}>
                      <button
                        type="button"
                        onClick={() => pick(route.from, route.to)}
                        className="w-full flex items-start gap-3 px-4 py-2.5 text-left cursor-pointer"
                      >
                        <span className="h-lh flex items-center shrink-0 leading-snug">
                          <ClockCounterClockwiseIcon weight="bold" className="w-5 h-5 text-slate-500" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <FoldedPairNames from={from.name} to={byId.get(route.to)!.name} accent={from.lines[0]?.colorCode ?? LINE_COLOR_FALLBACK} />
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        : null}
    </>
  )
}
