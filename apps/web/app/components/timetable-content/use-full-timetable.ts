import { useMemo } from 'react'
import useSWR from 'swr'
import type { StandardResponse } from '@schema/response'
import type { CompactLineGroupedTimetable } from '@commute/schemas'
import { fetcher } from 'utils/fetcher'
import { serviceDayOf } from 'utils/service-day'

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

export function useFullTimetable(operator: string, code: string, now: Date) {
  // Same URL as the station board, so the two share a cache entry.
  const day = serviceDayOf(now, operator)
  const url = useMemo(() =>
    new URL(`/stations/${operator}/${code}/timetable/grouped?compact=1&day=${day}`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code, day]
  )
  return useSWR<StandardResponse<CompactLineGroupedTimetable>>(url, fetcher, swrConfig)
}
