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

/*
 * A line's stop list, rendered inside a surface rather than on its own page.
 *
 * Shares LineStrip with routes/line.tsx so the map sheet and the standalone page
 * cannot drift on how a line reads — the branch switcher, the loop lollipop and
 * the station rows are all one component. Only the chrome around it differs.
 */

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
  /** The operator's display name, shown under the line's as on its own page. */
  operatorName: string | null
  // "Jakarta Kota – Bogor"
  summary: string | null
}

/*
 * The header's own read of the line.
 *
 * Split from the body for the same reason the station and hub sheets split
 * theirs: DetailSurface renders its header outside the scrolling region, so the
 * two cannot share a local. SWR dedupes the request, so this costs a cache hit
 * rather than a second fetch.
 */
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

// A line's colour, or null while loading or when there's no line (SWR dedupes
// with the header's own read).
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

  /*
   * The same wrapper routes/line.tsx puts around the strip. Without it the rails
   * and station rows run to the edges of the surface, which reads as a rendering
   * fault rather than a list — a sheet has no page margin of its own to borrow.
   *
   * Keyed per line so the branch view resets when the sheet swaps lines rather
   * than carrying the previous line's active tail across.
   */
  return (
    <div className="max-w-3xl mx-auto px-4 py-6 pb-12">
      <LineStrip key={`${operator}-${code}`} detail={detail} />
      <ReportIssueLink page={`/lines/${operator}/${code}`} className="mt-8 mx-4" />
    </div>
  )
})

export default LineContent
