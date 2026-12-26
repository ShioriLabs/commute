import { useLayoutEffect, useRef, useState } from 'react'
import type { OtwJourney } from '@commute/schemas'

// Which page a trip list shows, options or detail. Shared by the map and the fare sheet, whose looks differ.

export type JourneyPage = 'options' | 'detail'

export interface JourneyPager {
  /** Never 'options' without a choice. */
  showing: JourneyPage
  /** Whether there is a list to go back to. */
  hasOptions: boolean
  /** Show the list. Does nothing without one. */
  toDetail: () => void
  toOptions: () => void
  /** Put this on the swapped body to replay its fade. A `key` doesn't remount it. */
  pageFadeRef: React.RefObject<HTMLDivElement | null>
}

/** `journeys` must be stable per answer, or the page resets. */
export function useJourneyPager(
  journeys: OtwJourney[],
  // Open on the detail, for a link that named a route. Only when it matched.
  openOnDetail = false
): JourneyPager {
  const [page, setPage] = useState<JourneyPage>(openOnDetail ? 'detail' : 'options')

  // A single journey has no list.
  const hasOptions = journeys.length > 1
  const showing: JourneyPage = hasOptions ? page : 'detail'

  // Every new answer starts on the options.
  // Through a ref, or turning false would leave the detail.
  const openOnDetailRef = useRef(openOnDetail)
  openOnDetailRef.current = openOnDetail

  useLayoutEffect(
    () => setPage(openOnDetailRef.current ? 'detail' : 'options'),
    [journeys]
  )

  const pageFadeRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    for (const animation of pageFadeRef.current?.getAnimations() ?? []) {
      animation.currentTime = 0
      animation.play()
    }
  }, [showing])

  return {
    showing,
    hasOptions,
    toDetail: () => setPage('detail'),
    toOptions: () => setPage('options'),
    pageFadeRef
  }
}
