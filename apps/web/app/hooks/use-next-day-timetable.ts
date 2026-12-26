import type { CompactLineGroupedTimetable, CompactLineTimetable } from '@commute/schemas'
import type { StandardResponse } from '@schema/response'
import { useCallback, useMemo } from 'react'
import useSWR from 'swr'
import { fetcher } from 'utils/fetcher'
import { nextServiceDayOf, serviceDayOf } from 'utils/service-day'

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: false,
  shouldRetryOnError: false
}

/** The next day's board, for "mulai lagi 04.24". Fetched only when it differs from today's. */
export function useNextDayTimetable(operator: string, code: string) {
  const now = new Date()
  const day = serviceDayOf(now, operator)
  const nextDay = nextServiceDayOf(now, operator)
  // TJ has no timetable.
  const differs = nextDay !== day && operator !== 'TJ'

  const next = useSWR<StandardResponse<CompactLineGroupedTimetable>>(
    differs
      ? new URL(`/stations/${operator}/${code}/timetable/grouped?compact=1&day=${nextDay}`, import.meta.env.VITE_API_BASE_URL).href
      : null,
    fetcher,
    swrConfig
  )
  const byLine = useMemo(() => {
    const lines = next.data?.data
    return new Map(lines?.map(line => [line.line, line]))
  }, [next.data])

  // Undefined while loading, or when it doesn't run.
  return useCallback(
    (today: CompactLineTimetable): CompactLineTimetable | undefined => differs ? byLine.get(today.line) : today,
    [differs, byLine]
  )
}
