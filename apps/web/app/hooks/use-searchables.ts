import type {
  Searchable,
  SearchableIndex,
  SearchableLine
} from '@commute/schemas'
import type { StandardResponse } from '@schema/response'
import { useMemo } from 'react'
import useSWR, { preload } from 'swr'
import { fetcher } from 'utils/fetcher'

// The search index, built by the API. Only line keys are resolved here.

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

/** The hook and the prefetch must share this key. */
const searchablesUrl = () =>
  new URL('/_internal/searchables', import.meta.env.VITE_API_BASE_URL).href

/** Warm the index when idle, so the sheet opens full. Safe to call twice. */
export function prefetchSearchables(): void {
  void preload(searchablesUrl(), fetcher)
}

export interface UseSearchablesResult {
  searchables: Searchable[]
  isLoading: boolean
}

export function useSearchables(): UseSearchablesResult {
  const { data, isLoading } = useSWR<StandardResponse<SearchableIndex>>(
    searchablesUrl(),
    fetcher,
    swrConfig
  )

  const searchables = useMemo<Searchable[]>(() => {
    const index = data?.data
    if (!index) return []

    /** Keys include the operator, so hubs resolve too. */
    const resolve = (key: string): SearchableLine | undefined => index.lines[key]

    const resolved: Searchable[] = []
    for (const item of index.items) {
      if (item.type === 'LINE') {
        const { lineKey, ...rest } = item
        const line = resolve(lineKey)
        // Drop it; everything assumes `line`.
        if (!line) continue
        resolved.push({ ...rest, line })
        continue
      }

      const { lineKeys, ...rest } = item
      const lines: SearchableLine[] = []
      for (const key of lineKeys) {
        const line = resolve(key)
        if (line) lines.push(line)
      }
      resolved.push({ ...rest, lines })
    }

    return resolved
  }, [data])

  return { searchables, isLoading }
}
