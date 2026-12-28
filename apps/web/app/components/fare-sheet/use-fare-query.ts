import type { OtwResult } from '@commute/schemas'
import type { StandardResponse } from '@schema/response'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { fetcher } from 'utils/fetcher'
import { useSearchables } from '~/hooks/use-searchables'
import {
  LEAVE_NOW,
  DEFAULT_FARE_CRITERIA,
  criteriaToPersist,
  readFareCriteria,
  writeFareCriteria,
  type FareCriteria
} from 'utils/fare-criteria'
import { FARE_SWR_CONFIG, tripApiUrl } from 'utils/fare-api'
import { isStaleDeparture, msUntilDepartureStale, stepOf } from 'utils/departure-time'
import { recordRecentRoute } from 'utils/recents'
import { resolveStationId, toPickableStations, type PickableStation } from './pickable-station'
import { FARE_PAGE_TITLE } from '~/lib/page-titles'

/** The tab title's first words. */
const DOCUMENT_TITLE_PREFIX = 'Cek Tarif'

// The title without a pair. Shared with the middleware in page-titles.ts.
export { FARE_PAGE_TITLE }

export interface FareQueryOptions {
  /** Ids from a `/fare?from=&to=` link, applied once. */
  initialPair?: { fromId: string | null, toId: string | null }
  /**
   * A pair owned by the caller, as on the map. Picks report through onStateChange. Never use with
   * initialPair.
   */
  controlledPair?: { fromId: string | null, toId: string | null }
  /** Called on any change. One callback, since pair and criteria share a URL. */
  onStateChange?: (fromId: string | null, toId: string | null, criteria: FareCriteria) => void
  /** Criteria from the URL, applied once. They beat stored ones for this visit. */
  initialCriteria?: Partial<FareCriteria>
  /** Set document.title. Off in the search sheet. */
  syncDocumentTitle?: boolean
}

export interface FareQuery {
  origin: PickableStation | null
  destination: PickableStation | null
  /**
   * The ids the fare is fetched for. Some stops are missing from the index, so check these for
   * anything about the fare.
   */
  pairFromId: string | null
  pairToId: string | null
  pickerTarget: 'origin' | 'destination'
  pickerOpen: boolean
  openPickerFor: (target: 'origin' | 'destination') => void
  /** Set the target without opening the dialog. */
  aimPickerAt: (target: 'origin' | 'destination') => void
  closePicker: () => void
  /** Fill an end. Pass `target` when aiming in the same handler; `pickerTarget` is stale then. */
  handleSelect: (station: PickableStation, target?: 'origin' | 'destination') => void
  handleSwap: () => void
  /** Empty both ends. */
  resetPair: () => void
  /** Fill both ends at once. Two handleSelect calls would each read the old pair. */
  setPair: (origin: PickableStation | null, destination: PickableStation | null) => void
  pickableStations: PickableStation[]
  criteria: FareCriteria
  setCriteria: (criteria: FareCriteria) => void
  /** Ask for another time without storing it. Null goes back to the rider's own. */
  askFor: (when: Pick<FareCriteria, 'fareTime' | 'timeMode'> | null) => void
  fare: StandardResponse<OtwResult> | undefined
  /** What `fare` answers. Null while there is nothing to ask. */
  requestUrl: string | null
  /** Unset while a retry loads. */
  error: unknown
  isLoading: boolean
  /** Ask again after an error. */
  retry: () => void
}

/** The fare query's state: the pair, the picker and the fetch. Renders nothing. */
export function useFareQuery({
  initialPair,
  controlledPair,
  onStateChange,
  initialCriteria,
  syncDocumentTitle = false
}: FareQueryOptions = {}): FareQuery {
  const controlled = controlledPair !== undefined
  // Shared with the search sheet, so it is fetched once.
  const { searchables } = useSearchables()
  // Stay null when the caller controls the pair.
  const [originState, setOriginState] = useState<PickableStation | null>(null)
  const [destinationState, setDestinationState] = useState<PickableStation | null>(null)
  // Never reset on close, or the title changes mid-animation.
  const [pickerTarget, setPickerTarget] = useState<'origin' | 'destination'>('origin')
  const [pickerOpen, setPickerOpen] = useState(false)

  // Read storage after mount, never in the initializer. `criteriaReady` holds the fetch, or a wrong
  // price shows first.
  const [criteria, setCriteriaState] = useState<FareCriteria>(DEFAULT_FARE_CRITERIA)
  const [criteriaReady, setCriteriaReady] = useState(false)
  const criteriaFromUrl = useRef(initialCriteria)
  /** See askFor. A ref, since it can come before storage is read. */
  const askedTime = useRef<Pick<FareCriteria, 'fareTime' | 'timeMode'> | null>(null)

  useEffect(() => {
    // The URL wins for this visit, and is never stored.
    setCriteriaState({ ...readFareCriteria(), ...criteriaFromUrl.current, ...askedTime.current })
    setCriteriaReady(true)
  }, [])

  const askFor = useCallback<FareQuery['askFor']>((when) => {
    if (!when && !askedTime.current) return
    askedTime.current = when
    const { fareTime, timeMode } = when ?? readFareCriteria()
    setCriteriaState(current => ({ ...current, fareTime, timeMode }))
  }, [])

  /** Keep these memoized; the panel stays mounted while hidden. */
  const openPickerFor = useCallback((target: 'origin' | 'destination') => {
    setPickerTarget(target)
    setPickerOpen(true)
  }, [])
  /** Aim without the dialog, for the map's inline search. */
  const aimPickerAt = useCallback((target: 'origin' | 'destination') => {
    setPickerTarget(target)
  }, [])
  const closePicker = useCallback(() => setPickerOpen(false), [])

  /** The index already leaves out unsearchable stops. */
  const allPickableStations = useMemo(
    () => toPickableStations(searchables),
    [searchables]
  )

  /** Narrowed by operator. Links use the full list. */
  const pickableStations = useMemo(
    () => (criteria.operator
      ? allPickableStations.filter(station => station.operator === criteria.operator)
      : allPickableStations),
    [allPickableStations, criteria.operator]
  )

  /**
   * From the full list, so a filter can't hide a chosen end. Null while loading, or for a stop the
   * index lacks.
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

  /** Declared here, since it reports the current pair. */
  const setCriteria = useCallback((next: FareCriteria) => {
    setCriteriaState(next)
    // Another time is the rider's own. Forget the asked one, or going back to it isn't stored.
    const asked = askedTime.current
    if (asked && (next.fareTime !== asked.fareTime || next.timeMode !== asked.timeMode)) askedTime.current = null
    // Store what the rider chose, never what the URL or askFor set.
    const { fareTime, timeMode } = askedTime.current ? readFareCriteria() : next
    writeFareCriteria(criteriaToPersist({ ...next, fareTime, timeMode }, criteriaFromUrl.current))
    onStateChange?.(origin?.id ?? null, destination?.id ?? null, next)
  }, [onStateChange, origin?.id, destination?.id])

  // Reset a chosen time once its slot has passed, on a timer and on return to the tab. Go through
  // setCriteria, so storage and the URL follow.
  const { fareTime, timeMode } = criteria
  useEffect(() => {
    if (fareTime === 'now') return

    const refresh = () => {
      if (!isStaleDeparture(fareTime, new Date(), stepOf(timeMode))) return false
      // Still not the rider's choice, so keep theirs stored.
      if (askedTime.current) askedTime.current = LEAVE_NOW
      setCriteria({ ...criteria, ...LEAVE_NOW })
      return true
    }
    // Already past on mount.
    if (refresh()) return

    // Tested in departure-time.ts.
    const dueIn = msUntilDepartureStale(fareTime, new Date(), stepOf(timeMode))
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
  }, [fareTime, timeMode, criteria, setCriteria])

  // Once only, or a pick is overwritten by the URL it just wrote.
  const deepLinkApplied = useRef(false)
  const fromId = initialPair?.fromId ?? null
  const toId = initialPair?.toId ?? null

  useEffect(() => {
    // The caller's live state, not a seed.
    if (controlled) return
    if (deepLinkApplied.current) return
    if ((!fromId && !toId) || allPickableStations.length === 0) return

    // Apply whichever side is valid.
    const fromStation = fromId ? resolveStationId(allPickableStations, fromId) : null
    const toStation = toId ? resolveStationId(allPickableStations, toId) : null
    if (!fromStation && !toStation) return

    deepLinkApplied.current = true
    if (fromStation) setOriginState(fromStation)
    if (toStation) setDestinationState(toStation)
  }, [allPickableStations, fromId, toId, controlled])

  // "Cek Tarif Bekasi ke Blok A - Commute".
  useEffect(() => {
    if (!syncDocumentTitle) return
    if (origin && destination) {
      document.title = `${DOCUMENT_TITLE_PREFIX} ${origin.name} ke ${destination.name} - Commute`
    } else {
      document.title = FARE_PAGE_TITLE
    }
  }, [origin, destination, syncDocumentTitle])

  // Use the shared helpers, so the map gets the same SWR entry. Key on ids, which can arrive before
  // the index.
  const keyFromId = controlled ? controlledPair?.fromId ?? null : origin?.id ?? null
  const keyToId = controlled ? controlledPair?.toId ?? null : destination?.id ?? null
  const fareUrl = criteriaReady ? tripApiUrl(keyFromId, keyToId, criteria) : null
  const { data: fare, error, isLoading, mutate }
    = useSWR<StandardResponse<OtwResult>>(fareUrl, fetcher, FARE_SWR_CONFIG)

  // Remember a pair once it has an answer.
  const answered = fare?.data !== undefined
  useEffect(() => {
    if (answered && keyFromId && keyToId && keyFromId !== keyToId) {
      recordRecentRoute({ from: keyFromId, to: keyToId })
    }
  }, [answered, keyFromId, keyToId])

  /** The only place the pair moves. A controlled caller always hears of it, half pairs too. */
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
      // Picking the other end's station swaps them.
      if (station.id === destination?.id) newDestination = origin
      newOrigin = station
    } else {
      if (station.id === origin?.id) newOrigin = destination
      newDestination = station
    }

    commitPair(newOrigin, newDestination)
  }, [origin, destination, pickerTarget, commitPair])

  /** Not through commitPair, which ignores half pairs. */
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
    askFor,
    fare,
    requestUrl: fareUrl,
    // SWR keeps the old error until the retry answers.
    error: isLoading ? undefined : error,
    isLoading,
    retry: () => { void mutate() }
  }
}
