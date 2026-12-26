import { useCallback, useEffect, useRef } from 'react'
import { CloseButton, DialogTitle } from '@headlessui/react'
import { XIcon } from '@phosphor-icons/react'
import { useSearchParams } from 'react-router'
import FarePanel from './fare-panel'
import FareShareButton from './fare-share-button'
import SaveRouteButton from './save-route-button'
import { fareQueryParams, readCriteriaFromUrl, type FareCriteria } from 'utils/fare-criteria'
import { useFareQuery } from './use-fare-query'
import { useSelectedJourney } from './use-selected-journey'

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
  const sharedJourney = searchParams.get('j')
  const { selected, select, openOnDetail } = useSelectedJourney(
    query,
    sharedJourney ? { key: sharedJourney, boardsAt: searchParams.get('jt') } : null
  )
  const sharedKey = fare?.data?.journeys[selected]?.key ?? null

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
          selectedIndex={selected}
          onSelectIndex={select}
          openOnDetail={openOnDetail}
        />
      </div>
    </section>
  )
}
