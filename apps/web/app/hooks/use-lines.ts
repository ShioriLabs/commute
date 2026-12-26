import type { Line, OperatorWithLines, StandardResponse } from '@commute/schemas'
import { useCallback, useMemo } from 'react'
import useSWR from 'swr'
import { fetcher } from 'utils/fetcher'
import { operatorOfLineKey } from './line-keys'

// Turns line keys (`KCI:C`) from the API into names and colours, from `/operators`.

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: false,
  shouldRetryOnError: false
}

export interface LineLookup {
  /** Undefined until loaded. */
  line: (key: string | undefined) => Line | undefined
  /** Drops keys it can't find. */
  lines: (keys: readonly string[] | undefined) => Line[]
  /** Needs no dictionary. */
  operatorOf: (key: string) => string | undefined
  isLoading: boolean
}

// Kept in ./line-keys for tests.
export { codeOfLineKey, operatorOfLineKey } from './line-keys'

export function useLines(): LineLookup {
  const { data, isLoading } = useSWR<StandardResponse<OperatorWithLines[]>>(
    new URL('/operators', import.meta.env.VITE_API_BASE_URL).href,
    fetcher,
    swrConfig
  )

  const dictionary = useMemo(() => {
    const index = new Map<string, Line>()
    for (const operator of data?.data ?? []) {
      for (const line of operator.lines) {
        index.set(`${operator.code}:${line.lineCode}`, line)
      }
    }
    return index
  }, [data])

  const line = useCallback((key: string | undefined) => (key ? dictionary.get(key) : undefined), [dictionary])

  const lines = useCallback(
    (keys: readonly string[] | undefined) =>
      (keys ?? []).map(key => dictionary.get(key)).filter((entry): entry is Line => entry !== undefined),
    [dictionary]
  )

  return { line, lines, operatorOf: operatorOfLineKey, isLoading }
}
