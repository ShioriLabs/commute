import type { Route } from './+types/station'
import { useEffect } from 'react'
import StationContent, { useStationDensity, useStationHeader } from '~/components/station-content'
import DensityBadge from '~/components/density-badge'
import PageHeader, { PAGE_BAR_PX } from '~/components/page-header'
import { StationRoundels, useStationLines } from '~/components/station-roundels'
import { stationPageDescription, stationPageTitle } from '~/lib/page-titles'
import StationPanes from '~/components/station-panes'
import { useIsDesktop } from '~/hooks/is-desktop'
import { servedTitleOr } from '~/lib/boot-title'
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
    { title: servedTitleOr(location.pathname, stationPageTitle(params.operator, null, params.code)) }
  ]
}

export default function StationPage({ params }: Route.ComponentProps) {
  const { header } = useStationHeader(params.operator, params.code)
  const densityRange = useStationDensity(params.operator, params.code)

  useEffect(() => {
    if (header.isLoading || !header.stationId) return

    if (header.name) {
      document.title = stationPageTitle(params.operator, header.name, params.code)
    }
  }, [header.isLoading, header.name, params.operator, params.code])

  const handleBackButton = usePageClose('/')

  const lines = useStationLines(params.operator, params.code, header.lines)

  const isDesktop = useIsDesktop()
  const description = header.name && <meta name="description" content={stationPageDescription(params.operator, header.name)} />

  if (isDesktop) {
    return (
      <main className="bg-ground w-full min-h-screen">
        {description}
        <StationPanes operator={params.operator} code={params.code} header={header} lines={lines} onClose={handleBackButton} />
      </main>
    )
  }

  return (
    <main className="bg-ground w-full min-h-screen" style={{ '--station-sticky-top': `${PAGE_BAR_PX}px` } as React.CSSProperties}>
      {description}
      {/* data-nosnippet (in PageHeader): the line badges read as "ALin Soekarno-Hatta" in a snippet. */}
      <PageHeader
        tints={lines.map(line => line.colorCode)}
        isLoading={header.isLoading}
        skeleton={{ roundels: 2, lines: 1 }}
        eyebrow={<StationRoundels lines={lines} operator={params.operator} size="MD" />}
        title={header.name}
        compactExtra={<StationRoundels lines={lines} operator={params.operator} size="SM" />}
        onClose={handleBackButton}
        closeLabel="Tutup halaman stasiun"
      >
        <DensityBadge range={densityRange} variant="header" />
      </PageHeader>
      {/* The live board is noise as a search snippet ("22.0522.2222.52"), so
          Google is pointed at the meta description instead. */}
      <div data-nosnippet>
        <StationContent operator={params.operator} code={params.code} densityInHeader />
      </div>
    </main>
  )
}
