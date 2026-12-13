import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownIcon, ArrowsDownUpIcon, CaretDownIcon, MagnifyingGlassIcon, NavigationArrowIcon, XIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import type { FareJourney, FareResult, Line } from '@commute/schemas'
import { useReducedMotion } from '~/hooks/reduced-motion'
import EndpointMark, { ROUNDEL_COL } from './fare-sheet/endpoint-mark'
import StationSearchList from './fare-sheet/station-search-list'
import type { PickableStation } from './fare-sheet/pickable-station'
import FareSummary from './fare-summary'
import MapSearchSuggestions, { MapSearchResults } from './map-search-suggestions'
import { recordRecent } from 'utils/recents'
import { Link } from 'react-router'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { buildFarePath } from 'utils/fare-url'
import FareShareButton from './fare-sheet/fare-share-button'
import SaveRouteButton from './fare-sheet/save-route-button'
import CriteriaBar from './fare-sheet/criteria/criteria-bar'
import type { FareCriteria } from 'utils/fare-criteria'
import { operatorOfLineKey, useLines } from '~/hooks/use-lines'
import { boardingLineKeys, endpointRoundelLines } from './fare-sheet/journeys'

interface MapRailPillProps {
  /*
   * The drawn pair's two ends, or nulls while the fare query is still resolving
   * them. A pair is what switches this from the idle pill to the route card.
   *
   * The resolved stations rather than bare names, so each row can be signed
   * with its line's roundel the way the rest of the fare UI signs a stop.
   */
  endpoints: { from: PickableStation | null, to: PickableStation | null }
  hasPair: boolean
  // The selected journey's total, not necessarily the response's — see
  // FareSummary.
  fare: Pick<FareResult, 'totalFare' | 'transferCount'> | null
  /*
   * The journey the card is about, for signing each end with the line actually
   * ridden there rather than whichever line the stop happens to list first.
   *
   * The journey rather than two resolved lines, because the card is the thing
   * that knows a half-filled pair has no journey at all — see boardingLineKeys.
   */
  journey: FareJourney | null
  hasError: boolean
  isLoading: boolean
  /*
   * Which endpoint the rider is currently filling, or null when the card is at
   * rest. The map owns this because the same flag arms map-tapping — picking a
   * station on the map and picking one from this list are two ways to answer
   * one question, so they cannot be two pieces of state.
   */
  picking: 'from' | 'to' | null
  /*
   * Reverse the drawn pair, and whether there is a pair to reverse.
   *
   * Gated on the RESOLVED stations rather than the fetched ids: handleSwap
   * commits the two resolved endpoints, and in the map's controlled mode that
   * write goes through even when one is null — so swapping a pair whose stop is
   * missing from the search index would silently drop that end. The card cannot
   * name such a stop either, so an inert control is the honest answer.
   */
  onSwap: () => void
  canSwap: boolean
  onPick: (field: 'from' | 'to') => void
  onCancelPick: () => void
  /*
   * A station picked from the idle search bar: opens it on the map, the same
   * as tapping its marker. The route search moved to the OTW pill beside it.
   */
  onSearchStation?: (stationId: string) => void
  // The dropdown's on-screen life, so the map can lift the rail over an open card.
  onSearchingChange?: (searching: boolean) => void
  // The OTW pill: opens the map's OTW card instead of arming the rail's own route fields.
  onOtw?: () => void
  // The searchable set the inline list ranks. Empty until the index arrives.
  stations: PickableStation[]
  onSelectStation: (field: 'from' | 'to', station: PickableStation) => void
  onClear: () => void
  /*
   * Reopens the trip card docked below, and whether it is currently collapsed.
   *
   * The control lives here rather than in the trip card because a collapsed
   * card has nowhere to put it: this row is the only thing still on screen.
   * Undefined on a build with no trip card, which renders nothing.
   */
  tripCollapsed?: boolean
  onExpandTrip?: () => void
  /*
   * The query's own settings, shown here rather than behind the fare pane.
   *
   * They belong beside the route they price: changing a payment method used to
   * mean opening a pane over the map, changing it, and closing the pane to see
   * the corridor redraw. Both stay visible before a pair resolves, because they
   * are standing settings and not a property of an answer.
   */
  criteria: FareCriteria
  onCriteriaChange: (criteria: FareCriteria) => void
  /*
   * The fetched pair's ids, for sharing and for the /fare link.
   *
   * The ids rather than the resolved stations: the search index omits TJ
   * topology-only halte, so a pair that prices perfectly well can leave
   * `endpoints` null. Same reasoning map-fare-sheet.tsx used when it built the
   * fare path from the query rather than from what the rows display.
   */
  pairFromId: string | null | undefined
  pairToId: string | null | undefined
}

// The collapsed head's own height. The margins around it live in the rail's
// wrapper; together they make up RAIL_PILL_RESERVED_PX (12 + 52 + 12 = 76),
// which is where the pane docks.
const PILL_HEIGHT_PX = 52
// Between the bar and OTW at rest. The bar fills the rest of the column (the
// card width below it, 432px), and grows to all of it when focused.
const OTW_ROW_GAP_PX = 8
// The OTW pill's insides: the icon's left inset centres it in the 52px square.
const OTW_ICON = 20
const OTW_PAD_L = (PILL_HEIGHT_PX - OTW_ICON) / 2
const OTW_GAP = 8
const OTW_PAD_R = 20
// Room for the OTW pill's shadow inside the clip that folds it away.
const SHADOW_ROOM_PX = 12

/*
 * Shared by both states so the card reads as the pill having grown rather than
 * as a different object replacing it.
 *
 * Translucent while it is a pill or a short route card — that reads as glass
 * over the map, matching the rest of the map's floating chrome. It turns opaque
 * for the search list, which is tall enough that the artwork behind it competes
 * with the station names for legibility. See SEARCH_SURFACE_CLASS.
 */
const SURFACE_CLASS = 'rounded-2xl bg-white/90 backdrop-blur shadow-lg'
const SEARCH_SURFACE_CLASS = 'rounded-2xl bg-white shadow-lg'

/*
 * One endpoint row's height, shared by both of its forms.
 *
 * A single constant because the row swaps between a button and an input when it
 * is armed, and the two drifted: an h-8 input against an h-7 button moved the
 * whole card 4px the moment a field took focus. Nothing below a focus ring
 * should change size.
 */
const ROW_H = 'h-8'

/*
 * One end of the drawn pair.
 *
 * Signed with the line's roundel rather than the station's own number: the fare
 * response carries no station numbers (there is no `fromNumber`/`toNumber` on
 * the wire), and PickableStation resolves lines, not positions. The line
 * roundel is what the rest of the fare UI — the route bar, the result card —
 * uses to sign a stop, so this stays consistent with them rather than inventing
 * a second vocabulary. A true M07-style station roundel needs the API to send
 * the number first.
 *
 * What an interchange shows depends on whether a route exists. Routed, the row
 * signs the one line the journey rides — which is a property of the JOURNEY,
 * not of the stop: Manggarai serves Lin Soekarno-Hatta, Lin Bogor and Lin
 * Cikarang, and signing it from the station's own display order put an airport
 * roundel over a Cikarang ride. Unrouted there is no such line to name, so the
 * row stacks the stop's own instead, because promoting whichever sorts first
 * reads as a claim about a route nobody has chosen yet. See
 * endpointRoundelLines.
 */
function EndpointRow({
  station,
  line: ridden,
  placeholder,
  emphasis = false,
  armed,
  enabled,
  onClick,
  query,
  onQueryChange,
  onCancel,
  label
}: {
  station: PickableStation | null
  /*
   * The line this end is boarded on or alighted from, and the operator running
   * it, when a journey has said. Null before one has, which stacks the stop's
   * own lines instead.
   *
   * The operator travels with the line because a journey can leave the stop's
   * own operator behind — a KCI entry whose ride is a TJ corridor would
   * otherwise draw a filled corridor roundel in the ringed rail style.
   */
  line: { line: Line, operator: string } | null
  placeholder: string
  emphasis?: boolean
  // This field is the one being filled: it becomes the text input, and the map
  // is armed to answer a tap with it.
  armed: boolean
  // The card is open. Rows stay mounted while it is closed so the collapse can
  // animate, and a control inside a zero-height box must not be reachable.
  enabled: boolean
  onClick: () => void
  query: string
  onQueryChange: (value: string) => void
  onCancel: () => void
  label: string
}) {
  const marks = endpointRoundelLines(station, ridden)
  const inputRef = useRef<HTMLInputElement>(null)
  // Focus on arming, not on mount: the row is mounted the whole time, and it is
  // becoming the input that should take the caret.
  useEffect(() => {
    if (armed) inputRef.current?.focus()
  }, [armed])

  /*
   * Armed, the row IS the search field.
   *
   * A separate input below the rows would ask the same question twice — the row
   * already names the endpoint being changed — and cost a duplicated row's
   * height in a column that has a pane docked under it.
   */
  if (armed) {
    return (
      <li className={clsx('flex items-center gap-2 min-w-0', ROW_H)}>
        <EndpointMark marks={marks} />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={e => onQueryChange(e.target.value)}
          // Escape backs out of the field rather than clearing it: the rider is
          // one key from where they were, and an emptied field they did not ask
          // for reads as the app losing their work.
          onKeyDown={e => e.key === 'Escape' && onCancel()}
          aria-label={label}
          /*
           * Armed and empty, the hint is that the map is live — the row's own
           * name already said which end this is, and "tap a station" is the
           * part a rider would not otherwise guess.
           */
          placeholder={station ? station.name : 'Ketik atau tap stasiun di peta'}
          className="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-slate-500"
        />
      </li>
    )
  }

  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        tabIndex={enabled ? 0 : -1}
        className={clsx(
          'flex items-center gap-2 min-w-0 w-full text-left rounded-lg -mx-1 px-1 cursor-pointer',
          ROW_H,
          // `ease`, not the ease-out the entrances use: a hover is a state
          // settling, not something arriving.
          'transition-colors duration-150 ease hover:bg-slate-50'
        )}
      >
        <EndpointMark marks={marks} />
        <span className={clsx(
          'text-sm truncate',
          emphasis ? 'font-semibold text-slate-800' : 'text-slate-700',
          !station && 'text-slate-500'
        )}
        >
          {station?.name ?? placeholder}
        </span>
      </button>
    </li>
  )
}

/*
 * The desktop rail's head: a fare affordance that becomes the drawn route's
 * summary.
 *
 * One element in two states rather than two elements swapping, because the
 * rider's eye is already on it when the pair completes — growing in place says
 * "your route went here", where a pill disappearing and a card appearing
 * somewhere else says nothing. It also means the pane below it only ever has
 * one thing to dock under.
 *
 * Desktop only. Phones keep the corner button and the floating chip, which suit
 * a viewport where the four corners are the only free space.
 */
export default function MapRailPill({
  endpoints,
  hasPair,
  fare,
  journey,
  hasError,
  isLoading,
  picking,
  onSwap,
  canSwap,
  onPick,
  onCancelPick,
  onSearchStation,
  onSearchingChange,
  onOtw,
  stations,
  onSelectStation,
  onClear,
  tripCollapsed,
  onExpandTrip,
  criteria,
  onCriteriaChange,
  pairFromId,
  pairToId
}: MapRailPillProps) {
  const reduced = useReducedMotion()
  /*
   * Each end's roundel, resolved from the journey rather than from the stop.
   *
   * The dictionary lookup happens here, once, rather than in each row: both
   * rows read the same `/operators` cache, and the rows are the wrong place to
   * learn that a line key is not a line.
   */
  const { line: lookupLine } = useLines()
  const boarding = boardingLineKeys(journey)
  /*
   * A key resolves to a roundel only when the dictionary knows it. Mid-deploy,
   * or against a service-worker cache holding a line the answer predates, the
   * lookup misses — and a key with no colour is not something to draw, so the
   * row falls back to the stop's own line rather than a blank circle.
   */
  const riddenOf = useCallback((key: string | null) => {
    const line = lookupLine(key ?? undefined)
    const operator = operatorOfLineKey(key)
    return line && operator ? { line, operator } : null
  }, [lookupLine])
  const riddenFrom = riddenOf(boarding.from)
  const riddenTo = riddenOf(boarding.to)
  /*
   * The card is open while there is anything to show: a complete pair, one end
   * of one, or a field being filled.
   *
   * Half a pair counts. Keying this on `hasPair` alone collapsed the card the
   * instant an origin was chosen — the rider picked a station and watched their
   * answer disappear, with the destination row that would finish the job going
   * with it.
   */
  const open = hasPair || picking !== null || endpoints.from !== null || endpoints.to !== null

  /*
   * The body's natural height, measured rather than transitioned.
   *
   * This is what lets the open/close animate on `transform` alone. The height
   * itself still changes — a search list is taller than two station rows — but
   * it changes when the CONTENT changes, not on every frame of a collapse, so
   * layout runs once instead of a dozen times with ~50 rows mounted.
   *
   * ResizeObserver rather than an effect on `picking`: the height also settles
   * as results come back and as a long station name wraps, and only the element
   * knows when it has stopped moving.
   */
  /*
   * The search query, owned here because two children need it: the armed row
   * renders it (the row IS the input) and the list below ranks against it.
   */
  const [query, setQuery] = useState('')
  // Fresh per field. Carrying a query from the origin into the destination
  // would open the second field already filtered by the first one's answer.
  useEffect(() => setQuery(''), [picking])

  const farePath = buildFarePath(pairFromId, pairToId, criteria)

  // The idle bar's station search: its own query, and whether its list is out.
  const [stationQuery, setStationQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const rowRef = useRef<HTMLDivElement>(null)
  // The OTW label's own width, so the pill animates to an exact number.
  const labelRef = useRef<HTMLSpanElement>(null)
  const [labelWidth, setLabelWidth] = useState(0)
  const otwIdleWidth = labelWidth ? OTW_PAD_L + OTW_ICON + OTW_GAP + labelWidth + OTW_PAD_R : PILL_HEIGHT_PX
  useLayoutEffect(() => {
    const label = labelRef.current
    if (!label) return
    const measure = () => setLabelWidth(label.getBoundingClientRect().width)
    measure()
    void document.fonts?.ready.then(measure)
  }, [])
  /*
   * The dropdown's two phases: mounted (the list exists) and open (the clip is
   * out). Opening mounts first and opens a frame later so there is a closed
   * state to animate from; closing shuts the clip and unmounts on its
   * transitionend (at once under reduced motion, where none fires).
   */
  const [searchMounted, setSearchMounted] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  useEffect(() => {
    if (searching) {
      setSearchMounted(true)
      return
    }
    setSearchOpen(false)
    if (reduced) setSearchMounted(false)
  }, [searching, reduced])
  useEffect(() => {
    onSearchingChange?.(searchMounted)
  }, [searchMounted, onSearchingChange])
  const searchBodyRef = useRef<HTMLDivElement>(null)
  const [searchBodyHeight, setSearchBodyHeight] = useState(0)
  useLayoutEffect(() => {
    const el = searchBodyRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setSearchBodyHeight(el.getBoundingClientRect().height)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [searchMounted])
  // Opens once the list has a height, so the slide starts from its own top
  // edge rather than from nothing.
  const measuredOpen = searching && searchMounted && searchBodyHeight > 0
  useEffect(() => {
    if (!measuredOpen || searchOpen) return
    // Make the browser commit the closed offset before opening: on a first
    // mount the list's height can land in the same frame, and the slide would
    // start from where it ends.
    searchBodyRef.current?.getBoundingClientRect()
    let inner = 0
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setSearchOpen(true))
    })
    return () => {
      cancelAnimationFrame(outer)
      cancelAnimationFrame(inner)
    }
  }, [measuredOpen, searchOpen])
  // The query clears once the list has closed (below), so it does not swap
  // from results to suggestions mid-collapse.
  const stopSearching = () => setSearching(false)
  useEffect(() => {
    if (!searchMounted) setStationQuery('')
  }, [searchMounted])
  // A route starting closes the station search.
  useEffect(() => {
    if (open) stopSearching()
  }, [open])

  /*
   * Replay the body's fade when it swaps between the search list and the fare
   * row.
   *
   * By hand rather than with a `key`: both arms render into the same slot, so
   * React reconciles them as one element and a CSS animation on it never
   * restarts. Rewinding the running animation is what does it. Empty under
   * reduced motion, where app.css sets `animation: none`.
   */
  const bodyFadeRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    for (const animation of bodyFadeRef.current?.getAnimations() ?? []) {
      animation.currentTime = 0
      animation.play()
    }
  }, [picking])

  const bodyRef = useRef<HTMLDivElement>(null)
  const [bodyHeight, setBodyHeight] = useState(0)
  useLayoutEffect(() => {
    const el = bodyRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setBodyHeight(el.getBoundingClientRect().height)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div ref={rowRef} className="w-full flex items-start">
      {/*
      * 320px at rest, the full column while searching or carrying a route card
      * (the width the cards below share). OTW rides on its right edge, past the
      * column if it has to.
      */}
      <div
        className={clsx('shrink-0 overflow-hidden', !reduced && 'transition-[width] duration-200 ease-ios-spring', picking || searchMounted ? SEARCH_SURFACE_CLASS : SURFACE_CLASS)}
        style={{ width: open || searching ? '100%' : `calc(100% - ${otwIdleWidth + OTW_ROW_GAP_PX}px)` }}
      >
        {/*
        * The idle row keeps its height in both states and turns into the card's
        * header, so nothing jumps as the rows below it open.
        */}
        {/*
        * The head is a row, not one button, because while picking its icon is a
        * control of its own. Nesting a button inside a button is invalid, so the
        * two are siblings and the title takes the remaining width.
        */}
        <div
          style={{ height: PILL_HEIGHT_PX }}
          className={clsx(
            'flex items-center gap-3 px-4',
            // Rounded on its own only while it IS the whole surface; once the card
            // is open it is the top of a taller box.
            open ? 'rounded-t-2xl' : 'rounded-2xl'
          )}
        >
          {/*
          * One fixed slot for both icons, so the title beside it never moves.
          *
          * The two used to swap as siblings of different widths — a w-5 glyph
          * for a w-8 button — which shifted the label sideways the instant a
          * field was armed. They now stack in the same box and cross-fade: the
          * magnifier is decoration and the X is a control, but the rider should
          * only ever see one thing become the other in place.
          */}
          <span className="relative w-8 h-8 -ml-1.5 shrink-0">
            <button
              type="button"
              /*
             * The way out of search for anyone not reaching for Escape.
             *
             * Backs out of the FIELD only — whatever is already picked stays.
             * Clearing the route is the fare row's X, a different verb that
             * deserves its own control; one X meaning both would make an
             * accidental tap while editing a destination throw away the origin
             * too.
             */
              onClick={onCancelPick}
              aria-label="Tutup pencarian stasiun"
              // Untabbable and inert when there is no search to close, so the
              // slot is a plain icon the rest of the time.
              tabIndex={picking ? 0 : -1}
              aria-hidden={!picking}
              className={clsx(
                'absolute inset-0 rounded-full flex items-center justify-center text-slate-600',
                'transition-[opacity,transform,background-color] duration-150 ease-out',
                picking
                  ? 'opacity-100 hover:bg-slate-100 cursor-pointer active:scale-[0.97]'
                  : 'opacity-0 pointer-events-none scale-90'
              )}
            >
              <XIcon weight="bold" className="w-5 h-5" />
            </button>
            <MagnifyingGlassIcon
              weight="bold"
              aria-hidden
              className={clsx(
                'absolute inset-0 m-auto w-5 h-5 text-slate-500 pointer-events-none',
                'transition-[opacity,transform] duration-150 ease-out',
                picking ? 'opacity-0 scale-90' : 'opacity-100'
              )}
            />
          </span>

          {open
            ? (
                <button
                  type="button"
                  /*
               * Arms the origin, drawn pair or not.
               *
               * It used to open the fare pane once a pair existed, under the label
               * "Ubah rute" — which was never true: the rows directly below are how
               * a route gets changed. Now that the criteria, the options, the
               * share and the /fare link all live in this column, the
               * pane has nothing of its own left to show on desktop, so there is
               * nothing for this to open. Starting a new search is what a rider
               * reaching for the card's title actually wants, and it is what the
               * magnifier beside it has always promised.
               *
               * Inert while picking: the search below is already the answer to
               * "what do you want to change", and re-arming the origin from here
               * would yank a rider mid-way through choosing a destination.
               */
                  onClick={() => onPick('from')}
                  disabled={picking !== null}
                  aria-label="Cari rute lain"
                  className={clsx(
                    'flex-1 min-w-0 h-full flex items-center text-left',
                    picking
                      ? 'cursor-default'
                      : 'cursor-pointer transition-transform duration-150 ease-out active:scale-[0.99]'
                  )}
                >
                  <span className="font-bold text-base text-slate-800 truncate">
                    {hasPair ? 'Cari rute lain' : 'Cek rute dan tarif'}
                  </span>
                </button>
              )
            : (
                <input
                  type="search"
                  value={stationQuery}
                  onChange={e => setStationQuery(e.target.value)}
                  onFocus={() => setSearching(true)}
                  onBlur={(e) => {
                  // Picking a row moves focus into the list; anything else closes it.
                    if (!rowRef.current?.contains(e.relatedTarget as Node | null)) stopSearching()
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      stopSearching()
                      e.currentTarget.blur()
                    }
                  }}
                  placeholder="Cari stasiun"
                  aria-label="Cari stasiun di peta"
                  className="flex-1 min-w-0 h-full bg-transparent font-bold text-base text-slate-800 placeholder:text-slate-800 focus:placeholder:text-slate-500 outline-none"
                />
              )}
        </div>

        {/*
          * The station search opens like the route card below it: the clip
          * carries the height (measured, never transitioned from auto) and the
          * contents slide down inside it on the same spring; closing reverses
          * both, and the list stays mounted until the clip has shut.
          */}
        {!open && searchMounted
          ? (
              <div
                className={clsx('overflow-hidden', !reduced && 'transition-[height] duration-200 ease-ios-spring')}
                style={{ height: searchOpen ? searchBodyHeight : 0 }}
                onTransitionEnd={(e) => {
                  if (e.target === e.currentTarget && !searchOpen) setSearchMounted(false)
                }}
              >
                <div
                  ref={searchBodyRef}
                  className={clsx(!reduced && 'transition-transform duration-200 ease-ios-spring will-change-transform')}
                  style={{ transform: searchOpen || reduced ? 'translateY(0)' : `translateY(-${searchBodyHeight}px)` }}
                >
                  <div className="border-t border-slate-100">
                    {(() => {
                      const pick = (stationId: string) => {
                        stopSearching()
                        ;(document.activeElement as HTMLElement | null)?.blur()
                        recordRecent({ type: 'STATION', id: stationId })
                        onSearchStation?.(stationId)
                      }
                      const list = (
                        <StationSearchList
                          field="from"
                          stations={stations}
                          query={stationQuery}
                          current={null}
                          onSelect={station => pick(station.id)}
                        />
                      )
                      // Under two letters: Temukan's saved and recent stations; then its ranked matches.
                      return stationQuery.trim().length < 2
                        ? <MapSearchSuggestions onSelect={id => pick(id)} fallback={list} />
                        : <MapSearchResults query={stationQuery} onSelect={id => pick(id)} />
                    })()}
                  </div>
                </div>
              </div>
            )
          : null}

        {/*
        * Two animations, because they do different jobs.
        *
        * The grid track carries the HEIGHT. `1fr`/`0fr` is the only way to reach
        * a content-sized height without hard-coding a pixel number, and the card
        * is content-sized by nature: two station rows or a search list. It is a
        * layout property, so it is the expensive half — kept short, and the only
        * thing on this path.
        *
        * The content carries the MOVEMENT, on transform and opacity alone, which
        * is what the eye actually reads as the card opening. That half is
        * composited.
        *
        * Both run on --ease-ios-spring at 200ms, the same curve and duration as
        * .map-popover-enter and the rest of the map's chrome — a card on its own
        * curve is what made this feel foreign to the app around it.
        */}
        <div
        // The clipping window. `height` is the one layout property here and it
        // is set from a measurement, not transitioned — so opening and closing
        // never put the body's ~50 search rows back through layout.
          className={clsx('overflow-hidden', !reduced && 'transition-[height] duration-200 ease-ios-spring')}
          style={{ height: open ? bodyHeight : 0 }}
        >
          <div
            ref={bodyRef}
            className={clsx(!reduced && 'transition-transform duration-200 ease-ios-spring will-change-transform')}
            style={{
            /*
             * The body slides up behind the window's edge rather than being
             * squashed by it. Composited, so the rows inside are moved as a
             * finished layer instead of re-laid-out every frame — which is what
             * the grid-template-rows version was doing, with a search list
             * mounted, twelve times a collapse.
             */
              transform: open || reduced ? 'translateY(0)' : `translateY(-${bodyHeight}px)`
            }}
          >
            {/* pt-3, not pt-1: the roundels are taller than a text row, and at a
              tighter top padding the first one's ring was shaved by the card's
              own overflow-hidden. */}
            <div className="px-4 pb-3 pt-3 border-t border-slate-100">
              {/*
              * The rows and the control that reverses them, in one positioned
              * box. The button sits at the right edge straddling both rows —
              * the same place the fare panel puts its own swap, so the two
              * surfaces name the action the same way — rather than on the
              * connector line, where an up-down arrow described a round trip
              * instead of an action.
              */}
              <div className="relative">
                <ol className="flex flex-col py-1 pr-9">
                  <EndpointRow
                    station={endpoints.from}
                    line={riddenFrom}
                    placeholder="Dari mana?"
                    armed={picking === 'from'}
                    enabled={open}
                    onClick={() => onPick('from')}
                    query={query}
                    onQueryChange={setQuery}
                    onCancel={onCancelPick}
                    label="Cari stasiun keberangkatan"
                  />
                  {/*
                * Centred on the roundel column rather than nudged with padding:
                * the arrow marks the line between the two stops, so it has to
                * sit under the mark it joins whatever width that mark is.
                *
                * It stays a plain one-way arrow, and swapping lives out at the
                * card's edge instead. An up-and-down glyph on the line BETWEEN
                * the two stops reads as the trip itself being a round trip —
                * this row's job is to say which way the journey runs.
                */}
                  <li aria-hidden className="flex items-center h-3">
                    <span className={clsx(ROUNDEL_COL, 'flex justify-center')}>
                      <ArrowDownIcon weight="bold" className="w-3 h-3 text-slate-300" />
                    </span>
                  </li>
                  <EndpointRow
                    station={endpoints.to}
                    line={riddenTo}
                    placeholder="Mau ke mana?"
                    emphasis
                    armed={picking === 'to'}
                    enabled={open}
                    onClick={() => onPick('to')}
                    query={query}
                    onQueryChange={setQuery}
                    onCancel={onCancelPick}
                    label="Cari stasiun tujuan"
                  />
                </ol>
                <button
                  type="button"
                  onClick={onSwap}
                  aria-label="Tukar stasiun asal dan tujuan"
                  /*
                 * Inert rather than absent while there is nothing to swap. A
                 * control that appeared as the pair completed would pop in at
                 * exactly the moment the rider's eye is on the fare landing.
                 */
                  disabled={!canSwap}
                  tabIndex={open && canSwap ? 0 : -1}
                  className={clsx(
                    'absolute right-0 top-1/2 -translate-y-1/2',
                    'w-8 h-8 rounded-full flex items-center justify-center',
                    'transition-[background-color,transform,color] duration-150 ease',
                    canSwap
                      ? 'text-slate-600 cursor-pointer hover:bg-slate-100 active:scale-90'
                      : 'text-slate-300 cursor-default'
                  )}
                >
                  <ArrowsDownUpIcon weight="bold" className="w-4 h-4" />
                </button>
              </div>

              {/*
              * Search replaces the fare line rather than stacking under it: a
              * total for the pair you are halfway through changing is answering
              * a question nobody asked, and the column has to stay short enough
              * not to bury the pane docked below.
              */}
              {/*
              * Faded on every swap. Same reasoning as the trip card below: this
              * body sits inside an animating height, and without the fade the
              * box glided while a whole search list appeared instantly inside
              * it. Restarted by hand for the same reason — see bodyFadeRef.
              */}
              <div ref={bodyFadeRef} className="content-fade">
                {picking
                  ? (
                      <div className="-mx-4 border-t border-slate-100">
                        <StationSearchList
                        /*
                         * NOT keyed on `picking`. Remounting per field reset the
                         * staged mount, so switching fields replayed the 12-row
                         * cap and the list visibly snapped to full height. The
                         * list resets its own scroll on the field instead.
                         */
                          field={picking}
                          stations={stations}
                          query={query}
                          current={picking === 'from' ? endpoints.from : endpoints.to}
                          onSelect={station => onSelectStation(picking, station)}
                        />
                      </div>
                    )
                  : (
                      <>
                        {/*
                      * The query's settings, above the answer they produce.
                      *
                      * No layout prop any more: CriteriaBar is one button that
                      * opens a sheet, so it fits this px-4 card the same as it
                      * fits the wider panels. It used to need `wrap` here to
                      * stop its chip rail bleeding -mx-8 px-8 into padding this
                      * card does not have.
                      */}
                        <CriteriaBar criteria={criteria} onChange={onCriteriaChange} />

                        {/*
                        * The answer, and the two things a rider does with it.
                        *
                        * Last in the card rather than first: the rows above ask
                        * where you are going and how you are paying, and this is
                        * what they add up to — so it sits at the foot of the card,
                        * directly above the trip card that breaks it down. That
                        * also puts the clear and the expand at the column's waist,
                        * where the two cards meet, instead of stranding them
                        * mid-way up with settings below them.
                        */}
                        <div className="mt-3 flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                          <div className="flex items-center min-w-0">
                            <FareSummary fare={fare} hasError={hasError} isLoading={isLoading} />
                          </div>
                          <div className="flex items-center shrink-0 -mr-1.5">
                            {/*
                            * Renders nothing without a pair, so it costs no width
                            * on the empty card — see FareShareButton.
                            */}
                            <span className="flex items-center text-slate-700 [&>button]:w-9 [&>button]:h-9 [&_svg]:w-4 [&_svg]:h-4">
                              <SaveRouteButton fromId={pairFromId} toId={pairToId} />
                              <FareShareButton fromId={pairFromId} toId={pairToId} criteria={criteria} />
                            </span>
                            {/*
                            * Brings the trip card back, and is here only while it
                            * is away — expanded, that card's own chevron is the
                            * control, and two carets pointing at each other is a
                            * toggle the rider has to decode rather than an
                            * affordance.
                            */}
                            {tripCollapsed && onExpandTrip
                              ? (
                                  <button
                                    type="button"
                                    onClick={onExpandTrip}
                                    aria-label="Tampilkan panel rute"
                                    aria-expanded={false}
                                    tabIndex={hasPair ? 0 : -1}
                                    className="rounded-full flex items-center justify-center w-9 h-9 text-slate-700 cursor-pointer shrink-0 transition-[background-color,transform] duration-150 ease hover:bg-slate-100 active:scale-[0.97]"
                                  >
                                    <CaretDownIcon weight="bold" className="w-4 h-4" />
                                  </button>
                                )
                              : null}
                            <button
                              type="button"
                              onClick={onClear}
                              aria-label="Hapus rute dari peta"
                              // Untabbable while collapsed: the rows are still in the
                              // DOM so they can animate, and a hidden control in the
                              // tab order is a focus trap the rider cannot see.
                              tabIndex={hasPair ? 0 : -1}
                              className="rounded-full flex items-center justify-center w-9 h-9 text-slate-700 cursor-pointer shrink-0 transition-[background-color,transform] duration-150 ease hover:bg-slate-100 active:scale-[0.97]"
                            >
                              <XIcon weight="bold" className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {/*
                        * Out to the fare page proper.
                        *
                        * /fare owns the canonical URL — it is the one that is
                        * SEO-decorated, OG-imaged and sitemapped — so this card
                        * has to offer a way there rather than being a dead end.
                        * It was the last thing the desktop pane still carried
                        * alone; with it here the pane has nothing of its own.
                        */}
                        {farePath
                          ? (
                              <Link
                                to={farePath}
                                className="mt-2 flex items-center justify-center gap-1.5 text-xs font-semibold text-slate-600 cursor-pointer transition-colors duration-150 ease hover:text-slate-700"
                              >
                                Buka halaman tarif
                                <ArrowSquareOutIcon weight="bold" className="w-3.5 h-3.5" />
                              </Link>
                            )
                          : null}
                      </>
                    )}
              </div>
            </div>
          </div>
        </div>
      </div>
      {/*
      * The route search, where "Cek rute dan tarif" was. Beside the bar while it
      * is a search; just its icon while the station search is open (the bar
      * grows into the room); folds away once a route card takes the column.
      */}
      {/*
        * The clip is what folds the pill away, so it gets 12px of padding for the
        * pill's shadow to fall inside, taken back by negative margins (the 8px
        * gap is the left margin's remainder). Without it the shadow was cut off
        * square at the button's own edges.
        */}
      <div
        className={clsx('shrink-0 overflow-hidden p-3 -my-3 -mr-3 transition-[max-width,opacity,margin] duration-200 ease-ios-spring', open ? 'opacity-0' : 'opacity-100')}
        style={{ maxWidth: open ? 0 : 160, marginLeft: open ? -SHADOW_ROOM_PX * 2 : OTW_ROW_GAP_PX - SHADOW_ROOM_PX }}
      >
        <button
          type="button"
          onClick={() => (onOtw ? onOtw() : onPick('from'))}
          tabIndex={open ? -1 : 0}
          aria-label="OTW: cek rute dan tarif"
          /*
           * One property animates: the width, between two exact numbers. The icon
           * sits 16px in either way, which is dead centre at the 52px square, so
           * it never moves; the label is clipped by the closing edge and fades
           * out early rather than squeezing.
           */
          style={{
            height: PILL_HEIGHT_PX,
            width: searching ? PILL_HEIGHT_PX : otwIdleWidth
          }}
          className={clsx(
            'relative overflow-hidden rounded-2xl shadow-lg bg-[#F55875] text-white font-bold cursor-pointer whitespace-nowrap',
            'transition-[width,transform] duration-200 ease-ios-spring active:scale-[0.97]'
          )}
        >
          <NavigationArrowIcon weight="bold" mirrored aria-hidden className="absolute top-1/2 -translate-y-1/2 w-5 h-5" style={{ left: OTW_PAD_L }} />
          <span
            ref={labelRef}
            aria-hidden
            className={clsx('absolute top-1/2 -translate-y-1/2 transition-opacity ease-linear', searching ? 'opacity-0 duration-[90ms]' : 'opacity-100 duration-150 delay-75')}
            style={{ left: OTW_PAD_L + OTW_ICON + OTW_GAP }}
          >
            OTW
          </span>
        </button>
      </div>
    </div>
  )
}
