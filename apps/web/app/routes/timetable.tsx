import type { Route } from './+types/timetable'
import { useEffect, useMemo } from 'react'
import { useStationHeader } from '~/components/station-content'
import TimetableContent from '~/components/timetable-content'
import { useFullTimetable } from '~/components/timetable-content/use-full-timetable'
import PageHeader, { PAGE_BAR_PX } from '~/components/page-header'
import LineRoundel from '~/components/line-roundel'
import { useLines } from '~/hooks/use-lines'
import { deprioritizeLines, sortLineKeysForDisplay } from '~/utils/lines'
import { timetablePageDescription, timetablePageTitle } from '~/lib/page-titles'
import { servedTitleOr } from '~/lib/boot-title'
import { timetableDestinations } from '~/lib/timetable-directions'
import { useClock } from '~/hooks/clock'
import { usePageClose } from '~/hooks/page-close'

/**
 * Never title it "loading"; Google may index it. The page renders its own description once loaded,
 * or Google quotes the header.
 */
export function meta({ params, location }: Route.MetaArgs) {
  return [
    { title: servedTitleOr(location.pathname, timetablePageTitle(params.operator, null, params.code)) }
  ]
}

export default function TimetablePage({ params }: Route.ComponentProps) {
  const { header } = useStationHeader(params.operator, params.code)
  const { lines: resolveLines } = useLines()
  const nowMs = useClock()
  const timetable = useFullTimetable(params.operator, params.code, new Date(nowMs)).data?.data
  const destinations = useMemo(() => timetableDestinations(timetable ?? [], params.code), [timetable, params.code])

  useEffect(() => {
    if (header.isLoading) return
    if (header.name) {
      const title = timetablePageTitle(params.operator, header.name, params.code, destinations)
      document.title = destinations.length > 0 ? title : servedTitleOr(window.location.pathname, title)
    }
  }, [header.isLoading, header.name, params.operator, params.code, destinations])

  const handleBackButton = usePageClose(`/stations/${params.operator}/${params.code}`)

  const lines = resolveLines(deprioritizeLines(sortLineKeysForDisplay(header.lines, params.operator), key => key, params.operator, params.code))
  const roundels = (size: 'SM' | 'MD') => lines.length > 0 && (
    <ul className="flex flex-row items-center gap-1 flex-wrap shrink-0">
      {lines.map(line => (
        <li key={line.lineCode} className="flex">
          <LineRoundel size={size} code={line.lineCode} color={line.colorCode} operator={params.operator} />
          <span className="sr-only">{line.name}</span>
        </li>
      ))}
    </ul>
  )

  return (
    <main className="bg-ground w-full min-h-screen" style={{ '--timetable-sticky-top': `${PAGE_BAR_PX}px` } as React.CSSProperties}>
      {header.name && <meta name="description" content={timetablePageDescription(params.operator, header.name, destinations)} />}
      <PageHeader
        tints={lines.map(line => line.colorCode)}
        isLoading={header.isLoading}
        skeleton={{ roundels: 2, lines: 1 }}
        eyebrow={roundels('MD')}
        title={header.name}
        compactExtra={roundels('SM')}
        onClose={handleBackButton}
        closeLabel="Tutup halaman jadwal lengkap"
      >
        <p className="text-sm font-semibold text-slate-600">Jadwal Lengkap</p>
      </PageHeader>
      {/* Keep live times out of Google's snippet. */}
      <div data-nosnippet>
        <TimetableContent operator={params.operator} code={params.code} />
      </div>
    </main>
  )
}
