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

// A route-param title rather than a "loading" placeholder: the SPA shell's
// crawler-rewritten title is replaced on hydration, and the real name only
// arrives after an API fetch, so a placeholder here is what Google indexes
// whenever its render snapshot wins that race.
// The description needs the station name, which arrives after the API fetch,
// so the page renders its own <meta> (React 19 hoists it into <head>) instead
// of meta() returning one. The crawler middleware's description is replaced
// on hydration, so without this Google indexed the generic site description
// and quoted the header's line badges ("ALin Soekarno-Hatta…") as the snippet.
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
      {/* The live board is noise as a search snippet ("22.0522.2222.52"), so
          Google is pointed at the meta description instead. */}
      <div data-nosnippet>
        <TimetableContent operator={params.operator} code={params.code} />
      </div>
    </main>
  )
}
