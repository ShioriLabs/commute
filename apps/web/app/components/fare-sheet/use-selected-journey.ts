import { useMemo, useState } from 'react'
import { findJourneyByKey } from 'utils/journey-key'
import type { FareQuery } from './use-fare-query'

/** The option a link named. See boardingClock for `boardsAt`. */
export interface AskedJourney {
  key: string
  boardsAt?: string | null
}

/**
 * Which option is open. Starts on the asked one, for the first answer and its refreshes, then on
 * the first of every new answer.
 */
export function useSelectedJourney({ fare, requestUrl }: Pick<FareQuery, 'fare' | 'requestUrl'>, initial: AskedJourney | null = null) {
  /** `url` is the request it belongs to, once that has answered. */
  const [asked, setAsked] = useState<AskedJourney & { url?: string | null } | null>(initial)
  const journeys = fare?.data?.journeys
  if (asked && asked.url === undefined && journeys) setAsked({ ...asked, url: requestUrl })
  if (asked && asked.url !== undefined && asked.url !== requestUrl) setAsked(null)

  const askedIndex = useMemo(
    () => (asked && journeys ? findJourneyByKey(journeys, asked.key, asked.boardsAt ?? null) : null),
    [asked, journeys]
  )

  // An index means nothing in another answer.
  const [picked, setPicked] = useState<{ fare: FareQuery['fare'], index: number } | null>(null)
  return {
    selected: picked && picked.fare === fare ? picked.index : askedIndex ?? 0,
    select: (index: number) => setPicked({ fare, index }),
    /** Open on the detail, not the list. */
    openOnDetail: askedIndex !== null,
    /** Stable. */
    ask: setAsked as (journey: AskedJourney | null) => void
  }
}
