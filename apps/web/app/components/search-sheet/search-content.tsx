import type { ReactNode } from 'react'
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { getTintFromColor } from 'utils/colors'
import { rankSearchables } from './rank-searchables'
import type { Searchable } from '@commute/schemas'
import { useSearchables } from '~/hooks/use-searchables'
import { MagnifyingGlassIcon, NavigationArrowIcon, PencilSimpleIcon, PushPinIcon, XCircleIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { clearHistory, mergeHistory, readRecentRoutes, readRecents, recordRecent, type HistoryItem, type RecentEntry, type RecentRoute } from 'utils/recents'
import { confirmUnsave } from 'utils/commute-places'
import { entryKey, isRouteSaved, isSavedRoute, readSavedEntries, readSavedStations, SAVED_ENTRIES_EVENT, toggleSavedRoute, toggleSavedStation } from 'utils/saved-stations'
import { haptic } from 'utils/haptics'
import { LIST_STAGGER, staggerDelay } from 'utils/stagger'
import FarePanel from '~/components/fare-sheet/fare-panel'
import CriteriaBar from '~/components/fare-sheet/criteria/criteria-bar'
import { resolveStationId, toPickableStations } from '~/components/fare-sheet/pickable-station'
import FareShareButton from '~/components/fare-sheet/fare-share-button'
import SaveRouteButton from '~/components/fare-sheet/save-route-button'
import { useFareQuery } from '~/components/fare-sheet/use-fare-query'
import { useSelectedJourney } from '~/components/fare-sheet/use-selected-journey'
import { useLines } from '~/hooks/use-lines'
import SearchableItem, { SEARCH_BOX } from './searchable-item'
import LineRoundel from '~/components/line-roundel'
import { sortMixedLinesForDisplay } from '~/utils/lines'
import FoldedPairNames from '~/components/fare-sheet/folded-pair-names'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import RouteSelector, { type RouteEnd } from './route-selector'
import { usePane } from '~/components/desktop-pane'
import { routeAskOf } from '~/lib/open-place'
import { useReducedMotion } from '~/hooks/reduced-motion'
import { SwapBoxMorph } from '~/lib/swap-box-morph'

/** Stations and hubs from the index, in the given order. Memoized, since this renders on a keystroke. */
function useResolved(items: RecentEntry[], searchables: Searchable[]) {
  const byId = useMemo(() => {
    const index = new Map<string, Searchable>()
    for (const searchable of searchables) {
      const id = searchable.data?.['station-id'] ?? searchable.data?.['hub-id']
      if (id) index.set(`${searchable.type}:${id}`, searchable)
    }
    return index
  }, [searchables])

  return useMemo(() => items
    .map(item => byId.get(`${item.type}:${item.id}`))
    .filter(searchable => searchable !== undefined), [items, byId])
}

const asStations = (ids: string[]): RecentEntry[] => ids.map(id => ({ type: 'STATION', id }))

/**
 * Pinned stations as tiles. Reorder them in settings. `grid` for desktop, where a wheel can't
 * scroll sideways.
 */
function PinnedRail({ ids, searchables, onClick, grid = false }: { ids: string[], searchables: Searchable[], onClick: (e: React.MouseEvent<HTMLAnchorElement>) => void, grid?: boolean }) {
  const entries = useMemo(() => asStations(ids), [ids])
  const saved = useResolved(entries, searchables)
  const pane = usePane()
  if (saved.length === 0) return null
  /** On desktop, open Settings in the pane. */
  const openInPane = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (!pane || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    pane.open('/settings/saved-stations')
  }

  return (
    <article className={clsx(!grid && 'mt-6 max-w-3xl mx-auto')}>
      <SectionHeading title="Disimpan" flush={grid}>
        <Link to="/settings/saved-stations" onClick={openInPane} aria-label="Atur yang disimpan" className="-m-2 p-2 text-slate-600">
          <PencilSimpleIcon weight="bold" className="w-4 h-4" />
        </Link>
      </SectionHeading>
      <ul className={grid ? 'mt-2 grid grid-cols-2 gap-2' : 'mt-2 px-4 scroll-px-4 flex gap-2 overflow-x-auto snap-x'}>
        {saved.map((searchable) => {
          const lines = searchable.type === 'LINE' ? [searchable.line] : sortMixedLinesForDisplay(searchable.lines)
          return (
            <li key={searchable.to} className={grid ? undefined : 'shrink-0 snap-start'}>
              <Link
                to={searchable.to}
                onClick={onClick}
                data-station-id={searchable.data?.['station-id']}
                className={clsx('h-24 rounded-xl p-3 flex flex-col justify-between', grid ? 'w-full' : 'w-36')}
                style={{ backgroundColor: lines[0] ? getTintFromColor(lines[0].colorCode, 0.15) : 'var(--color-stone-100)' }}
                replace={!pane}
              >
                <span className="font-bold leading-tight line-clamp-2">{searchable.title}</span>
                <span className="flex items-center gap-1">
                  {lines.slice(0, PIN_ROUNDELS).map(line => (
                    <LineRoundel key={line.lineCode} size="SM" code={line.lineCode} color={line.colorCode} operator={line.operator} />
                  ))}
                  {lines.length > PIN_ROUNDELS ? <span className="text-xs font-bold text-slate-600">{`+${lines.length - PIN_ROUNDELS}`}</span> : null}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </article>
  )
}

const PIN_ROUNDELS = 4

/** A section's title, lined up with the text below. `flush` in desktop's panel. */
function SectionHeading({ title, flush = false, children }: { title: string, flush?: boolean, children?: ReactNode }) {
  return (
    <div className={clsx('flex items-center justify-between', flush ? 'px-4' : 'px-8')}>
      <h2 className="text-sm font-bold text-slate-600">{title}</h2>
      {children}
    </div>
  )
}

/**
 * Stations and routes, newest first. While picking, only stations that can be an end, and rows fill
 * it. A route fills both.
 */
function HistoryList({
  items,
  searchables,
  pickableIds,
  savedIds,
  savedRouteKeys,
  otwOpenId,
  onClick,
  onPick,
  onOtw,
  onOtwChoose,
  onToggleSave,
  onRouteFill,
  onToggleSaveRoute,
  onClear
}: {
  items: HistoryItem[]
  searchables: Searchable[]
  /** Set while picking: offer only these. */
  pickableIds: ReadonlySet<string> | null
  savedIds: ReadonlySet<string>
  savedRouteKeys: ReadonlySet<string>
  otwOpenId: string | null
  onClick: (e: React.MouseEvent<HTMLAnchorElement>) => void
  onPick: (e: React.MouseEvent<HTMLButtonElement>) => void
  onOtw: (e: React.MouseEvent<HTMLButtonElement>) => void
  onOtwChoose: (e: React.MouseEvent<HTMLButtonElement>) => void
  onToggleSave: (e: React.MouseEvent<HTMLButtonElement>) => void
  onRouteFill: (route: RecentRoute) => void
  onToggleSaveRoute: (route: RecentRoute) => void
  onClear: () => void
}) {
  const byId = useMemo(() => {
    const index = new Map<string, Searchable>()
    for (const searchable of searchables) {
      const id = searchable.data?.['station-id'] ?? searchable.data?.['hub-id']
      if (id) index.set(`${searchable.type}:${id}`, searchable)
    }
    return index
  }, [searchables])

  const rows = useMemo(() => {
    const resolved: HistoryRow[] = []
    for (const item of items) {
      if (item.kind === 'place') {
        const searchable = byId.get(`${item.entry.type}:${item.entry.id}`)
        if (!searchable) continue
        if (pickableIds && !pickableIds.has(searchable.data?.['station-id'] ?? '')) continue
        resolved.push({ kind: 'place', searchable })
      } else {
        const from = byId.get(`STATION:${item.route.from}`)
        const to = byId.get(`STATION:${item.route.to}`)
        if (!from || !to) continue
        resolved.push({ kind: 'route', route: item.route, from, to })
      }
    }
    return resolved
  }, [items, byId, pickableIds])

  if (rows.length === 0) return null
  const picking = pickableIds !== null

  return (
    <article data-swap-anchor className="mt-6 max-w-3xl mx-auto">
      <SectionHeading title="Terakhir Dicari">
        <button type="button" onClick={onClear} className="text-sm font-bold text-brand cursor-pointer">
          Hapus
        </button>
      </SectionHeading>
      <ul className={`mt-2 mx-4 ${SEARCH_BOX}`}>
        {rows.map((row, index) => {
          if (row.kind === 'place') {
            const { searchable } = row
            const stationId = searchable.data?.['station-id'] ?? ''
            return (
              <SearchableItem
                key={`${searchable.type}:${searchable.to}`}
                searchable={searchable}
                onClick={onClick}
                index={index}
                saved={savedIds.has(stationId)}
                onToggleSave={onToggleSave}
                onPick={picking ? onPick : undefined}
                onOtw={picking ? undefined : onOtw}
                otwOpen={!picking && otwOpenId === stationId}
                onOtwChoose={onOtwChoose}
              />
            )
          }

          const { route, from, to } = row
          const saved = savedRouteKeys.has(entryKey({ type: 'ROUTE', from: route.from, to: route.to }))
          const label = `${from.title} ke ${to.title}`
          const accent = (from.type === 'LINE' ? from.line : from.lines[0])?.colorCode ?? LINE_COLOR_FALLBACK
          // Match SearchableItem's row.
          return (
            <li
              key={`route:${route.from}>${route.to}`}
              className="search-result-enter flex items-center ps-4 pe-2"
              style={{ animationDelay: staggerDelay(index, LIST_STAGGER) }}
            >
              <button
                type="button"
                onClick={() => onRouteFill(route)}
                aria-label={`Cek rute ${label}`}
                className="flex-1 min-w-0 py-2.5 min-h-14 text-left cursor-pointer"
              >
                <FoldedPairNames from={from.title} to={to.title} accent={accent} />
              </button>
              <button
                type="button"
                onClick={() => onToggleSaveRoute(route)}
                aria-label={saved ? `Hapus rute ${label} dari simpanan` : `Simpan rute ${label}`}
                aria-pressed={saved}
                // Match the station rows' pin.
                className={clsx(
                  'shrink-0 w-11 h-11 rounded-full flex items-center justify-center cursor-pointer transition-colors duration-150 ease',
                  saved ? 'text-brand' : 'text-slate-500 hover:text-slate-600'
                )}
              >
                <PushPinIcon weight={saved ? 'fill' : 'bold'} className="w-6 h-6" />
              </button>
            </li>
          )
        })}
      </ul>
    </article>
  )
}

type HistoryRow
  = | { kind: 'place', searchable: Searchable }
    | { kind: 'route', route: RecentRoute, from: Searchable, to: Searchable }

/** Rail lines by operator. TJ has no line pages. */
function LineGroups({ searchables, className, flush = false }: { searchables: Searchable[], className?: string, flush?: boolean }) {
  /** Memoized; it scans the whole index. */
  const groups = useMemo(() => {
    const byOperator = new Map<string, Array<Extract<Searchable, { type: 'LINE' }>>>()
    for (const searchable of searchables) {
      if (searchable.type !== 'LINE') continue
      const key = searchable.subtitle ?? searchable.operator
      byOperator.set(key, [...(byOperator.get(key) ?? []), searchable])
    }
    return [...byOperator]
  }, [searchables])
  const pane = usePane()

  if (groups.length === 0) return null

  return (
    <article className={clsx('max-w-3xl mx-auto', className)}>
      <SectionHeading title="Daftar Lin" flush={flush} />
      <div className={clsx('mt-2', !flush && 'mx-4', SEARCH_BOX)}>
        {groups.map(([operator, lines]) => (
          <section key={operator} className="px-4 py-3">
            <h3 className="text-xs font-bold text-slate-600">{operator}</h3>
            <ul className="mt-1 flex flex-wrap gap-x-4">
              {lines.map(({ line, to }) => (
                <li key={to}>
                  <Link to={to} className="flex items-center gap-1.5 py-1 text-sm font-bold" replace={!pane}>
                    <LineRoundel size="SM" code={line.lineCode} color={line.colorCode} operator={line.operator} />
                    {line.name.replace(/^Lin /, '')}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </article>
  )
}

/** Solid behind the card, fading below it. */
const HEADER_BACKDROP = 'bg-linear-to-t from-transparent to-ground to-[1rem]'

interface Props {
  /** Slots, so Dialog parts stay in the sheet. This also renders on /search. */
  title: ReactNode
  closeButton: ReactNode
  /** As wide as the pane. */
  inPane?: boolean
}

export default function SearchContent({ title, closeButton, inPane = false }: Props) {
  // One request for stations, hubs and lines.
  const { searchables, isLoading } = useSearchables()
  const [searchQuery, setSearchQuery] = useState<string>('')
  // Filter on a deferred query, so typing stays fast.
  const deferredQuery = useDeferredValue(searchQuery)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [savedStations, setSavedStations] = useState<string[]>([])
  const [savedRouteKeys, setSavedRouteKeys] = useState<ReadonlySet<string>>(() => new Set())
  // Null while searching; otherwise the bar is the Dari/Ke pair and `armed` is the end to fill. Never stored.
  const [route, setRoute] = useState<{ armed: RouteEnd | null } | null>(null)
  // The row showing "Dari Sini" and "Ke Sini".
  const [otwOpenId, setOtwOpenId] = useState<string | null>(null)
  // Never uses `?from=&to=`; only /fare does.
  const fareQuery = useFareQuery()
  const {
    origin,
    destination,
    pairFromId,
    pairToId,
    pickableStations,
    handleSelect,
    handleSwap,
    resetPair,
    setPair,
    askFor
  } = fareQuery

  // Lifted, so sharing names the route on screen.
  const { selected: selectedJourney, select: setSelectedJourney, openOnDetail, ask: askJourney } = useSelectedJourney(fareQuery)

  const routeMode = route !== null
  const pairComplete = !!pairFromId && !!pairToId
  // A route with an empty end always has one armed.
  const armed: RouteEnd | null = !routeMode
    ? null
    : route.armed ?? (!pairFromId ? 'origin' : !pairToId ? 'destination' : null)
  const picking = armed !== null
  const showAnswer = routeMode && !picking && pairComplete
  /** With one end set, only places; a route would overwrite it. */
  const visibleHistory = useMemo(
    () => pairFromId || pairToId ? history.filter(item => item.kind === 'place') : history,
    [history, pairFromId, pairToId]
  )

  /** Stations that can be an end, for the chosen operator. */
  const pickableIds = useMemo(
    () => new Set(pickableStations.map(station => station.id)),
    [pickableStations]
  )

  const idle = searchQuery.length < 2
  useEffect(() => {
    // Read again on return, since both may have changed.
    if (!idle) return
    setHistory(mergeHistory(readRecents(), readRecentRoutes()))
    setSavedRouteKeys(new Set(readSavedEntries().filter(isSavedRoute).map(entryKey)))
  }, [idle, routeMode, armed])

  useEffect(() => {
    setSavedStations(readSavedStations())
  }, [])

  const searchInputRef = useRef<HTMLInputElement>(null)
  const scrollRef = useRef<HTMLElement>(null)
  const [boxMorph] = useState(() => new SwapBoxMorph())
  const reducedMotion = useReducedMotion()
  /** Call right before swapping the bar and the card. */
  const captureBox = useCallback(() => {
    if (scrollRef.current) boxMorph.capture(scrollRef.current)
  }, [boxMorph])
  const reducedMotionRef = useRef(reducedMotion)
  reducedMotionRef.current = reducedMotion
  useLayoutEffect(() => {
    if (scrollRef.current) boxMorph.play(scrollRef.current, reducedMotionRef.current)
  }, [boxMorph, routeMode])
  useEffect(() => () => boxMorph.stop(), [boxMorph])
  const { line: lookupLine } = useLines()
  /** The first ridden line's colour. */
  const accent = useMemo(() => {
    const board = fareQuery.fare?.data?.journeys[0]?.steps.find(step => step.type === 'BOARD')
    return (board ? lookupLine(board.line)?.colorCode : undefined) ?? LINE_COLOR_FALLBACK
  }, [fareQuery.fare, lookupLine])

  const filteredSearchables = useMemo(() => rankSearchables(searchables, deferredQuery), [deferredQuery, searchables])

  /** Filter after ranking, to keep the order. */
  const visibleResults = useMemo(
    () => (picking
      ? filteredSearchables.filter(searchable => pickableIds.has(searchable.data?.['station-id'] ?? ''))
      : filteredSearchables),
    [filteredSearchables, picking, pickableIds]
  )

  // Wait a frame for the rails, or opening drops frames.
  const [railsMounted, setRailsMounted] = useState(false)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setRailsMounted(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  const savedIds = useMemo(() => new Set(savedStations), [savedStations])

  useEffect(() => {
    // Not in route mode, where the field takes focus itself.
    if (routeMode) return
    const timer = setTimeout(() => {
      if (searchInputRef.current) {
        searchInputRef.current.focus()
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [searchInputRef, routeMode])

  /** Stable, so rows don't re-render while typing. */
  const handleSearchClick = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
    const { stationId, hubId } = e.currentTarget.dataset
    if (stationId) {
      recordRecent({ type: 'STATION', id: stationId })
    } else if (hubId) {
      recordRecent({ type: 'HUB', id: hubId })
    }
  }, [])

  /** Stable too. Returns what storage now holds. */
  const handleToggleSave = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const { stationId } = e.currentTarget.dataset
    if (!stationId) return
    haptic()
    setSavedStations(toggleSavedStation(stationId))
  }, [])

  const handleToggleSaveRoute = useCallback((route: RecentRoute) => {
    if (isRouteSaved(route.from, route.to) && !confirmUnsave(route.from, route.to)) return
    haptic()
    toggleSavedRoute(route.from, route.to)
    setSavedRouteKeys(new Set(readSavedEntries().filter(isSavedRoute).map(entryKey)))
  }, [])

  const handleClearHistory = useCallback(() => {
    clearHistory()
    setHistory([])
  }, [])

  /** Fill an end, then go to the empty one. Check against the old pair, since a swap fills both. */
  const fillEnd = useCallback((stationId: string, end: RouteEnd) => {
    const station = resolveStationId(pickableStations, stationId)
    if (!station) return
    handleSelect(station, end)
    const other = end === 'origin' ? destination : origin
    const same = end === 'origin' ? origin : destination
    const nextOther = other?.id === station.id ? same : other
    setRoute({ armed: nextOther ? null : end === 'origin' ? 'destination' : 'origin' })
    setSearchQuery('')
  }, [pickableStations, handleSelect, origin, destination])

  const handleOtw = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const { stationId } = e.currentTarget.dataset
    if (!stationId) return
    haptic()
    setOtwOpenId(current => (current === stationId ? null : stationId))
  }, [])

  const handleOtwChoose = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const { stationId, end } = e.currentTarget.dataset
    if (!stationId || (end !== 'origin' && end !== 'destination')) return
    haptic()
    captureBox()
    setOtwOpenId(null)
    fillEnd(stationId, end)
  }, [fillEnd, captureBox])

  const handlePick = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const { stationId } = e.currentTarget.dataset
    if (!stationId || !armed) return
    haptic()
    fillEnd(stationId, armed)
  }, [fillEnd, armed])

  const handleRouteFill = useCallback((recent: RecentRoute) => {
    const from = resolveStationId(pickableStations, recent.from)
    const to = resolveStationId(pickableStations, recent.to)
    if (!from || !to) return
    haptic()
    captureBox()
    setPair(from, to)
    setOtwOpenId(null)
    setRoute({ armed: null })
    setSearchQuery('')
  }, [pickableStations, setPair, captureBox])

  // A route, or one end of it, from the page that opened this. Once per history entry.
  const location = useLocation()
  const askedRoute = routeAskOf(location)
  const appliedKey = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!askedRoute || searchables.length === 0 || appliedKey.current === location.key) return
    // The full list; the operator filter may hide an end.
    const stations = toPickableStations(searchables)
    const from = askedRoute.from ? resolveStationId(stations, askedRoute.from) : null
    const to = askedRoute.to ? resolveStationId(stations, askedRoute.to) : null
    if (appliedKey.current !== null) captureBox()
    appliedKey.current = location.key
    if (!from && !to) return
    setPair(from, to)
    askFor(askedRoute.when ?? null)
    askJourney(askedRoute.journey ? { key: askedRoute.journey, boardsAt: askedRoute.boardsAt } : null)
    setOtwOpenId(null)
    setRoute({ armed: null })
    setSearchQuery('')
  }, [askedRoute, location.key, searchables, setPair, askFor, askJourney, captureBox])

  /** Keep what was typed as Dari. */
  const handleStartRoute = useCallback(() => {
    haptic()
    captureBox()
    setOtwOpenId(null)
    setRoute({ armed: 'origin' })
  }, [captureBox])

  const handleExitRoute = useCallback(() => {
    captureBox()
    resetPair()
    setRoute(null)
    setSearchQuery('')
  }, [resetPair, captureBox])

  const handleArm = useCallback((end: RouteEnd) => {
    setRoute({ armed: end })
    setSearchQuery('')
  }, [])

  /** Back out only to a complete pair. */
  const handleCancelArm = useCallback(() => {
    setSearchQuery('')
    if (pairComplete) setRoute({ armed: null })
  }, [pairComplete])

  // Reserve the scrollbar's space, or the sheet shifts while typing.
  return (
    <section ref={scrollRef} className={clsx('bg-ground overflow-y-auto pb-4 scrollbar-gutter-stable', inPane ? 'w-full h-dvh no-row-entrance' : 'w-screen h-full')}>
      {/* Must beat z-[1], which the swap button and FarePanel use. */}
      <div
        data-od-host
        data-swap-host
        className={clsx('px-4 pb-4 sticky top-0 z-2 max-w-3xl mx-auto', inPane ? 'pt-6' : 'pt-8', showAnswer ? 'pointer-events-none' : HEADER_BACKDROP)}
      >
        {/* Folding keeps the layout height, so stop the white where the card ends. */}
        {showAnswer
          ? <div aria-hidden className={`absolute inset-x-0 top-0 -z-10 ${HEADER_BACKDROP}`} style={{ height: 'calc(100% - var(--od-p, 0) * var(--od-delta, 0px))' }} />
          : null}
        {/* The title is text, so pad it once more to match the boxes' text. */}
        {/* On desktop, the panel has the title and close. */}
        {inPane
          ? null
          : (
              <div className="px-4 flex gap-4 items-center justify-between pointer-events-auto">
                { title }
                { closeButton }
              </div>
            )}
        <div data-swap-stage className={clsx('relative', !inPane && 'mt-4')}>
          {routeMode
            ? (
                <RouteSelector
                  origin={origin}
                  destination={destination}
                  armed={armed}
                  query={searchQuery}
                  onQueryChange={setSearchQuery}
                  onArm={handleArm}
                  onCancel={handleCancelArm}
                  onSwap={handleSwap}
                  onClose={handleExitRoute}
                  footer={showAnswer ? <CriteriaBar criteria={fareQuery.criteria} onChange={fareQuery.setCriteria} attached /> : undefined}
                  collapse={showAnswer ? { scrollRef, criteria: fareQuery.criteria, accent } : undefined}
                />
              )
            : (
                // OTW inside the field, as in Google Maps.
                <div className="relative">
                  <MagnifyingGlassIcon weight="bold" className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 pointer-events-none" />
                  <input
                    id="search-input"
                    data-swap-box
                    className={clsx(
                      'w-full ps-11 py-2.5 rounded-full bg-stone-100/80 border-2 border-stone-200/40 focus:outline-stone-300/60 text-ellipsis',
                      searchQuery.length > 0 ? 'pe-32 max-[359px]:pe-20' : 'pe-24 max-[359px]:pe-12'
                    )}
                    type="text"
                    placeholder="Cari stasiun atau lin"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    aria-label="Cari sesuatu berdasarkan kata kunci"
                    ref={searchInputRef}
                  />
                  <div className="absolute end-1.5 inset-y-1.5 flex items-center">
                    {searchQuery.length > 0
                      ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('')
                              searchInputRef.current?.focus()
                            }}
                            aria-label="Hapus kata kunci"
                            className="w-9 h-9 flex items-center justify-center text-slate-600 cursor-pointer"
                          >
                            <XCircleIcon weight="fill" className="w-6 h-6" />
                          </button>
                        )
                      : null}
                    <button
                      type="button"
                      onClick={handleStartRoute}
                      aria-label="OTW, cari rute"
                      // `after` makes the tap area as tall as the bar.
                      className="relative h-full rounded-full bg-brand text-white text-sm font-bold px-3.5 max-[359px]:px-0 max-[359px]:w-9 flex items-center justify-center gap-1.5 cursor-pointer transition-transform duration-150 ease-ios-spring active:scale-95 after:absolute after:inset-x-0 after:-inset-y-1.5"
                    >
                      <NavigationArrowIcon weight="fill" mirrored className="w-4 h-4" />
                      {/* Below 360px, only the arrow fits. */}
                      <span className="max-[359px]:hidden">OTW</span>
                    </button>
                  </div>
                </div>
              )}
        </div>
      </div>

      {showAnswer
        ? (
            // The header's padding already spaces this.
            <div data-swap-below className="px-4 pb-4 max-w-3xl mx-auto *:first:mt-0">
              <FarePanel
                query={fareQuery}
                fields={false}
                selectedIndex={selectedJourney}
                onSelectIndex={setSelectedJourney}
                openOnDetail={openOnDetail}
                footer={(
                  <div className="mt-4 flex gap-2">
                    <SaveRouteButton
                      fromId={pairFromId}
                      toId={pairToId}
                      labelled
                      className="grow flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-stone-100/80 border-2 border-stone-200/40 font-bold cursor-pointer"
                    />
                    <FareShareButton
                      fromId={pairFromId}
                      toId={pairToId}
                      criteria={fareQuery.criteria}
                      journeyKey={fareQuery.fare?.data?.journeys[selectedJourney]?.key}
                      className="shrink-0 w-13 flex items-center justify-center rounded-xl bg-stone-100/80 border-2 border-stone-200/40 cursor-pointer"
                    />
                  </div>
                )}
              />
            </div>
          )
        : (
            // The header's padding already spaces this.
            <div data-swap-below className="*:first:mt-0">
              {idle && railsMounted
                ? (
                    <>
                      {!routeMode && !inPane ? <PinnedRail ids={savedStations} searchables={searchables} onClick={handleSearchClick} /> : null}
                      <HistoryList
                        items={visibleHistory}
                        searchables={searchables}
                        pickableIds={picking ? pickableIds : null}
                        savedIds={savedIds}
                        savedRouteKeys={savedRouteKeys}
                        otwOpenId={otwOpenId}
                        onClick={handleSearchClick}
                        onPick={handlePick}
                        onOtw={handleOtw}
                        onOtwChoose={handleOtwChoose}
                        onToggleSave={handleToggleSave}
                        onRouteFill={handleRouteFill}
                        onToggleSaveRoute={handleToggleSaveRoute}
                        onClear={handleClearHistory}
                      />
                      {!routeMode && history.length === 0 && (inPane || savedStations.length === 0)
                        ? <p className="mt-4 px-8 max-w-3xl mx-auto text-sm text-slate-600">Stasiun dan rute yang kamu cari bakal muncul di sini</p>
                        : null}
                      {routeMode && visibleHistory.length === 0
                        ? (
                            <p className="mt-4 px-8 max-w-3xl mx-auto text-sm text-slate-600">
                              {`Ketik nama stasiun ${armed === 'origin' ? 'asal' : 'tujuan'}`}
                            </p>
                          )
                        : null}
                      {!routeMode && !inPane ? <LineGroups searchables={searchables} className="mt-6 pb-8" /> : null}
                    </>
                  )
                : null}
              {isLoading && !idle
                ? (
                    <ul className="mt-4 max-w-3xl mx-auto animate-pulse">
                      <li className="px-8 py-4">
                        <div className="h-4 w-24 bg-slate-200 rounded" />
                        <div className="mt-2 h-3 w-12 bg-slate-200 rounded" />
                      </li>
                      <li className="px-8 py-4">
                        <div className="h-4 w-48 bg-slate-200 rounded" />
                        <div className="mt-2 h-3 w-12 bg-slate-200 rounded" />
                      </li>
                      <li className="px-8 py-4">
                        <div className="h-4 w-32 bg-slate-200 rounded" />
                        <div className="mt-2 h-3 w-12 bg-slate-200 rounded" />
                      </li>
                    </ul>
                  )
                : null}
              {visibleResults.length > 0
                ? (
                    <ul className={`mt-2 mx-4 md:mx-auto max-w-3xl ${SEARCH_BOX}`}>
                      {visibleResults.map((searchable, index) => {
                        const stationId = searchable.data?.['station-id'] ?? ''
                        return (
                          <SearchableItem
                            key={`${searchable.type}:${searchable.to}`}
                            searchable={searchable}
                            onClick={handleSearchClick}
                            // Deferred, or every row re-renders per keystroke. Must match the list.
                            query={deferredQuery}
                            index={index}
                            saved={savedIds.has(stationId)}
                            onToggleSave={handleToggleSave}
                            onPick={picking ? handlePick : undefined}
                            onOtw={routeMode ? undefined : handleOtw}
                            otwOpen={!routeMode && otwOpenId === stationId}
                            onOtwChoose={handleOtwChoose}
                          />
                        )
                      })}
                    </ul>
                  )
                : null}
              {!isLoading && deferredQuery.length >= 2 && visibleResults.length === 0
                ? (
                    <div className="w-full h-auto flex items-center justify-center mt-8 flex-col max-w-3xl mx-auto">
                      <picture>
                        <source srcSet="/img/search_empty.webp" type="image/webp" />
                        <img src="/img/search_empty.png" alt="Gambar peron stasiun dengan jembatan di atasnya, dengan kaca pembesar bergambar tanda tanya di depannya" className="w-48 h-48 aspect-square object-contain" />
                      </picture>
                      <span className="text-2xl text-center font-bold mt-0">Stasiun Tidak Ditemukan</span>
                      <p className="text-center mt-2">
                        Coba cari dengan nama atau kode stasiun yang lain
                      </p>
                    </div>
                  )
                : null}
            </div>
          )}
    </section>
  )
}

/** Desktop: the pinned tiles and the lines, moved out of the pane. */
export function TemukanPanel() {
  const { searchables } = useSearchables()
  const [savedStations, setSavedStations] = useState<string[]>([])
  useEffect(() => {
    const read = () => setSavedStations(readSavedStations())
    read()
    window.addEventListener(SAVED_ENTRIES_EVENT, read)
    return () => window.removeEventListener(SAVED_ENTRIES_EVENT, read)
  }, [])
  const recordPick = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
    const { stationId } = e.currentTarget.dataset
    if (stationId) recordRecent({ type: 'STATION', id: stationId })
  }, [])

  return (
    <div className="flex flex-col gap-6 pb-2">
      <PinnedRail ids={savedStations} searchables={searchables} onClick={recordPick} grid />
      <LineGroups searchables={searchables} flush />
    </div>
  )
}
