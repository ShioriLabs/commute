import type { ReactNode } from 'react'
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { getTintFromColor } from 'utils/colors'
import { rankSearchables } from './rank-searchables'
import type { Searchable } from '@commute/schemas'
import { useSearchables } from '~/hooks/use-searchables'
import { MagnifyingGlassIcon, NavigationArrowIcon, PencilSimpleIcon, PushPinIcon, XCircleIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { clearHistory, mergeHistory, readRecentRoutes, readRecents, recordRecent, type HistoryItem, type RecentEntry, type RecentRoute } from 'utils/recents'
import { entryKey, isSavedRoute, readSavedEntries, readSavedStations, SAVED_ENTRIES_EVENT, toggleSavedRoute, toggleSavedStation } from 'utils/saved-stations'
import { haptic } from 'utils/haptics'
import { LIST_STAGGER, staggerDelay } from 'utils/stagger'
import FarePanel from '~/components/fare-sheet/fare-panel'
import CriteriaBar from '~/components/fare-sheet/criteria/criteria-bar'
import { resolveStationId } from '~/components/fare-sheet/pickable-station'
import FareShareButton from '~/components/fare-sheet/fare-share-button'
import SaveRouteButton from '~/components/fare-sheet/save-route-button'
import { useFareQuery } from '~/components/fare-sheet/use-fare-query'
import { useLines } from '~/hooks/use-lines'
import SearchableItem, { SEARCH_BOX } from './searchable-item'
import LineRoundel from '~/components/line-roundel'
import { sortMixedLinesForDisplay } from '~/utils/lines'
import FoldedPairNames from '~/components/fare-sheet/folded-pair-names'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import RouteSelector, { type RouteEnd } from './route-selector'
import { usePane } from '~/components/desktop-pane'
import { useReducedMotion } from '~/hooks/reduced-motion'
import { SwapBoxMorph } from '~/lib/swap-box-morph'

// Resolves mixed station/hub entries against the prebuilt index (already
// fetched by the parent, so SWR serves this from cache), preserving the given
// order. Ids live in `data`: 'station-id' or 'hub-id', matching
// RecentEntry.type. Memoized because the idle state is gated on the live
// query, so it re-renders on the keystroke that opens a search.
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

// Pinned stations as a sideways row of tiles, tinted from each station's first line.
// The pencil goes to the settings page, the one place pins are reordered.
// `grid`: desktop's Temukan panel, where a mouse wheel can't scroll a sideways row.
function PinnedRail({ ids, searchables, onClick, grid = false }: { ids: string[], searchables: Searchable[], onClick: (e: React.MouseEvent<HTMLAnchorElement>) => void, grid?: boolean }) {
  const entries = useMemo(() => asStations(ids), [ids])
  const saved = useResolved(entries, searchables)
  const pane = usePane()
  if (saved.length === 0) return null
  // In desktop home's pane, Settings opens there too.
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

// A section's small title, its text lined up with the text inside the boxes below.
// `flush`: in desktop's panel, whose boxes have no side margin of their own.
function SectionHeading({ title, flush = false, children }: { title: string, flush?: boolean, children?: ReactNode }) {
  return (
    <div className={clsx('flex items-center justify-between', flush ? 'px-4' : 'px-8')}>
      <h2 className="text-sm font-bold text-slate-600">{title}</h2>
      {children}
    </div>
  )
}

/*
 * Stations and routes as one history, newest first (see mergeHistory).
 *
 * The same list serves both halves of the page. Searching, a station row links
 * to its page and carries the OTW pill. Picking a route end, it fills the armed
 * field instead, and only stations that can be a fare end are offered. A route
 * row fills both ends either way.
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
  // Set while an end is armed: only these station ids are offered.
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
          // Same row frame as SearchableItem, so the two kinds read as one list.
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
                // Same pin as the station rows, so a pinned route and a pinned
                // station read as the same state.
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

// Rail lines grouped by operator, linking to their line pages. Fed by the index's
// LINE entries, which exclude TJ (no line pages without topology).
function LineGroups({ searchables, className, flush = false }: { searchables: Searchable[], className?: string, flush?: boolean }) {
  // Memoized: scans the whole index, and the idle state re-renders on the keystroke that leaves it.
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

// Solid behind the card, fading out over the header's pb-4 so scrolled content isn't cut off.
const HEADER_BACKDROP = 'bg-linear-to-t from-transparent to-ground to-[1rem]'

interface Props {
  // Header slots so Dialog-bound components (DialogTitle, CloseButton) stay in
  // the sheet wrapper — this component must also render standalone on /search.
  title: ReactNode
  closeButton: ReactNode
  // In desktop home's pane: as wide as the pane, not the screen.
  inPane?: boolean
}

export default function SearchContent({ title, closeButton, inPane = false }: Props) {
  // One request, already in `Searchable` shape — stations (directional pairs
  // folded), hubs and lines. Replaces the /stations + /hubs + /operators
  // fan-out this used to do, and the index it used to rebuild on every mount.
  const { searchables, isLoading } = useSearchables()
  const [searchQuery, setSearchQuery] = useState<string>('')
  // Keep the input instant while the fuzzy filter runs against a
  // lower-priority, deferred copy of the query — the index is several hundred
  // searchables and scoring every keystroke synchronously was janking the field.
  const deferredQuery = useDeferredValue(searchQuery)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [savedStations, setSavedStations] = useState<string[]>([])
  const [savedRouteKeys, setSavedRouteKeys] = useState<ReadonlySet<string>>(() => new Set())
  /*
   * Null while searching. Set, the search bar is the Dari/Ke selector, and
   * `armed` is the end the list below is filling (null once both are set and
   * the answer is showing).
   *
   * Not persisted: the page always opens on the search bar, and OTW is one tap
   * from any station row or from beside the field.
   */
  const [route, setRoute] = useState<{ armed: RouteEnd | null } | null>(null)
  // The station row opened onto "Dari Sini" / "Ke Sini", if any.
  const [otwOpenId, setOtwOpenId] = useState<string | null>(null)
  // No initialPair and no onPairChange: this surface never reads or writes
  // `?from=&to=`. Only /fare does, because only /fare is SEO-decorated.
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
    setPair
  } = fareQuery

  // Lifted out of the result card so a shared link names the route on screen.
  const [selectedJourney, setSelectedJourney] = useState(0)
  useEffect(() => setSelectedJourney(0), [fareQuery.fare])

  const routeMode = route !== null
  const pairComplete = !!pairFromId && !!pairToId
  /*
   * The end being filled. A route with an empty end always has one armed, even
   * if `route.armed` says otherwise (Escape on a half pair, say): the list
   * below has to be filling something.
   */
  const armed: RouteEnd | null = !routeMode
    ? null
    : route.armed ?? (!pairFromId ? 'origin' : !pairToId ? 'destination' : null)
  const picking = armed !== null
  const showAnswer = routeMode && !picking && pairComplete
  // A recent pair would overwrite the end already filled, so only places once one is set.
  const visibleHistory = useMemo(
    () => pairFromId || pairToId ? history.filter(item => item.kind === 'place') : history,
    [history, pairFromId, pairToId]
  )

  // Only stations that can be a fare end, narrowed by the operator criterion
  // the same way the picker dialog is.
  const pickableIds = useMemo(
    () => new Set(pickableStations.map(station => station.id)),
    [pickableStations]
  )

  const idle = searchQuery.length < 2
  useEffect(() => {
    // Re-read on each return to the idle list: the route just answered, and any
    // pin set on its result, both happened while this list was hidden.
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
  // Called right before whatever swaps the search bar and the Dari/Ke card.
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
  // The folded card's arrow: the answer's first ridden line, as FarePanel's folded box.
  const accent = useMemo(() => {
    const board = fareQuery.fare?.data?.journeys[0]?.steps.find(step => step.type === 'BOARD')
    return (board ? lookupLine(board.line)?.colorCode : undefined) ?? LINE_COLOR_FALLBACK
  }, [fareQuery.fare, lookupLine])

  const filteredSearchables = useMemo(() => rankSearchables(searchables, deferredQuery), [deferredQuery, searchables])

  // Picking an end, only stations that can be one. Filtered after ranking so
  // the order matches what the same query shows while searching.
  const visibleResults = useMemo(
    () => (picking
      ? filteredSearchables.filter(searchable => pickableIds.has(searchable.data?.['station-id'] ?? ''))
      : filteredSearchables),
    [filteredSearchables, picking, pickableIds]
  )

  /*
   * The idle-state rails wait one frame before mounting.
   *
   * This sheet is opened by the homepage card's morph, and everything under it
   * mounts in the single commit that opens the dialog — measured at ~173ms at
   * 4x CPU, all of it landing before the transition even starts, which is where
   * that open's dropped frames came from. The input is what the tap was for;
   * the rails below are not, and they carry the bulk of the nodes.
   *
   * rAF rather than a timer: it yields exactly once, so the rails land on the
   * very next frame instead of at a guessed delay. Same idea as the fare
   * picker's INITIAL_ROWS/renderAll staging, one step instead of two.
   */
  const [railsMounted, setRailsMounted] = useState(false)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setRailsMounted(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  const savedIds = useMemo(() => new Set(savedStations), [savedStations])

  useEffect(() => {
    // Only on the search bar: in route mode the armed field takes the caret
    // itself (StationField), and stealing it back 250ms later would fight it.
    if (routeMode) return
    const timer = setTimeout(() => {
      if (searchInputRef.current) {
        searchInputRef.current.focus()
      }
    }, 250)
    return () => clearTimeout(timer)
  }, [searchInputRef, routeMode])

  // Stable identity so memoized SearchableItem rows don't re-render per keystroke.
  const handleSearchClick = useCallback((e: React.MouseEvent<HTMLAnchorElement>) => {
    const { stationId, hubId } = e.currentTarget.dataset
    if (stationId) {
      recordRecent({ type: 'STATION', id: stationId })
    } else if (hubId) {
      recordRecent({ type: 'HUB', id: hubId })
    }
  }, [])

  // Stable for the same reason. The id rides on the button's dataset, and the
  // returned list is what storage now holds, so the pills follow at once.
  const handleToggleSave = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    const { stationId } = e.currentTarget.dataset
    if (!stationId) return
    haptic()
    setSavedStations(toggleSavedStation(stationId))
  }, [])

  const handleToggleSaveRoute = useCallback((route: RecentRoute) => {
    haptic()
    toggleSavedRoute(route.from, route.to)
    setSavedRouteKeys(new Set(readSavedEntries().filter(isSavedRoute).map(entryKey)))
  }, [])

  const handleClearHistory = useCallback(() => {
    clearHistory()
    setHistory([])
  }, [])

  /*
   * Fill one end, then move on to whichever end is still empty. Picking the
   * other end's station swaps (handleSelect's rule), which leaves both filled,
   * so "the other end" is checked against what it held before the pick.
   */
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

  // Carries whatever was typed into Dari: the rider may have been looking for
  // the station they are starting from.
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

  // Backs out of the field, but only to a complete pair: with an end still
  // empty there is nothing to show but the list that fills it.
  const handleCancelArm = useCallback(() => {
    setSearchQuery('')
    if (pairComplete) setRoute({ armed: null })
  }, [pairComplete])

  // scrollbar-gutter: results grow and shrink per keystroke; without the
  // reserved gutter the whole sheet shifts sideways each time the list
  // crosses one screen tall on classic-scrollbar platforms.
  return (
    <section ref={scrollRef} className={clsx('bg-ground overflow-y-auto pb-4 scrollbar-gutter-stable', inPane ? 'w-full h-dvh no-row-entrance' : 'w-screen h-full')}>
      {/* z-index matters twice here. `sticky` alone does not raise an element
          above later siblings, so without one the content below scrolls
          *through* this header. And it has to beat z-[1], not merely have one:
          the selector's swap button and FarePanel's controls carry z-[1], so a
          header at the same level loses to them on paint order. */}
      <div
        data-od-host
        data-swap-host
        className={clsx('px-4 pb-4 sticky top-0 z-2 max-w-3xl mx-auto', inPane ? 'pt-6' : 'pt-8', showAnswer ? 'pointer-events-none' : HEADER_BACKDROP)}
      >
        {/* Folding, the card keeps its layout height; the white stops where it visibly ends. */}
        {showAnswer
          ? <div aria-hidden className={`absolute inset-x-0 top-0 -z-10 ${HEADER_BACKDROP}`} style={{ height: 'calc(100% - var(--od-p, 0) * var(--od-delta, 0px))' }} />
          : null}
        {/* Boxes (the search bar, the Dari/Ke card, pinned chips) sit at the
            header's px-4; the title row is text, so it takes another px-4 to
            line up with the text inside them. */}
        {/* In desktop's pane the panel carries the title and the way out. */}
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
                /* OTW sits inside the field, Google Maps style: the field is
                   where a trip starts either way, and a second box beside it
                   read as a separate control. */
                <div className="flex gap-2">
                  <div className="relative flex-1 min-w-0">
                    <MagnifyingGlassIcon weight="bold" className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500 pointer-events-none" />
                    <input
                      id="search-input"
                      data-swap-box
                      className={clsx(
                        'w-full ps-11 py-2.5 rounded-full bg-stone-100/80 border-2 border-stone-200/40 focus:outline-stone-300/60',
                        searchQuery.length > 0 ? 'pe-11' : 'pe-4'
                      )}
                      type="text"
                      placeholder="Cari stasiun atau lin"
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      aria-label="Cari sesuatu berdasarkan kata kunci"
                      ref={searchInputRef}
                    />
                    {searchQuery.length > 0
                      ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('')
                              searchInputRef.current?.focus()
                            }}
                            aria-label="Hapus kata kunci"
                            className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-slate-600 cursor-pointer"
                          >
                            <XCircleIcon weight="fill" className="w-6 h-6" />
                          </button>
                        )
                      : null}
                  </div>
                  <button
                    type="button"
                    onClick={handleStartRoute}
                    aria-label="OTW, cari rute"
                    className="shrink-0 rounded-full bg-brand text-white font-bold px-4 flex items-center gap-1.5 cursor-pointer transition-transform duration-150 ease-out active:scale-95"
                  >
                    <NavigationArrowIcon weight="fill" mirrored className="w-4 h-4" />
                    OTW
                  </button>
                </div>
              )}
        </div>
      </div>

      {showAnswer
        ? (
            // The sticky header's padding already spaces the answer from the card.
            <div data-swap-below className="px-4 pb-4 max-w-3xl mx-auto *:first:mt-0">
              <FarePanel
                query={fareQuery}
                fields={false}
                selectedIndex={selectedJourney}
                onSelectIndex={setSelectedJourney}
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
            // Same as the answer: the sticky header's padding spaces the first section.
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
                            // Deferred on purpose: passing the live query would force every
                            // row to re-render at urgent priority on each keystroke, blocking
                            // the input — the exact jank useDeferredValue exists to avoid.
                            // It also matches the list, which is filtered by deferredQuery.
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

/*
 * Desktop home's left panel while Temukan is in the pane: the pinned stations
 * as tiles, then the line list, both moved out of the pane.
 */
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
