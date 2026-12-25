import ReportIssueLink from '~/components/report-issue-link'
import type { Route } from './+types/line'
import { useEffect, useMemo } from 'react'
import useSWR from 'swr'
import type { StandardResponse } from '@schema/response'
import type { LineDetail } from '@commute/schemas'
import { fetcher } from 'utils/fetcher'
import LineStrip from '~/components/line-strip'
import { lineSummary, lineTitle } from '~/components/line-strip/summary'
import PageHeader from '~/components/page-header'
import LineRoundel from '~/components/line-roundel'
import EmptyState from '~/components/empty-state'
import { useNetworkStatus } from '~/hooks/network'
import { linePageDescription, linePageTitle } from '~/lib/page-titles'
import { servedTitleOr } from '~/lib/boot-title'
import { usePageClose } from '~/hooks/page-close'
import { LineStripSkeleton } from '~/components/skeletons'

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

// A route-param title rather than a "loading" placeholder: the SPA shell's
// crawler-rewritten title is replaced on hydration, and the real name only
// arrives after an API fetch, so a placeholder here is what Google indexes
// whenever its render snapshot wins that race.
// The description needs the API data, so the page renders its own <meta>
// (React 19 hoists it into <head>) instead of meta() returning one. The
// middleware's crawler description is replaced on hydration, so without this
// Google indexed the generic site description. See station.tsx.
export function meta({ params, location }: Route.MetaArgs) {
  return [
    { title: servedTitleOr(location.pathname, linePageTitle(params.operator, params.lineCode, null)) }
  ]
}

export default function LinePage({ params }: Route.ComponentProps) {
  const url = useMemo(
    () => new URL(`/lines/${params.operator}/${params.lineCode}`, import.meta.env.VITE_API_BASE_URL).href,
    [params.operator, params.lineCode]
  )
  const { data, error, isLoading, mutate } = useSWR<StandardResponse<LineDetail>>(url, fetcher, swrConfig)
  const networkStatus = useNetworkStatus()

  const detail = data?.data
  const summary = useMemo(() => (detail ? lineSummary(detail) : null), [detail])

  useEffect(() => {
    if (detail) document.title = linePageTitle(detail.operator.code, detail.line.lineCode, detail.line.name)
  }, [detail])

  const handleBackButton = usePageClose('/')

  return (
    <main className="bg-ground w-full min-h-screen">
      {detail && <meta name="description" content={linePageDescription(detail.line.name, detail.operator.name, detail.segments.reduce((n, s) => n + s.stations.length, 0))} />}
      <PageHeader
        tints={detail ? [detail.line.colorCode] : []}
        isLoading={!detail}
        skeleton={{ roundels: 1, lines: 2 }}
        eyebrow={detail && <LineRoundel code={detail.line.lineCode} color={detail.line.colorCode} operator={detail.operator.code} />}
        title={detail ? lineTitle(detail.operator.code, detail.line) : null}
        compactExtra={detail && <LineRoundel size="SM" code={detail.line.lineCode} color={detail.line.colorCode} operator={detail.operator.code} />}
        onClose={handleBackButton}
        closeLabel="Tutup halaman lin"
      >
        {detail && <span className="text-sm font-semibold text-slate-600">{detail.operator.name}</span>}
        {summary && <p className="mt-1 text-sm font-semibold text-slate-700">{summary}</p>}
      </PageHeader>
      <div className="max-w-3xl mx-auto px-4 py-6 pb-12">
        {isLoading && (
          <LineStripSkeleton />
        )}
        {!isLoading && (error || !detail) && (
          <EmptyState
            mode={networkStatus === 'OFFLINE' ? 'OFFLINE' : 'ERROR'}
            onRetry={() => void mutate()}
          />
        )}
        {/* Keyed per line so branch-view state resets when navigating between lines. */}
        {!isLoading && detail && <LineStrip key={`${params.operator}-${params.lineCode}`} detail={detail} />}
        {!isLoading && <ReportIssueLink page={`/lines/${params.operator}/${params.lineCode}`} className="mt-8 mx-4" />}
      </div>
    </main>
  )
}
