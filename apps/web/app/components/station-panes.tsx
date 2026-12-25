import { useLayoutEffect, useRef } from 'react'
import { CaretLeftIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { splitSponsor } from 'utils/labels'
import { lineInk } from 'utils/oklch'
import DensityBadge from '~/components/density-badge'
import EmptyState from '~/components/empty-state'
import FrequencyList from '~/components/frequency-card'
import LastDepartures from '~/components/last-departures'
import LineCard from '~/components/line-card'
import Masonry from '~/components/masonry'
import { pageTitleBackdrop } from '~/components/page-header'
import { PageTitleSkeleton } from '~/components/skeletons'
import {
  BekasiTimurMemorial,
  Facilities,
  GoogleMapsLink,
  Integration,
  OfflineNotice,
  RetiredNotice,
  StationPillActions,
  useStationData,
  useStationDensity,
  type StationHeader
} from '~/components/station-content'
import StationExits from '~/components/station-exits'
import { StationRoundels, type StationLine } from '~/components/station-roundels'
import { useNetworkStatus } from '~/hooks/network'

type StationData = ReturnType<typeof useStationData>

interface Props {
  operator: string
  code: string
  header: StationHeader
  lines: readonly StationLine[]
  onClose: () => void
}

/*
 * The station page on desktop, in home's frame: the station and what doesn't
 * change (transfers, exits, facilities) in a panel, the live board in two
 * columns beside it. Both scroll with the page, and the shorter one waits at its
 * end while the other finishes (usePaneHeight). Phones, the map's cards and hubs stack the
 * same parts in StationContent.
 */
// Scrolls with the page until its end is on screen, then holds there. One that fits never moves.
const PANE = 'sticky top-[min(0px,calc(100dvh-var(--pane-h,100dvh)))]'

function usePaneHeight<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useLayoutEffect(() => {
    const pane = ref.current
    if (!pane) return
    const measure = () => pane.style.setProperty('--pane-h', `${pane.offsetHeight}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])
  return ref
}

export default function StationPanes({ operator, code, header, lines, onClose }: Props) {
  const data = useStationData(operator, code)
  const density = useStationDensity(operator, code)
  const { station, timetable, transfers, exits, usesHeadway, unserved } = data
  const tints = lines.map(line => line.colorCode)
  const { name, sponsor } = splitSponsor(header.name ?? '')
  const infoRef = usePaneHeight<HTMLElement>()
  const boardRef = usePaneHeight<HTMLDivElement>()
  const hasActions = usesHeadway || timetable.isLoading || !!timetable.data?.data?.length

  return (
    <div className="relative" data-nosnippet>
      <div aria-hidden className="absolute inset-x-0 top-0 h-52" style={{ background: pageTitleBackdrop(tints) }} />
      <div className="relative max-w-6xl mx-auto px-6 flex gap-8 items-start">
        <aside ref={infoRef} className={clsx('w-87 shrink-0 pt-6 pb-10 flex flex-col', PANE)} aria-label="Info stasiun">
          {/* The phone header's stack: roundels, name, crowding. */}
          <div className="flex flex-col gap-2 pb-5">
            <div className="flex items-center gap-2 min-h-9">
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup halaman stasiun"
                className="-ml-1 rounded-full w-7 h-7 shrink-0 flex items-center justify-center cursor-pointer"
              >
                <CaretLeftIcon weight="bold" className="w-5 h-5" />
              </button>
              {!header.isLoading && <StationRoundels lines={lines} operator={operator} size="MD" />}
            </div>
            {header.isLoading
              ? <PageTitleSkeleton lines={1} />
              : (
                  <h1 className="font-bold text-3xl leading-tight" style={{ color: lineInk(tints) ?? undefined }}>
                    {name}
                    {sponsor && (
                      <>
                        {' '}
                        <span className="block text-lg font-semibold opacity-75">{sponsor}</span>
                      </>
                    )}
                  </h1>
                )}
            {!header.isLoading && !unserved && <DensityBadge range={density} variant="header" />}
          </div>
          {header.isLoading && <div aria-hidden className="animate-pulse h-12 rounded-full bg-slate-200/70" />}
          {!header.isLoading && !unserved && (
            <>
              {hasActions && (
                <div className="pb-7">
                  <StationPillActions operator={operator} code={code} stationId={station.data?.data?.id} />
                </div>
              )}
              <div className="flex flex-col gap-6">
                {transfers.data?.data?.length ? <section><Integration transfers={transfers.data.data} flush /></section> : null}
                <StationExits exits={exits.data?.data} flush />
                <section><Facilities amenities={station.data?.data?.amenities} flush /></section>
                <GoogleMapsLink station={station.data?.data} />
              </div>
            </>
          )}
        </aside>
        <div ref={boardRef} className={clsx('flex-1 min-w-0 pt-6 pb-10', PANE)}>
          <Board operator={operator} code={code} data={data} />
        </div>
      </div>
    </div>
  )
}

function Board({ operator, code, data }: { operator: string, code: string, data: StationData }) {
  const { unserved, retired, station, timetable, orderedLines, nextDayLine, headway, usesHeadway, isBekasiTimur } = data
  const networkStatus = useNetworkStatus()
  if (unserved) return <EmptyState mode="NO_DATA" title={unserved.title} message={unserved.message} />

  const board = usesHeadway ? headway : timetable
  if (station.isLoading || board.isLoading) {
    return (
      <div className="grid grid-cols-2 gap-4 animate-pulse" aria-hidden>
        <div className="h-72 bg-slate-200 rounded-lg" />
        <div className="h-72 bg-slate-200 rounded-lg" />
      </div>
    )
  }

  const content = () => {
    if (orderedLines.length > 0) {
      return (
        <>
          {networkStatus === 'OFFLINE' && <OfflineNotice />}
          <Masonry columns={2} gap={16} aria-label="Keberangkatan">
            {orderedLines.map(line => (
              <LineCard key={line.line} line={line} operator={operator} nextDayLine={nextDayLine(line)} stationCode={code.toUpperCase()} />
            ))}
          </Masonry>
          <LastDepartures timetable={orderedLines} split />
        </>
      )
    }
    const frequencies = headway.data?.data ?? []
    if (frequencies.length > 0) return <FrequencyList rows={frequencies} split />
    if (networkStatus === 'OFFLINE') return <EmptyState mode="OFFLINE" onRetry={() => board.mutate()} />
    if (board.error) return <EmptyState mode="ERROR" onRetry={() => board.mutate()} />
    if (usesHeadway) return <EmptyState mode="NO_SCHEDULE" />
    return retired ? null : <EmptyState mode="NO_DATA" />
  }

  return (
    <>
      <RetiredNotice retired={retired} />
      {content()}
      {isBekasiTimur && <BekasiTimurMemorial />}
    </>
  )
}
