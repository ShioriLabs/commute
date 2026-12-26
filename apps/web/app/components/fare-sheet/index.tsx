import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CloseButton, DialogTitle } from '@headlessui/react'
import { XIcon } from '@phosphor-icons/react'
import { useSearchParams } from 'react-router'
import FarePanel from './fare-panel'
import FareShareButton from './fare-share-button'
import SaveRouteButton from './save-route-button'
import { fareQueryParams, readCriteriaFromUrl, type FareCriteria } from 'utils/fare-criteria'
import { useFareQuery } from './use-fare-query'
import { findJourneyByKey } from 'utils/journey-key'

/**
 * The home of /fare links; the middleware, OG images and sitemap depend on it. In a Dialog, so
 * CloseButton works.
 */
const TITLE = 'Cek Tarif'

export default function FareSheet() {
  const [searchParams] = useSearchParams()

  /**
   * Write the URL past the router, pair and criteria together, or one wipes the other. Keep
   * history.state; the router's `idx` is in it. Must be stable.
   */
  const writeUrl = useCallback((fromId: string | null, toId: string | null, criteria: FareCriteria) => {
    const params = new URLSearchParams()
    // Write each on its own, or a to-only link loses its `?to=`.
    if (fromId) params.set('from', fromId)
    if (toId) params.set('to', toId)
    for (const [key, value] of fareQueryParams(criteria)) params.set(key, value)
    const search = params.toString()
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${search ? `?${search}` : ''}`
    )
  }, [])

  const query = useFareQuery({
    initialPair: { fromId: searchParams.get('from'), toId: searchParams.get('to') },
    // The URL beats stored settings for this visit. See readCriteriaFromUrl.
    initialCriteria: readCriteriaFromUrl(searchParams),
    onStateChange: writeUrl,
    syncDocumentTitle: true
    // The default title already fits.
  })
  const { origin, destination, criteria, openPickerFor, fare } = query

  // Lifted, so the share button can name the route.
  const [selectedJourney, setSelectedJourney] = useState(0)
  const journeys = useMemo(() => (fare?.data ? fare.data.journeys : []), [fare])
  // The route a link named, used once. Keep the first params; writeUrl changes them.
  const sharedJourney = useRef(searchParams.get('j'))
  // Which boarding, from home's saved routes. See boardingClock.
  const sharedBoarding = useRef(searchParams.get('jt'))
  // Resolve during render, or the pager opens the list first. Latch it, since the key is used once.
  const [sharedIndex, setSharedIndex] = useState<number | null>(null)
  const sharedResolved = useRef(false)
  if (!sharedResolved.current && journeys.length > 0) {
    sharedResolved.current = true
    const found = findJourneyByKey(journeys, sharedJourney.current, sharedBoarding.current)
    sharedJourney.current = null
    sharedBoarding.current = null
    if (found !== null) setSharedIndex(found)
  }

  // Reset on a new answer, to the shared route if it is there.
  useEffect(() => setSelectedJourney(sharedIndex ?? 0), [fare, sharedIndex])

  const sharedKey = journeys[selectedJourney]?.key ?? null

  // A to-only link opens the origin picker, a from-only link the destination's. Once, after the
  // stations load.
  const wantsOriginPicker = useRef(!!searchParams.get('to') && !searchParams.get('from'))
  const wantsDestinationPicker = useRef(!!searchParams.get('from') && !searchParams.get('to'))
  useEffect(() => {
    if (wantsOriginPicker.current && destination && !origin) {
      wantsOriginPicker.current = false
      openPickerFor('origin')
    }
    if (wantsDestinationPicker.current && origin && !destination) {
      wantsDestinationPicker.current = false
      openPickerFor('destination')
    }
  }, [destination, origin, openPickerFor])

  return (
    <section className="bg-ground w-screen h-full overflow-y-auto [scrollbar-gutter:stable]">
      {/* Text sits 16px inside the boxes, so the title does too. */}
      <div className="px-4 pt-8 pb-4 max-w-3xl mx-auto">
        <div className="px-4 flex gap-4 items-center justify-between">
          <DialogTitle className="font-bold text-2xl leading-tight">{ TITLE }</DialogTitle>
          <div className="flex gap-4">
            <SaveRouteButton fromId={origin?.id} toId={destination?.id} />
            <FareShareButton fromId={origin?.id} toId={destination?.id} criteria={criteria} journeyKey={sharedKey} />
            <CloseButton
              aria-label={`Tutup halaman ${TITLE.toLowerCase()}`}
              className="rounded-full leading-0 flex items-center justify-center w-8 h-8 cursor-pointer"
            >
              <XIcon weight="bold" className="w-6 h-6" />
            </CloseButton>
          </div>
        </div>

        <FarePanel
          query={query}
          selectedIndex={selectedJourney}
          onSelectIndex={setSelectedJourney}
          openOnDetail={sharedIndex !== null}
        />
      </div>
    </section>
  )
}
