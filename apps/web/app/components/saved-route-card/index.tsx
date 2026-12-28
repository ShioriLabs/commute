import type { OtwResult } from '@commute/schemas'
import { lineStroke } from 'utils/oklch'
import type { StandardResponse } from '@schema/response'
import { ArrowCircleRightIcon, CaretRightIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import useSWR from 'swr'
import { fetcher, FetchError } from 'utils/fetcher'
import { FARE_SWR_CONFIG, tripApiUrl } from 'utils/fare-api'
import { LEAVE_NOW, readFareCriteria } from 'utils/fare-criteria'
import { DEPARTURE_SLOT_MINUTES, formatDepartureLabel } from 'utils/departure-time'
import { formatClock } from 'utils/format'
import { boardingClock } from 'utils/journey-key'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { useLines } from '~/hooks/use-lines'
import { useClock } from '~/hooks/clock'
import { useNetworkStatus } from '~/hooks/network'
import { resumeTimeOf, upcomingJourneys, type UpcomingRow } from './upcoming'
import { JourneyOptionRow } from '~/components/fare-sheet/fare-result-card'
import RouteLink from '~/components/route-link'
import { useOpenRoute } from '~/hooks/open-route'
import { buildFarePath } from 'utils/fare-url'
import type { RoutePair } from '~/lib/open-place'
import { splitSponsor } from 'utils/labels'

function PairEnd({ name: full }: { name: string }) {
  const { name, sponsor } = splitSponsor(full)
  return (
    <span className="min-w-0 truncate">
      {name}
      {sponsor && <span className="text-xs font-semibold text-slate-600">{` ${sponsor}`}</span>}
    </span>
  )
}

const MAX_ROWS = 3
/** The rest are in Temukan. */
const ROWS_SHOWN = 1

/** The same key as /fare, but always for now, never the rider's chosen time. Refreshes once per slot. */
const swrConfig = {
  ...FARE_SWR_CONFIG,
  dedupingInterval: 60 * 1000,
  focusThrottleInterval: 60 * 1000,
  revalidateOnFocus: true,
  refreshInterval: DEPARTURE_SLOT_MINUTES * 60 * 1000
}

/** Set where the pair opens in place, instead of in Temukan. */
const SelectContext = createContext<(() => void) | null>(null)

function Target({ pair, className, children }: { pair: RoutePair, className: string, children: ReactNode }) {
  const onSelect = useContext(SelectContext)
  if (onSelect) {
    return (
      <button type="button" onClick={onSelect} className={clsx(className, 'w-full text-left cursor-pointer')}>
        {children}
      </button>
    )
  }
  return <RouteLink ask={pair} to={buildFarePath(pair.from, pair.to) ?? '/fare'} className={className}>{children}</RouteLink>
}

/**
 * A saved pair on home: its next few boardings. Opens Temukan on the tapped train. `flush`: the
 * host has the box margin, as in the OTW sheet.
 */
export default function SavedRouteCard({ from, to, onSelect, flush = false }: { from: string, to: string, onSelect?: () => void, flush?: boolean }) {
  const url = tripApiUrl(from, to, { ...readFareCriteria(), ...LEAVE_NOW })
  const trip = useSWR<StandardResponse<OtwResult>>(url, fetcher, swrConfig)
  const { line: lookupLine } = useLines()
  const now = useClock()
  const networkStatus = useNetworkStatus()

  const result = trip.data?.data
  const rows = useMemo(
    () => (result ? upcomingJourneys(result.journeys, now, MAX_ROWS) : []),
    [result, now]
  )
  /** Set when nothing runs at all. Newer than any `result` SWR still holds. */
  const closedUntil = trip.error instanceof FetchError ? trip.error.nextServiceAt : null
  const resumesAt = useMemo(() => closedUntil ?? (result ? resumeTimeOf(result.journeys) : null), [closedUntil, result])
  // Over for the night: ask again for when it restarts.
  const nextUrl = rows.length === 0 && resumesAt
    ? tripApiUrl(from, to, { ...readFareCriteria(), fareTime: resumesAt, timeMode: 'depart' })
    : null
  const nextTrip = useSWR<StandardResponse<OtwResult>>(nextUrl, fetcher, swrConfig)
  const nextRows = useMemo(
    () => (nextTrip.data?.data ? upcomingJourneys(nextTrip.data.data.journeys, now, MAX_ROWS) : []),
    [nextTrip.data, now]
  )
  /** For the names. A closed route only has the later answer. */
  const named = result ?? nextTrip.data?.data
  const shownRows = rows.length > 0 ? rows : nextRows
  /** Coloured by the first row, or by the route that restarts. */
  const lead = shownRows[0]?.journey ?? (result ? result.journeys.find(journey => journey.departures?.resumesAt) : undefined)
  const firstBoard = lead?.steps.find(step => step.type === 'BOARD')
  const lineColor = (firstBoard && lookupLine(firstBoard.line)?.colorCode) ?? LINE_COLOR_FALLBACK
  const openRoute = useOpenRoute()
  const select = (row: UpcomingRow) => onSelect
    ? onSelect()
    : openRoute({
        from,
        to,
        journey: row.journey.key,
        boardsAt: row.departures[0] ? boardingClock(row.departures[0].departureAt) : undefined,
        // The time these rows were asked with, never the rider's stored one.
        when: rows.length === 0 && resumesAt ? { fareTime: resumesAt, timeMode: 'depart' } : LEAVE_NOW
      })

  if (trip.isLoading || (!named && nextTrip.isLoading)) {
    return (
      <article className={clsx('content-fade', !flush && 'mx-4')}>
        <div className="animate-pulse">
          <div className="h-6 w-64 mt-4 mb-4 bg-slate-200 rounded" />
          <div>
            <div className="w-full h-[200px] bg-slate-200 rounded-xl" />
          </div>
        </div>
      </article>
    )
  }

  if (!named) {
    return (
      <article className={clsx('mt-4 p-4 bg-rose-50 rounded-xl flex flex-col gap-3 items-start', !flush && 'mx-4')}>
        <span className="font-semibold text-slate-700">
          {networkStatus === 'OFFLINE'
            ? 'Tidak dapat memuat rute ini saat offline'
            : 'Gagal memuat rute ini'}
        </span>
        <button
          type="button"
          onClick={() => { void Promise.all([trip.mutate(), nextTrip.mutate()]) }}
          className="bg-brand text-white font-bold px-4 py-2 rounded-lg cursor-pointer"
        >
          Coba Lagi
        </button>
      </article>
    )
  }

  return (
    <SelectContext.Provider value={onSelect ?? null}>
      <article className="content-fade">
        {/* Origin, then arrow and destination. Stacked, so nothing truncates. */}
        <h1 className={clsx('px-4 pt-5 pb-3', !flush && 'sticky top-0 bg-rose-50/20 backdrop-blur-2xl z-10 lg:relative lg:backdrop-blur-none lg:bg-transparent')}>
          <Target pair={{ from, to }} className={clsx('group flex items-center gap-3', !flush && 'px-4')}>
            <span className="flex-1 min-w-0 flex flex-col font-bold text-xl leading-6">
              <PairEnd name={named.from.name} />
              <span className="flex items-center gap-1.5 min-w-0">
                <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5 shrink-0" style={{ color: lineStroke(lineColor) }} />
                <PairEnd name={named.to.name} />
              </span>
            </span>
            <CaretRightIcon weight="bold" className="w-4 h-4 shrink-0 text-slate-500 transition-transform duration-200 group-hover:translate-x-1" />
          </Target>
        </h1>
        <div className={clsx(!flush && 'mx-4')}>
          {/* Shadowed on home, flat in OTW. */}
          <div className={clsx('rounded-2xl bg-stone-100 overflow-hidden', !flush && 'shadow-lg')}>
            {shownRows.length > 0
              ? (
                  <>
                    {rows.length === 0 && resumesAt
                      ? (
                          <p className="px-4 pt-3 -mb-1 text-xs font-semibold text-slate-600">
                            {`Udahan, mulai lagi ${formatDepartureLabel(resumesAt)}`}
                          </p>
                        )
                      : null}
                    <ul aria-label={`Keberangkatan berikutnya dari ${named.from.name} ke ${named.to.name}`}>
                      {shownRows.slice(0, ROWS_SHOWN).map(row => (
                        <li key={`${row.journey.key}@${row.departures[0]?.departureAt ?? ''}`}>
                          <JourneyOptionRow journey={row.journey} departures={row.departures} onSelect={() => select(row)} />
                        </li>
                      ))}
                    </ul>
                  </>
                )
              : (
                // The same words as a LineCard that is over.
                  <Target pair={{ from, to }} className="px-4 py-3 flex flex-col">
                    <span className="text-lg font-bold leading-tight text-slate-600">Udahan</span>
                    <span className="text-xs font-semibold text-slate-600">
                      {resumesAt ? `mulai lagi ${formatClock(resumesAt)}` : 'Udah gak ada keberangkatan lagi'}
                    </span>
                  </Target>
                )}
          </div>
        </div>
      </article>
    </SelectContext.Provider>
  )
}
