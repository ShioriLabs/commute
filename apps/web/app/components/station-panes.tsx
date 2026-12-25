import { splitSponsor } from 'utils/labels'
import { lineInk } from 'utils/oklch'
import ReportIssueLink from '~/components/report-issue-link'
import DensityBadge from '~/components/density-badge'
import EmptyState from '~/components/empty-state'
import FrequencyList from '~/components/frequency-card'
import LastDepartures from '~/components/last-departures'
import LineCard from '~/components/line-card'
import Masonry from '~/components/masonry'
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
import TwoPanes from '~/components/two-panes'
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
 * The station page on desktop: the station and what doesn't change (transfers,
 * exits, facilities) in the panel, the live board in two columns beside it.
 * Phones, the map's cards and phone hubs stack the same parts in StationContent.
 */
export default function StationPanes({ operator, code, header, lines, onClose }: Props) {
  const data = useStationData(operator, code)
  const density = useStationDensity(operator, code)
  const tints = lines.map(line => line.colorCode)
  const { name, sponsor } = splitSponsor(header.name ?? '')

  return (
    <TwoPanes
      tints={tints}
      onClose={onClose}
      closeLabel="Tutup halaman stasiun"
      label="Info stasiun"
      lead={!header.isLoading && <StationRoundels lines={lines} operator={operator} size="MD" />}
      panel={(
        <>
          {/* The phone header's stack: roundels (on the chevron's line), name, crowding. */}
          <div className="flex flex-col gap-2 pb-5">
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
            {!header.isLoading && !data.unserved && <DensityBadge range={density} variant="header" />}
          </div>
          <StationInfo operator={operator} code={code} data={data} />
        </>
      )}
    >
      <StationBoard operator={operator} code={code} data={data} />
    </TwoPanes>
  )
}

/** The panel under the title: actions, transfers, exits, facilities, the report link. */
export function StationInfo({ operator, code, data }: { operator: string, code: string, data: StationData }) {
  const { station, transfers, exits, unserved } = data
  const report = <ReportIssueLink page={`/stations/${operator}/${code}`} />
  if (unserved) return report
  return (
    <>
      <PaneActions operator={operator} code={code} data={data} className="pb-7" />
      {!station.isLoading && (
        <div className="flex flex-col gap-6">
          {transfers.data?.data?.length ? <section><Integration transfers={transfers.data.data} flush /></section> : null}
          <StationExits exits={exits.data?.data} flush />
          <section><Facilities amenities={station.data?.data?.amenities} flush /></section>
          <GoogleMapsLink station={station.data?.data} />
          {report}
        </div>
      )}
    </>
  )
}

/** OTW, Jadwal and the pin; nothing where there is no board to act on. */
export function PaneActions({ operator, code, data, className }: { operator: string, code: string, data: StationData, className?: string }) {
  const { station, timetable, usesHeadway, unserved } = data
  if (unserved) return null
  if (station.isLoading) return <div aria-hidden className="animate-pulse h-12 rounded-full bg-slate-200/70" />
  if (!usesHeadway && !timetable.isLoading && !timetable.data?.data?.length) return null
  return (
    <div className={className}>
      <StationPillActions operator={operator} code={code} stationId={station.data?.data?.id} />
    </div>
  )
}

/** The panel's details laid under a board instead, two across, headed like its sections. */
export function StationDetails({ data }: { data: StationData }) {
  const { station, transfers, exits, unserved } = data
  if (unserved || station.isLoading) return null
  // Bottom padding tops the grid's 16px gap up to the page's section spacing.
  const cell = 'pb-4 *:mt-0'
  return (
    <Masonry columns={2} gap={16} className="mt-8" aria-label="Info stasiun">
      {transfers.data?.data?.length ? <li key="transfers" className={cell}><section><Integration transfers={transfers.data.data} /></section></li> : null}
      {exits.data?.data?.length ? <li key="exits" className={cell}><StationExits exits={exits.data.data} /></li> : null}
      <li key="facilities" className={cell}><section><Facilities amenities={station.data?.data?.amenities} /></section></li>
      <li key="maps" className={cell}><GoogleMapsLink station={station.data?.data} /></li>
    </Masonry>
  )
}

/** The live half: departures (or a halte's frequencies), then the last trains. */
export function StationBoard({ operator, code, data }: { operator: string, code: string, data: StationData }) {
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
