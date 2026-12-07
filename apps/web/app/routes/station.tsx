import type { Route } from './+types/station'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useNavigationType } from 'react-router'
import { XIcon } from '@phosphor-icons/react'
import StationContent, { useStationHeader } from '~/components/station-content'
import LineRoundel from '~/components/line-roundel'
import { deprioritizeLines, sortLineKeysForDisplay } from '~/utils/lines'
import { useLines } from '~/hooks/use-lines'
import { stationPageDescription, stationPageTitle } from '~/lib/page-titles'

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
    { title: stationPageTitle(params.operator, null, params.code) },
    { name: 'theme-color', content: '#FFFFFF' }
  ]
}

export default function StationPage({ params }: Route.ComponentProps) {
  const { lines: resolveLines } = useLines()
  const { header } = useStationHeader(params.operator, params.code)
  const navigationType = useNavigationType()
  const navigate = useNavigate()

  useEffect(() => {
    if (header.isLoading || !header.stationId) return

    if (header.name) {
      document.title = stationPageTitle(params.operator, header.name, params.code)
    }
  }, [header.isLoading, header.name, params.operator, params.code])

  /*
   * The content's jump bar pins under this page's own sticky header, whose
   * height depends on whether it shows line roundels. Measured rather than
   * guessed, unlike the timetable's fixed 6rem, so the bar sits flush. The map's
   * surfaces leave the variable unset and pin at 0.
   */
  const headerRef = useRef<HTMLDivElement>(null)
  const [headerHeight, setHeaderHeight] = useState(0)
  useEffect(() => {
    const node = headerRef.current
    if (!node) return
    const observer = new ResizeObserver(() => setHeaderHeight(node.offsetHeight))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const handleBackButton = useCallback(() => {
    if (navigationType === 'POP') {
      navigate('/')
    } else {
      history.back()
    }
  }, [navigationType, navigate])

  return (
    <div className="bg-white w-full min-h-screen" style={{ '--station-sticky-top': `${headerHeight}px` } as React.CSSProperties}>
      {header.name && <meta name="description" content={stationPageDescription(params.operator, header.name)} />}
      {/* data-nosnippet: the line badges read as "ALin Soekarno-Hatta" in a snippet. */}
      <div ref={headerRef} className="w-full bg-white/50 backdrop-blur sticky top-0 z-10 border-b-2 border-b-gray-50/20" data-nosnippet>
        <div className="p-8 pb-4 max-w-3xl mx-auto pointer-events-auto flex gap-4 justify-between">
          <div className="flex flex-col gap-1">
            {header.isLoading
              ? (
                  <div className="animate-pulse w-64 h-6 bg-slate-200 rounded-lg" />
                )
              : (
                  <>
                    {header.lines.length > 0 && (
                      <ul className="flex flex-row gap-1 flex-wrap">
                        {resolveLines(deprioritizeLines(sortLineKeysForDisplay(header.lines, params.operator), key => key, params.operator, params.code)).map(line => (
                          <li key={line.lineCode}>
                            <LineRoundel size="SM" code={line.lineCode} color={line.colorCode} operator={params.operator} />
                            <span className="sr-only">{line.name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <h1 className="font-bold text-xl">{header.name}</h1>
                  </>
                )}
          </div>
          <div className="flex gap-4">
            <button
              onClick={handleBackButton}
              aria-label="Tutup halaman stasiun"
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
        <StationContent operator={params.operator} code={params.code} />
      </div>
    </div>
  )
}
