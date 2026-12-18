import type { FareResult, TripResult } from '@commute/schemas'
import type { StandardResponse } from '@schema/response'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { fetcher } from 'utils/fetcher'
import { useSearchables } from '~/hooks/use-searchables'
import {
  DEFAULT_FARE_CRITERIA,
  criteriaToPersist,
  readFareCriteria,
  writeFareCriteria,
  type FareCriteria
} from 'utils/fare-criteria'
import { FARE_SWR_CONFIG, tripApiUrl } from 'utils/fare-api'
import { isStaleDeparture, msUntilDepartureStale } from 'utils/departure-time'
import { recordRecentRoute } from 'utils/recents'
import { resolveStationId, toPickableStations, type PickableStation } from './pickable-station'
import { FARE_PAGE_TITLE } from '~/lib/page-titles'

/** Leading words of the tab title on the surfaces that own one. */
const DOCUMENT_TITLE_PREFIX = 'Cek Tarif'

// /fare's title before a pair is picked. Lives in page-titles.ts, shared with
// the middleware, because Google indexes the rendered title.
export { FARE_PAGE_TITLE }

export interface FareQueryOptions {
  // Station ids to preselect, from a `/fare?from=&to=` deep link. Applied once,
  // the first time at least one side resolves — see deepLinkApplied. The search
  // sheet passes nothing: coupling it to the router's search params would let
  // unrelated param changes stomp the user's selection.
  initialPair?: { fromId: string | null, toId: string | null }
  /*
   * Externally-owned pair. The hook stops holding the pair itself: origin and
   * destination resolve from these ids, and a pick or swap reports through
   * onStateChange instead of setting local state.
   *
   * The map needs this because the pair has three writers there — the picker, a
   * station tap on the canvas, and the chip's clear — and its copy must outlive
   * the fare sheet, which unmounts on close.
   *
   * Mutually exclusive with initialPair: a controlled pair is never a one-shot
   * seed, so the deep-link latch is skipped entirely.
   */
  controlledPair?: { fromId: string | null, toId: string | null }
  // Called whenever the pair or criteria change, so the caller can mirror both
  // into the URL. Only /fare does this. One callback rather than two because
  // they share a query string: writing either separately clobbers the other.
  onStateChange?: (fromId: string | null, toId: string | null, criteria: FareCriteria) => void
  // Criteria named by the incoming URL, which beat stored preferences for this
  // visit. Applied once, like initialPair.
  initialCriteria?: Partial<FareCriteria>
  // Whether to drive document.title from the selection. On for the standalone
  // routes, where the title is the page's; off in the search sheet, which owns
  // its own title.
  syncDocumentTitle?: boolean
}

/*
 * Still a union, though only `/_internal/trips` is ever asked.
 *
 * `FareResult` is the wire shape of a body cached before the app stopped
 * calling `/fares` — the API's KV holds one for 20 hours, SWR persists them to
 * IndexedDB and the service worker caches them too — so a live answer is a
 * TripResult while a warm one may not be. `journeysOf` is what flattens the
 * difference; see there.
 */
export interface FareQuery<TResult = FareResult | TripResult> {
  origin: PickableStation | null
  destination: PickableStation | null
  /*
   * The pair the fare is actually fetched for, as raw station ids.
   *
   * Not the same thing as `origin`/`destination` being set: those are resolved
   * against the search index for display, and the index legitimately omits some
   * stops (TJ topology-only halte). So an id can price correctly while its field
   * still reads "Pilih stasiun" — gate anything about the *fare* on these, and
   * only anything about the station's name on the resolved objects.
   */
  pairFromId: string | null
  pairToId: string | null
  pickerTarget: 'origin' | 'destination'
  pickerOpen: boolean
  openPickerFor: (target: 'origin' | 'destination') => void
  // Set the target without raising the dialog — see the implementation.
  aimPickerAt: (target: 'origin' | 'destination') => void
  closePicker: () => void
  /*
   * Fill an end. `target` beats `pickerTarget` when given: the search page
   * picks and aims in one handler ("Dari Sini"), and aiming first would leave
   * this reading the target from before that render.
   */
  handleSelect: (station: PickableStation, target?: 'origin' | 'destination') => void
  handleSwap: () => void
  // Empty both ends, for a surface that backs out of route picking.
  resetPair: () => void
  // Fill both ends in one go, for a recent route tapped back into the selector.
  // Two handleSelect calls in one tick would each read the pair from before.
  setPair: (origin: PickableStation, destination: PickableStation) => void
  pickableStations: PickableStation[]
  criteria: FareCriteria
  setCriteria: (criteria: FareCriteria) => void
  /* Either shape: `/fares` answers with one route, `/_internal/trips` with
   * several. FareResultCard normalises the two via journeysOf. */
  fare: StandardResponse<TResult> | undefined
  error: unknown
  isLoading: boolean
}

// The fare query state machine, shared by the /fare route and the search sheet's
// route mode. Owns the station pair, the picker, and the fare fetch; renders
// nothing. Both call sites go through the same useSWR key, so SWR dedupes across
// them.
export function useFareQuery({
  initialPair,
  controlledPair,
  onStateChange,
  initialCriteria,
  syncDocumentTitle = false
}: FareQueryOptions = {}): FareQuery {
  const controlled = controlledPair !== undefined
  // The prebuilt search index, shared with the search sheet through the same
  // SWR key, so opening both surfaces costs one fetch. It carries everything
  // the picker needs — see pickable-station.ts.
  const { searchables } = useSearchables()
  // Only used when uncontrolled; a controlled caller owns the pair and these
  // stay null. Resolution of the controlled ids happens below, once the station
  // index has been built.
  const [originState, setOriginState] = useState<PickableStation | null>(null)
  const [destinationState, setDestinationState] = useState<PickableStation | null>(null)
  // Which field is being picked never resets on close, so the picker title
  // stays correct while the dialog animates out.
  const [pickerTarget, setPickerTarget] = useState<'origin' | 'destination'>('origin')
  const [pickerOpen, setPickerOpen] = useState(false)

  /*
   * Criteria start at the defaults and are replaced by stored preferences after
   * mount — never read storage in a useState initializer: first paint must not
   * depend on it.
   *
   * `criteriaReady` gates the fare fetch. Without it a deep-linked pair resolves
   * against the default criteria, fires a request, and then fires a second one
   * the moment the stored criteria land — showing the rider a price under a
   * payment method they did not choose, however briefly.
   */
  const [criteria, setCriteriaState] = useState<FareCriteria>(DEFAULT_FARE_CRITERIA)
  const [criteriaReady, setCriteriaReady] = useState(false)
  const criteriaFromUrl = useRef(initialCriteria)

  useEffect(() => {
    // The URL wins over storage for this visit: following a shared fare link
    // must show the sender's number, and an ?operator= entry point must open
    // already scoped. Deliberately not written back — reading someone else's
    // link should not silently change your own default. setCriteria enforces
    // the other half of that, via criteriaToPersist.
    setCriteriaState({ ...readFareCriteria(), ...criteriaFromUrl.current })
    setCriteriaReady(true)
  }, [])

  /*
   * Keep the handlers below memoized. FarePanel stays mounted, just hidden,
   * behind the search sheet's mode toggle, so plain declarations hand it a new
   * prop surface on every keystroke typed in STATION mode and re-render a panel
   * nobody is looking at.
   */
  const openPickerFor = useCallback((target: 'origin' | 'destination') => {
    setPickerTarget(target)
    setPickerOpen(true)
  }, [])
  /*
   * Aim the picker without opening the dialog.
   *
   * The map's desktop rail searches inline, so it needs the target — which is
   * what handleSelect reads to decide which end a station fills — without the
   * full-screen sheet that openPickerFor also raises. Opening that over a rail
   * on a desktop map would cover the map the rider is picking from.
   */
  const aimPickerAt = useCallback((target: 'origin' | 'destination') => {
    setPickerTarget(target)
  }, [])
  const closePicker = useCallback(() => setPickerOpen(false), [])

  // No filtering needed: the index is already Jabodetabek-only and excludes the
  // topology-only stops (TJ feeder/non-BRT) that would balloon the picker to
  // ~2,300 rows.
  const allPickableStations = useMemo(
    () => toPickableStations(searchables),
    [searchables]
  )

  // The operator criterion narrows what the picker offers. Deep links resolve
  // against the UNFILTERED list below, so a stored filter can never make a
  // shared link fail to open.
  const pickableStations = useMemo(
    () => (criteria.operator
      ? allPickableStations.filter(station => station.operator === criteria.operator)
      : allPickableStations),
    [allPickableStations, criteria.operator]
  )

  /*
   * Controlled ids resolved into stations for display. Against the UNFILTERED
   * list, like the deep-link latch: a stored operator filter must never make an
   * already-chosen endpoint vanish from its own field.
   *
   * A null here is not necessarily an error — the id can be real while the
   * search index is still loading, or while it legitimately does not carry that
   * stop. The fare fetch keys on the raw ids below for exactly that reason.
   */
  const controlledOrigin = useMemo(
    () => (controlledPair?.fromId ? resolveStationId(allPickableStations, controlledPair.fromId) : null),
    [allPickableStations, controlledPair?.fromId]
  )
  const controlledDestination = useMemo(
    () => (controlledPair?.toId ? resolveStationId(allPickableStations, controlledPair.toId) : null),
    [allPickableStations, controlledPair?.toId]
  )
  const origin = controlled ? controlledOrigin : originState
  const destination = controlled ? controlledDestination : destinationState

  // Declared after the pair is derived, not up with the other memoized handlers:
  // it reports the current pair alongside the new criteria, and under the
  // controlled-pair model that pair only exists once the ids above resolve.
  const setCriteria = useCallback((next: FareCriteria) => {
    setCriteriaState(next)
    // Persist what the rider chose, not what the URL handed them — otherwise
    // the first criteria change on an ?operator= link would bake that scope
    // into their own stored preference. criteriaFromUrl is a ref, so this stays
    // out of the dep array and the callback keeps its stable identity.
    writeFareCriteria(criteriaToPersist(next, criteriaFromUrl.current))
    onStateChange?.(origin?.id ?? null, destination?.id ?? null, next)
  }, [onStateChange, origin?.id, destination?.id])

  /*
   * A picked departure follows the clock once it has passed.
   *
   * parseFareCriteria already drops a stale instant on the way IN, so a stored
   * 08.40 never comes back tomorrow. What it cannot cover is the page staying
   * open across the boundary: pick 19.40, leave the tab, and at 20.00 the chip
   * still reads 19.40 while the request underneath prices a departure nobody
   * can board. This is the same rule applied to a session that outlives its own
   * choice.
   *
   * Timed to the end of the current slot rather than polled by the minute. The
   * slot is the grid the cache can distinguish (see DEPARTURE_SLOT_MINUTES), so
   * a departure is genuinely valid until its slot ends and a finer tick would
   * spend wakeups to learn nothing. Re-arms whenever fareTime changes, which
   * includes its own reset to `'now'`.
   *
   * Through setCriteria, not setCriteriaState: that persists the correction and
   * fires onStateChange, so /fare's URL drops its own stale `?at=` instead of
   * leaving a shareable link to a train that has gone.
   *
   * visibilitychange as well as the timer, because a backgrounded tab's timers
   * are throttled and "switch away, come back later" is the common shape of
   * this. Both paths re-check rather than assume — a timer that fired early
   * must not reset a departure that is still good.
   */
  const fareTime = criteria.fareTime
  useEffect(() => {
    if (fareTime === 'now') return

    const refresh = () => {
      if (!isStaleDeparture(fareTime)) return false
      setCriteria({ ...criteria, fareTime: 'now' })
      return true
    }
    // Already overtaken by the time this mounted — a tab restored from the
    // background, or criteria that arrived from a URL mid-slot.
    if (refresh()) return

    // The boundary arithmetic lives in departure-time.ts, where it is tested
    // against a fixed clock rather than only through this effect.
    const dueIn = msUntilDepartureStale(fareTime)
    if (dueIn === null) return
    const timer = window.setTimeout(refresh, dueIn)

    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [fareTime, criteria, setCriteria])

  // Deep link applies once, not on every change of the incoming pair.
  // onPairChange rewrites the query string as the user picks stations, which
  // feeds back into initialPair on the /fare route — without the latch a pick
  // would be immediately overwritten by the params it had just written.
  const deepLinkApplied = useRef(false)
  const fromId = initialPair?.fromId ?? null
  const toId = initialPair?.toId ?? null

  useEffect(() => {
    // A controlled pair is the caller's live state, not a seed to apply once.
    if (controlled) return
    if (deepLinkApplied.current) return
    if ((!fromId && !toId) || allPickableStations.length === 0) return

    // Apply whichever side resolves: a to-only link fills the destination and
    // leaves the origin to the picker, and a full link with one bogus id still
    // applies the valid half rather than nothing.
    const fromStation = fromId ? resolveStationId(allPickableStations, fromId) : null
    const toStation = toId ? resolveStationId(allPickableStations, toId) : null
    if (!fromStation && !toStation) return

    deepLinkApplied.current = true
    if (fromStation) setOriginState(fromStation)
    if (toStation) setDestinationState(toStation)
  }, [allPickableStations, fromId, toId, controlled])

  // "Cek Tarif Bekasi ke Blok A - Commute". /fare is the only titled surface.
  useEffect(() => {
    if (!syncDocumentTitle) return
    if (origin && destination) {
      document.title = `${DOCUMENT_TITLE_PREFIX} ${origin.name} ke ${destination.name} - Commute`
    } else {
      document.title = FARE_PAGE_TITLE
    }
  }, [origin, destination, syncDocumentTitle])

  /*
   * Built through the shared helpers so this key is byte-identical to the map's
   * — the two surfaces must share one SWR entry, or the chip and the sheet can
   * show different prices for one route.
   *
   * Keyed on the controlled ids rather than the resolved stations: those ids can
   * arrive before the search index does (a /map?from=&to= deep link), and the
   * price must not wait on the picker's data.
   */
  const keyFromId = controlled ? controlledPair?.fromId ?? null : origin?.id ?? null
  const keyToId = controlled ? controlledPair?.toId ?? null : destination?.id ?? null
  const fareUrl = criteriaReady ? tripApiUrl(keyFromId, keyToId, criteria) : null
  const { data: fare, error, isLoading }
    = useSWR<StandardResponse<FareResult | TripResult>>(fareUrl, fetcher, FARE_SWR_CONFIG)

  // A pair becomes a recent once it has actually answered, not on every pick:
  // a half-made selection or a failed lookup is not a trip worth offering back.
  const answered = fare?.data !== undefined
  useEffect(() => {
    if (answered && keyFromId && keyToId && keyFromId !== keyToId) {
      recordRecentRoute({ from: keyFromId, to: keyToId })
    }
  }, [answered, keyFromId, keyToId])

  /*
   * The one place the pair moves. Uncontrolled keeps the both-ends guard it has
   * always had: /fare's writeUrl is the consumer, and a half pair there is a
   * deep-link state rather than a pick. Controlled always reports, because the
   * caller IS the store — a half pair has to reach it or a single-ended pin
   * would never draw.
   */
  const commitPair = useCallback((
    nextOrigin: PickableStation | null,
    nextDestination: PickableStation | null
  ) => {
    if (!controlled) {
      setOriginState(nextOrigin)
      setDestinationState(nextDestination)
    }
    const bothEnds = nextOrigin !== null && nextDestination !== null
    if (controlled || bothEnds) {
      onStateChange?.(nextOrigin?.id ?? null, nextDestination?.id ?? null, criteria)
    }
  }, [controlled, criteria, onStateChange])

  const handleSwap = useCallback(
    () => commitPair(destination, origin),
    [commitPair, destination, origin]
  )

  const handleSelect = useCallback((station: PickableStation, target?: 'origin' | 'destination') => {
    let newOrigin = origin
    let newDestination = destination

    if ((target ?? pickerTarget) === 'origin') {
      // Picking the other end's station swaps instead of dead-ending on SAME_STATION.
      if (station.id === destination?.id) newDestination = origin
      newOrigin = station
    } else {
      if (station.id === origin?.id) newOrigin = destination
      newDestination = station
    }

    commitPair(newOrigin, newDestination)
  }, [origin, destination, pickerTarget, commitPair])

  /*
   * Not through commitPair: its both-ends guard would swallow an uncontrolled
   * reset, and a cleared pair is not a pick worth reporting to /fare's URL.
   * Controlled callers own the pair, so they still hear about it.
   */
  const resetPair = useCallback(() => {
    if (controlled) {
      onStateChange?.(null, null, criteria)
      return
    }
    setOriginState(null)
    setDestinationState(null)
  }, [controlled, criteria, onStateChange])

  return {
    origin,
    destination,
    pairFromId: keyFromId,
    pairToId: keyToId,
    pickerTarget,
    pickerOpen,
    openPickerFor,
    aimPickerAt,
    closePicker,
    handleSelect,
    handleSwap,
    resetPair,
    setPair: commitPair,
    pickableStations,
    criteria,
    setCriteria,
    fare,
    error,
    isLoading
  }
}
