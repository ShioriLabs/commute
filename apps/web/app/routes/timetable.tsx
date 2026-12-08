import type { Route } from './+types/timetable'
import { useCallback, useEffect } from 'react'
import { useNavigate, useNavigationType } from 'react-router'
import { useStationHeader } from '~/components/station-content'
import TimetableContent from '~/components/timetable-content'
import PageHeader, { PAGE_BAR_PX } from '~/components/page-header'
import LineRoundel from '~/components/line-roundel'
import { useLines } from '~/hooks/use-lines'
import { deprioritizeLines, sortLineKeysForDisplay } from '~/utils/lines'
import { stationPageDescription, timetablePageTitle } from '~/lib/page-titles'

// A route-param title rather than a "loading" placeholder: the SPA shell's
// crawler-rewritten title is replaced on hydration, and the real name only
// arrives after an API fetch, so a placeholder here is what Google indexes
// whenever its render snapshot wins that race.
// The description needs the station name, which arrives after the API fetch,
// so the page renders its own <meta> (React 19 hoists it into <head>) instead
// of meta() returning one. The crawler middleware's description is replaced
// on hydration, so without this Google indexed the generic site description
// and quoted the header's line badges ("ALin Soekarno-Hatta…") as the snippet.
export function meta({ params }: Route.MetaArgs) {
  return [
    { title: timetablePageTitle(params.operator, null, params.code) },
    { name: 'theme-color', content: '#FFFFFF' }
  ]
}

export default function TimetablePage({ params }: Route.ComponentProps) {
  const { header } = useStationHeader(params.operator, params.code)
  const { lines: resolveLines } = useLines()
  const navigationType = useNavigationType()
  const navigate = useNavigate()

  useEffect(() => {
    if (header.isLoading) return
    if (header.name) {
      document.title = timetablePageTitle(params.operator, header.name, params.code)
    }
  }, [header.isLoading, header.name, params.operator, params.code])

  const handleBackButton = useCallback(() => {
    if (navigationType === 'POP') {
      navigate(`/stations/${params.operator}/${params.code}`)
    } else {
      history.back()
    }
  }, [navigationType, navigate, params.operator, params.code])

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
    <div className="bg-white w-full min-h-screen" style={{ '--timetable-sticky-top': `${PAGE_BAR_PX}px` } as React.CSSProperties}>
      {header.name && <meta name="description" content={stationPageDescription(params.operator, header.name)} />}
      <PageHeader
        tints={lines.map(line => line.colorCode)}
        isLoading={header.isLoading}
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
    </div>
  )
}
