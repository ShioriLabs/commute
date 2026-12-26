import { memo, useMemo } from 'react'
import useSWR from 'swr'
import type { StandardResponse } from '@schema/response'
import type { LineDetail } from '@commute/schemas'
import { fetcher } from 'utils/fetcher'
import ReportIssueLink from '~/components/report-issue-link'
import EmptyState from '~/components/empty-state'
import LineStrip from '~/components/line-strip'
import { useNetworkStatus } from '~/hooks/network'
import { lineSummary, lineTitle } from '~/components/line-strip/summary'
import { LineStripSkeleton } from './skeletons'

// A line's stops inside a sheet. Shares LineStrip with routes/line.tsx.

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

const lineUrl = (operator: string, code: string) =>
  new URL(`/lines/${operator}/${code}`, import.meta.env.VITE_API_BASE_URL).href

export interface LineHeader {
  isLoading: boolean
  name: string | null
  colorCode: string | null
  lineCode: string | null
  operator: string | null
  /** Shown under the line's name. */
  operatorName: string | null
  /** "Jakarta Kota – Bogor" */
  summary: string | null
}

/** For the header, which renders apart from the body. SWR makes it one request. */
export function useLineHeader(operator: string, code: string): { header: LineHeader } {
  const url = useMemo(() => lineUrl(operator, code), [operator, code])
  const line = useSWR<StandardResponse<LineDetail>>(url, fetcher, swrConfig)
  const detail = line.data?.data
  return {
    header: {
      isLoading: line.isLoading,
      name: detail ? lineTitle(detail.operator.code, detail.line) : null,
      colorCode: detail?.line.colorCode ?? null,
      lineCode: detail?.line.lineCode ?? null,
      operator: detail?.operator.code ?? null,
      operatorName: detail?.operator.name ?? null,
      summary: detail ? lineSummary(detail) : null
    }
  }
}

/** Null while loading or without a line. */
export function useLineColour(operator: string | null | undefined, code: string | null | undefined): string | null {
  const url = operator && code ? lineUrl(operator, code) : null
  const line = useSWR<StandardResponse<LineDetail>>(url, fetcher, swrConfig)
  return line.data?.data?.line.colorCode ?? null
}

interface LineContentProps {
  operator: string
  code: string
}

const LineContent = memo(function LineContent({ operator, code }: LineContentProps) {
  const url = useMemo(() => lineUrl(operator, code), [operator, code])
  const { data, error, isLoading, mutate } = useSWR<StandardResponse<LineDetail>>(url, fetcher, swrConfig)
  const networkStatus = useNetworkStatus()
  const detail = data?.data

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-6 pb-12">
        <LineStripSkeleton />
      </div>
    )
  }

  if (error || !detail) {
    return (
      <EmptyState
        mode={networkStatus === 'OFFLINE' ? 'OFFLINE' : 'ERROR'}
        onRetry={() => void mutate()}
      />
    )
  }

  // The page's margins. Keyed by line, to reset the branch.
  return (
    <div className="max-w-3xl mx-auto px-4 py-6 pb-12">
      <LineStrip key={`${operator}-${code}`} detail={detail} />
      <ReportIssueLink page={`/lines/${operator}/${code}`} className="mt-8 mx-4" />
    </div>
  )
})

export default LineContent
