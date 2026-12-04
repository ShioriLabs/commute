import type { Route } from './+types/timetable'
import { useCallback, useEffect } from 'react'
import { useNavigate, useNavigationType } from 'react-router'
import { XIcon } from '@phosphor-icons/react'
import { useStationHeader } from '~/components/station-content'
import TimetableContent from '~/components/timetable-content'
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

  return (
    <div className="bg-white w-full min-h-screen">
      {header.name && <meta name="description" content={stationPageDescription(params.operator, header.name)} />}
      {/* data-nosnippet: the line badges read as "ALin Soekarno-Hatta" in a snippet. */}
      <div className="w-full bg-white/50 backdrop-blur sticky top-0 z-10 border-b-2 border-b-gray-50/20" data-nosnippet>
        <div className="p-8 pb-4 max-w-3xl mx-auto pointer-events-auto flex gap-4 justify-between">
          <div className="flex flex-col">
            {header.isLoading
              ? (
                  <div className="animate-pulse w-64 h-6 bg-slate-200 rounded-lg" />
                )
              : (
                  <>
                    <h1 className="font-bold text-xl">{header.name}</h1>
                    <p className="text-sm text-gray-600">Jadwal Lengkap</p>
                  </>
                )}
          </div>
          <div className="flex gap-4">
            <button
              onClick={handleBackButton}
              aria-label="Tutup halaman jadwal lengkap"
              className="rounded-full leading-0 flex items-center justify-center font-bold w-8 h-8 cursor-pointer"
            >
              <XIcon weight="bold" className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>
      {/* The live board is noise as a search snippet ("22.0522.2222.52"), so
          Google is pointed at the meta description instead. */}
      <div data-nosnippet>
        <TimetableContent operator={params.operator} code={params.code} />
      </div>
    </div>
  )
}
