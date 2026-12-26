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

/**
 * Never title it "loading"; Google may index it. The page renders its own description once loaded,
 * or Google quotes the header.
 */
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
      {/* data-nosnippet, in PageHeader: Google reads the badges as "ALin …". */}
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
      {/* Keep live times out of Google's snippet. */}
      <div data-nosnippet>
        <StationContent operator={params.operator} code={params.code} densityInHeader />
      </div>
    </main>
  )
}
