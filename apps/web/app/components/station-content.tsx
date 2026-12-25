import { memo, useMemo, type JSX, type ReactNode, useRef } from 'react'
import { Link } from 'react-router'
import useSWR from 'swr'
import {
  CalendarDotsIcon,
  ArrowSquareOutIcon,
  BabyIcon,
  BicycleIcon,
  BroadcastIcon,
  ElevatorIcon,
  EscalatorUpIcon,
  LetterCirclePIcon,
  LockersIcon,
  PersonSimpleWalkIcon,
  PlugIcon,
  StarAndCrescentIcon,
  ToiletIcon,
  WarningIcon,
  WheelchairIcon
} from '@phosphor-icons/react'
import { OPERATORS, type AmenityType } from '@commute/constants'
import type { StandardResponse } from '@schema/response'
import type { Station } from '@commute/schemas'
import type { CompactLineGroupedTimetable } from '@commute/schemas'
import type { Transfer, StationExit } from '@commute/schemas'
import type { HeadwayRow } from '@commute/schemas'
import type { DensityRange, StationDensity } from '@commute/schemas'
import { directionalBaseName } from 'utils/directional-stations'
import { groupAmenities } from 'utils/amenity-groups'
import ReportIssueLink from '~/components/report-issue-link'
import LineCard from '~/components/line-card'
import LastDepartures from '~/components/last-departures'
import LineRoundel from '~/components/line-roundel'
import EmptyState from '~/components/empty-state'
import FrequencyList from '~/components/frequency-card'
import DensityBadge from '~/components/density-badge'
import { currentHourRange } from '~/components/density-badge/format'
import ExitLink from '~/components/exit-link'
import ExitBadge from '~/components/exit-badge'
import StationExits from '~/components/station-exits'
import { sectionTitle } from '~/components/section-title'
import StationJumpBar, { type JumpSection } from '~/components/station-jump-bar'
import StationActions from '~/components/station-actions'
import { useSheetSnap } from '~/components/bottom-sheet'
import { fetcher } from 'utils/fetcher'
import { serviceDayOf } from 'utils/service-day'
import { useNextDayTimetable } from '~/hooks/use-next-day-timetable'
import { deprioritizeLines, sortLinesForDisplay } from '~/utils/lines'
import { useNetworkStatus } from '~/hooks/network'
import { getUnservedStation } from '~/lib/unserved-stations'
import { getRetiredStation } from '~/lib/retired-stations'
import { useLines } from '~/hooks/use-lines'
import PaneLink from '~/components/pane-stack/pane-link'
import clsx from 'clsx'

const swrConfig = {
  dedupingInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  focusThrottleInterval: import.meta.env.DEV ? 0 : 60 * 60 * 1000,
  revalidateOnFocus: true,
  shouldRetryOnError: false
}

/**
 * In memoriam block for Stasiun Bekasi Timur.
 *
 * On 27 April 2026 at ~20.57 WIB a KRL Commuter Line (5568A) struck a car
 * on level crossing JPL 85; the Argo Bromo Anggrek following behind could not
 * stop in time and hit the stationary KRL. Sixteen people were killed and
 * around ninety injured. Basarnas confirmed every one of the dead was a woman.
 * May their memories lives.
 */
export function BekasiTimurMemorial() {
  return (
    <section className="mt-8 border-t border-slate-200 pt-6">
      <h2 className="font-semibold text-lg px-4">In Memoriam</h2>
      <p className="mt-3 px-4 text-gray-700 leading-relaxed">
        27 April 2026. Enam belas perempuan yang sedang dalam perjalanan menuju
        suatu tempat kehilangan nyawanya di stasiun ini. Sekitar sembilan puluh
        orang lainnya terluka.
      </p>
      <p className="mt-3 px-4 text-gray-700 leading-relaxed">
        Kami mengenang mereka.
      </p>
    </section>
  )
}

const AMENITY_ICONS: Record<AmenityType, JSX.Element> = {
  TOILET: <ToiletIcon weight="duotone" className="w-6 h-6" />,
  TOILET_ACCESSIBLE: (
    <div className="w-6 h-6 relative">
      <ToiletIcon weight="duotone" className="w-6 h-6" />
      <WheelchairIcon weight="bold" className="w-4 h-4 absolute -bottom-0.5 -right-0.5 bg-blue-500 text-white p-px rounded-full" />
    </div>
  ),
  CHARGING_STATION: <PlugIcon weight="duotone" className="w-6 h-6" />,
  ESCALATOR_UNPAID: <EscalatorUpIcon weight="duotone" className="w-6 h-6" />,
  ESCALATOR_PAID: <EscalatorUpIcon weight="duotone" className="w-6 h-6" />,
  ELEVATOR_UNPAID: <ElevatorIcon weight="duotone" className="w-6 h-6" />,
  ELEVATOR_PAID: <ElevatorIcon weight="duotone" className="w-6 h-6" />,
  PRAYING_ROOM: <StarAndCrescentIcon weight="duotone" className="w-6 h-6 text-green-700" />,
  PARKING: <LetterCirclePIcon weight="duotone" className="w-6 h-6 text-blue-700" />,
  WIFI: <BroadcastIcon weight="duotone" className="w-6 h-6" />,
  BIKE_PARKING: <BicycleIcon weight="duotone" className="w-6 h-6" />,
  LOCKERS: <LockersIcon weight="duotone" className="w-6 h-6" />,
  NURSING_ROOM: <BabyIcon weight="duotone" className="w-6 h-6" />
}

interface StationContentProps {
  operator: string
  code: string
  // Map-only: "Dari Sini"/"Ke Sini" pins this station as that end and primes
  // the map to pick the other, instead of linking to /fare. Supplied by
  // StationSheet; the full station page leaves it unset. Must be referentially
  // stable — it participates in the memo compare.
  onSelectDeparture?: (end: 'from' | 'to') => void
  // Map-only: makes each line card's header isolate that line instead of
  // navigating to its page. Same stability requirement as onSelectDeparture.
  onIsolateLine?: (key: string) => void
  /*
   * Phone map: the sheet docks OTW and the pin above itself (BottomSheet
   * `dock`). The page's own action row, Jadwal included, fades in as the sheet
   * is dragged toward full, where the sheet has become the station page
   * (DockedPageRow and the docked return below).
   */
  dockedActions?: boolean
  // The page draws the crowd badge under the station name itself (PageHeader).
  densityInHeader?: boolean
  // The desktop card floats its pills above the body (StationPillActions), so the body leaves them out.
  actionsElsewhere?: boolean
}

export interface StationHeader {
  isLoading: boolean
  /** Display name, with any directional "Arah …" suffix stripped. */
  name: string | null
  stationId: string | null
  /** Operator-qualified line keys. */
  lines: string[]
  // The station exists (e.g. on the map) but no operator we cover serves it
  // yet, so there is no API record to fetch.
  unserved: boolean
}

interface UseStationDataResult {
  header: StationHeader
}

export function useStationHeader(operator: string, code: string): UseStationDataResult {
  const unserved = getUnservedStation(operator, code)
  const stationUrl = useMemo(() =>
    new URL(`/stations/${operator}/${code}`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code]
  )
  const station = useSWR<StandardResponse<Station>>(unserved ? null : stationUrl, fetcher, swrConfig)

  if (unserved) {
    return {
      header: {
        isLoading: false,
        name: unserved.formattedName,
        stationId: null,
        lines: [],
        unserved: true
      }
    }
  }

  const resolvedName = station.data?.data?.name ?? null

  return {
    header: {
      isLoading: station.isLoading,
      // Directional haltes ("… Arah Utara") are one stop to a rider; the sheet
      // shows the plain name, matching how search presents the joined pair.
      name: resolvedName === null ? null : directionalBaseName(resolvedName),
      stationId: station.data?.data?.id ?? null,
      lines: station.data?.data?.lines ?? [],
      unserved: false
    }
  }
}

/*
 * Where a jumped-to heading lands: under the sticky header (standalone page
 * only, else 0) plus the jump bar's own 3rem (py-2 around a 2rem chip), so it
 * lands flush under the bar and its chip lights.
 */
const JUMP_TARGET = 'scroll-mt-[calc(var(--station-sticky-top,0px)+var(--jump-bar-lead,0px)+3rem)]'

// The docked sheet's page row (a p-4 button): the content moves down this much, plus any gap it lacks, as the row fades in.
const DOCKED_ROW_PX = 56
const DOCKED_ROW_GAP_PX = 16

// The page row inside a docked sheet: faded in with the sheet's rise, tappable
// once it has settled at full. See StationContent's docked return.
function DockedPageRow({ children }: { children: ReactNode }) {
  const settledFull = useSheetSnap() === 'full'
  return (
    <div
      className="absolute inset-x-4 top-0"
      data-docked-page-row
      inert={!settledFull}
    >
      {children}
    </div>
  )
}

/*
 * This hour's crowd forecast for a station, or null. Rail only: the density
 * model has no TransJakarta estimate (no usable departures per hour), so TJ
 * skips the request. Shared by the content and the map's floating header,
 * through the same URL and SWR config, so the two make one request.
 */
export function useStationDensity(operator: string | null, code: string | null): DensityRange | null {
  const unserved = operator && code ? getUnservedStation(operator, code) : null
  const day = serviceDayOf(new Date(), operator)
  const densityUrl = useMemo(() =>
    operator && code && operator !== 'TJ' && !unserved
      ? new URL(`/stations/${operator}/${code}/density?day=${day}`, import.meta.env.VITE_API_BASE_URL).href
      : null,
  [operator, code, day, unserved]
  )
  const density = useSWR<StandardResponse<StationDensity>>(densityUrl, fetcher, swrConfig)
  return currentHourRange(density.data?.data, new Date())
}

// Everything a station's page reads, for the stacked content and the desktop page (station-panes.tsx).
export function useStationData(operator: string, code: string) {
  const unserved = getUnservedStation(operator, code)
  const retired = getRetiredStation(operator, code)

  const isBekasiTimur = operator.toUpperCase() === 'KCI' && code.toUpperCase() === 'BKST'
  const stationUrl = useMemo(() =>
    new URL(`/stations/${operator}/${code}`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code]
  )

  const day = serviceDayOf(new Date(), operator)

  const usesHeadway = operator === 'TJ'
  const timetableUrl = useMemo(() =>
    usesHeadway
      ? null
      : new URL(`/stations/${operator}/${code}/timetable/grouped?compact=1&day=${day}`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code, day, usesHeadway]
  )
  const transfersUrl = useMemo(() =>
    new URL(`/stations/${operator}/${code}/transfers`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code]
  )
  const exitsUrl = useMemo(() =>
    new URL(`/stations/${operator}/${code}/exits`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code]
  )
  /*
   * TJ only. Rail stations show a real departure board, so they never pay for
   * this request — a null SWR key skips the fetch entirely. The endpoint itself
   * serves every operator; it is the station page that has no use for it where a
   * timetable already exists.
   */
  const headwayUrl = useMemo(() =>
    usesHeadway
      ? new URL(`/stations/${operator}/${code}/headway?day=${day}`, import.meta.env.VITE_API_BASE_URL).href
      : null,
  [operator, code, day, usesHeadway]
  )

  const station = useSWR<StandardResponse<Station>>(unserved ? null : stationUrl, fetcher, swrConfig)
  const timetable = useSWR<StandardResponse<CompactLineGroupedTimetable>>(unserved ? null : timetableUrl, fetcher, swrConfig)
  const timetableData = timetable.data?.data
  // Thin service last (DEPRIORITIZED_LINES), for the boards and the last trains alike.
  const orderedLines = useMemo(() => deprioritizeLines(timetableData ?? [], line => line.line, operator, code), [timetableData, operator, code])
  const nextDayLine = useNextDayTimetable(operator, code)
  const transfers = useSWR<StandardResponse<Transfer[]>>(unserved ? null : transfersUrl, fetcher, swrConfig)
  const exits = useSWR<StandardResponse<StationExit[]>>(unserved ? null : exitsUrl, fetcher, swrConfig)
  const headway = useSWR<StandardResponse<HeadwayRow[]>>(unserved ? null : headwayUrl, fetcher, swrConfig)
  return { unserved, retired, station, timetable, orderedLines, nextDayLine, transfers, exits, headway, usesHeadway, isBekasiTimur }
}

export function Facilities({ amenities, flush }: { amenities: Station['amenities'] | undefined, flush?: boolean }) {
  const amenityGroups = groupAmenities(amenities ?? [])
  return (
    <>
      <h2 className={sectionTitle(flush)}>Fasilitas</h2>
      {amenityGroups.length
        ? (
          /* Icon over name, two columns to fit twice the list on screen.
             Variants fold into one tile (Toilet + Aksesibel, Lift + its
             areas; see utils/amenity-groups.ts). "Tersedia" is dropped,
             since being listed already says so.

             One bordered block rather than separate tiles: the 1px gap over
             the container's colour draws the inner lines, and an odd count
             gets a blank cell so the last row doesn't show a grey hole. */
            <ul className={clsx('grid grid-cols-2 gap-px rounded-xl overflow-hidden border border-slate-200 bg-slate-200', flush ? 'mt-2' : 'mt-4')}>
              {amenityGroups.map(group => (
              /* min-h: a cell with one line of description, measured
                 (110px), so a row of bare names doesn't sit squatter than
                 its neighbours and the grid keeps an even rhythm. */
                <li key={group.key} className="flex flex-col gap-2 p-4 min-h-[6.875rem] bg-paper">
                  {AMENITY_ICONS[group.iconType]}
                  <span className="flex flex-col gap-0.5">
                    <span className="font-bold leading-tight">{group.name}</span>
                    {/* Each variant as key over value: its label in the
                      heavier weight (with the wheelchair mark when
                      accessible), its own qualifier under it. Separate
                      lines, so a long qualifier wraps on its own instead
                      of breaking up the label. The plain variant has no
                      label, so only its qualifier shows, if any. */}
                    {group.variants.map((variant, index) => (variant.label || variant.text
                      ? (
                          <span key={index} className="flex flex-col text-sm mt-1 first:mt-0.5">
                            {variant.label
                              ? (
                                  <span className="font-semibold text-slate-700">
                                    {variant.accessible
                                      ? <WheelchairIcon weight="bold" className="inline w-3.5 h-3.5 me-1 align-[-2px] text-blue-700" aria-hidden />
                                      : null}
                                    {variant.label}
                                  </span>
                                )
                              : null}
                            {variant.text ? <span className="text-slate-600">{variant.text}</span> : null}
                          </span>
                        )
                      : null))}
                  </span>
                </li>
              ))}
              {amenityGroups.length % 2 === 1
                ? <li aria-hidden className="bg-paper" />
                : null}
            </ul>
          )
        : (
            <p className={clsx('text-gray-600', flush ? 'mt-2' : 'mt-4 px-4')}>Tidak ada data fasilitas untuk stasiun ini</p>
          )}
    </>
  )
}

export function GoogleMapsLink({ station, className }: { station: Station | undefined, className?: string }) {
  if (!station?.latitude || !station.longitude) return null
  return (
    <section className={className}>
      <a
        href={`https://maps.google.com/maps?q=${station.latitude},${station.longitude}(${encodeURIComponent(station.name)})`}
        target="_blank"
        rel="noopener noreferrer"
        className="flex flex-row gap-2 justify-center bg-slate-200 text-brand font-bold p-4 rounded-xl text-center w-full text-sm"
      >
        Buka di Google Maps
        <ArrowSquareOutIcon className="w-5 h-5" weight="bold" aria-label="Link eksternal, akan membuka Google Maps" />
      </a>
    </section>
  )
}

export function Integration({ transfers, flush }: { transfers: Transfer[], flush?: boolean }) {
  // Line keys on transfers resolve through the dictionary.
  const { lines: resolveLines } = useLines()
  return (
    <>
      <h2 className={sectionTitle(flush)}>Integrasi</h2>
      <ul className={clsx('flex flex-col gap-4', flush ? 'mt-2' : 'mt-4')}>
        {transfers.map(transfer => (
          <li key={transfer.id} className={clsx('flex flex-col', !flush && 'px-4')}>
            <div className={clsx('flex', flush ? 'flex-row flex-wrap items-center gap-x-2' : 'flex-col')}>
              <span className={clsx('font-semibold flex items-start justify-between gap-3', flush && 'w-full')}>
                <span className="min-w-0">{transfer.toStation.name}</span>
                <span className="text-gray-600 flex flex-row items-center h-lh shrink-0">
                  <PersonSimpleWalkIcon weight="bold" className="w-4 h-4" aria-label="Jarak transit" />
                  &nbsp;
                  {transfer.distanceM}
                  m
                </span>
              </span>
              <span className={clsx('font-semibold text-gray-600 flex items-center', flush && 'text-sm')}>
                {/* INTERNAL transfers carry an operator code; EXTERNAL ones
                    only a free-text operator name. */}
                {transfer.dataType === 'INTERNAL'
                  ? OPERATORS[transfer.toStation.operator]?.name ?? transfer.toStation.operator
                  : transfer.toStation.operatorName}
              </span>
              {transfer.dataType === 'INTERNAL' && (() => {
                const transferOperator = transfer.toStation.operator
                // TJ has no line-detail (topology) pages yet, so render its
                // roundels non-clickable rather than linking to a 404.
                const linkable = transferOperator !== 'TJ'
                return (
                  <ul className="flex gap-2 items-center">
                    {sortLinesForDisplay(resolveLines(transfer.toStation.lines), transferOperator).map(line => (
                      <li key={line.lineCode}>
                        {linkable
                          ? (
                              <ExitLink
                                to={`/lines/${transferOperator}/${line.lineCode}`}
                                className="block"
                                aria-label={`Lihat rute ${line.name}`}
                              >
                                <LineRoundel size="SM" code={line.lineCode} color={line.colorCode} operator={transferOperator} />
                              </ExitLink>
                            )
                          : (
                              <>
                                <LineRoundel size="SM" code={line.lineCode} color={line.colorCode} operator={transferOperator} />
                                <span className="sr-only">{line.name}</span>
                              </>
                            )}
                      </li>
                    ))}
                  </ul>
                )
              })()}
            </div>
            {transfer.fromExit || (transfer.dataType === 'INTERNAL' && transfer.toExit)
              ? (
                  <p className={clsx('text-gray-600 mt-1', flush && 'text-sm')}>
                    {transfer.fromExit
                      ? (
                          <>
                            {'Keluar lewat pintu '}
                            <ExitBadge code={transfer.fromExit.ref} className="align-middle" />
                          </>
                        )
                      : null}
                    {transfer.dataType === 'INTERNAL' && transfer.toExit
                      ? (
                          <>
                            {transfer.fromExit ? ', lalu masuk lewat pintu ' : 'Masuk lewat pintu '}
                            <ExitBadge code={transfer.toExit.ref} className="align-middle" />
                          </>
                        )
                      : null}
                  </p>
                )
              : null}
            {transfer.notes
              ? (
                  <p className={clsx('text-gray-600 mt-1', flush && 'text-sm')}>{transfer.notes}</p>
                )
              : null}
          </li>
        ))}
      </ul>
    </>
  )
}

export function RetiredNotice({ retired }: { retired: ReturnType<typeof getRetiredStation> }) {
  if (!retired) return null
  return (
    <div className="text-amber-950 bg-amber-100 flex flex-col gap-2 rounded-xl p-4 mb-4">
      <div className="flex flex-row gap-2 font-semibold">
        <WarningIcon weight="duotone" className="w-6 h-6 shrink-0" />
        <span>{retired.message}</span>
      </div>
      {retired.redirect && (
        <Link
          to={retired.redirect.to}
          className="font-bold underline underline-offset-2 self-start ml-8"
        >
          {retired.redirect.label}
        </Link>
      )}
    </div>
  )
}

export function OfflineNotice() {
  return (
    <div className="text-amber-950 bg-amber-100 flex flex-row gap-2 rounded-xl p-4 font-semibold mb-4">
      <WarningIcon weight="duotone" className="w-6 h-6" />
      Kamu sedang offline, data mungkin tidak up-to-date
    </div>
  )
}

const StationContent = memo(function StationContent({ operator, code, onSelectDeparture, onIsolateLine, dockedActions, densityInHeader, actionsElsewhere }: StationContentProps) {
  const { unserved, retired, station, timetable, orderedLines, nextDayLine, transfers, exits, headway, usesHeadway, isBekasiTimur } = useStationData(operator, code)
  const timetableData = timetable.data?.data
  const densityRange = useStationDensity(operator, code)
  const networkStatus = useNetworkStatus()
  // The reference sections the jump bar scrolls to. Refs rather than ids: a
  // pane stack can mount two of these at once.
  const facilitiesRef = useRef<HTMLElement>(null)
  const exitsRef = useRef<HTMLDivElement>(null)
  const integrationRef = useRef<HTMLElement>(null)

  if (unserved) {
    return (
      <div className="flex flex-col max-w-3xl mx-auto pb-8 px-4 mt-4">
        <EmptyState mode="NO_DATA" title={unserved.title} message={unserved.message} />
        <ReportIssueLink page={`/stations/${operator}/${code}`} className="mt-8 mx-4" />
      </div>
    )
  }

  if (station.isLoading) {
    return (
      <div className="px-4 pb-8 mt-2 flex flex-col gap-2 max-w-3xl mx-auto">
        <div className="animate-pulse w-full h-72 bg-slate-200 rounded-lg" />
      </div>
    )
  }

  // OTW and the pin (StationActions). Docked above the map's bottom sheet on
  // a phone, where the sheet passes `dockedActions` and draws them itself;
  // inline everywhere else. Built from the API id, not the route params, which
  // are not case-normalised (see the Bekasi Timur fold above).
  const stationId = station.data?.data?.id

  // The page's action row, per board: with Jadwal beside a timetable, OTW alone
  // over a TJ halte's frequencies, none where neither loaded.
  const timetableActions = actionsElsewhere
    ? null
    : <StationPillActions operator={operator} code={code} stationId={stationId} onSelectDeparture={onSelectDeparture} />
  const headwayActions = actionsElsewhere ? null : <StationActions stationId={stationId} onSelectDeparture={onSelectDeparture} save={false} />
  const pageActions = timetableData?.length ? timetableActions : usesHeadway ? headwayActions : null

  // The actions need only the station, so they show while the board loads,
  // laid out as the loaded branches lay them out.
  if (usesHeadway ? headway.isLoading : timetable.isLoading) {
    return (
      <div className="flex flex-col max-w-3xl mx-auto pb-8 px-4 mt-4">
        {usesHeadway
          ? (dockedActions || !headwayActions ? null : <div className="mb-4">{headwayActions}</div>)
          : (
              <>
                {dockedActions || densityInHeader ? null : <DensityBadge range={densityRange} />}
                {dockedActions ? null : timetableActions}
              </>
            )}
        <div className={clsx('animate-pulse w-full h-72 bg-slate-200 rounded-lg', !usesHeadway && 'mt-4')} />
      </div>
    )
  }

  // Only the sections that render: exits and transfers are absent at most
  // stations, and a chip that scrolls nowhere is worse than none.
  const jumpSections: JumpSection[] = [
    { key: 'facilities', label: 'Fasilitas', ref: facilitiesRef },
    ...(exits.data?.data?.length ? [{ key: 'exits', label: 'Pintu Keluar', ref: exitsRef }] : []),
    ...(transfers.data?.data?.length ? [{ key: 'integration', label: 'Integrasi', ref: integrationRef }] : [])
  ]

  const body = (
    <>
      {/*
        * Retired-station notice. Sits above everything because it reframes the
        * whole page: the name, lines and facilities below are all still true of
        * the building, but no train calls there. Same amber treatment as the
        * offline banner, which is the established "this page needs a caveat"
        * shape here.
        */}
      <RetiredNotice retired={retired} />
      {(() => {
        if (timetableData?.length) {
          return (
            <>
              {networkStatus === 'OFFLINE' && <OfflineNotice />}
              {/* Docked on the phone map and on the station page, the badge
                  lives under the station's name in the header instead. */}
              {dockedActions || densityInHeader ? null : <DensityBadge range={densityRange} />}
              {dockedActions ? null : timetableActions}
              <ul className="flex flex-col gap-2 mt-4">
                {orderedLines.map(line => (
                  <LineCard key={line.line} line={line} operator={operator} onIsolateLine={onIsolateLine} nextDayLine={nextDayLine(line)} stationCode={code.toUpperCase()} />
                ))}
              </ul>
              <LastDepartures timetable={orderedLines} />
            </>
          )
        }

        if (usesHeadway) {
          const frequencies = headway.data?.data ?? []
          if (frequencies.length === 0 && headway.error) {
            return networkStatus === 'OFFLINE'
              ? <EmptyState mode="OFFLINE" onRetry={() => headway.mutate()} />
              : <EmptyState mode="ERROR" onRetry={() => headway.mutate()} />
          }
          // OTW leads, as it does above a timetable: it is the one action here,
          // and the frequency list can run long enough to push it off screen.
          return (
            <>
              {dockedActions || !headwayActions ? null : <div className="mb-4">{headwayActions}</div>}
              {frequencies.length > 0
                ? <FrequencyList rows={frequencies} />
                : <EmptyState mode="NO_SCHEDULE" />}
            </>
          )
        }
        if (networkStatus === 'OFFLINE') return <EmptyState mode="OFFLINE" onRetry={() => timetable.mutate()} />
        if (timetable.error) return <EmptyState mode="ERROR" onRetry={() => timetable.mutate()} />

        if (retired) return null
        return <EmptyState mode="NO_DATA" />
      })()}
      {isBekasiTimur && <BekasiTimurMemorial />}
      <StationJumpBar sections={jumpSections} />
      {/* Under the jump bar, mt-2 on top of the bar's own py-2 makes the same
          4-unit gap as heading to grid below. Without a bar it keeps the
          ordinary section spacing. */}
      <section ref={facilitiesRef} className={clsx(jumpSections.length < 2 ? 'mt-8' : 'mt-2', JUMP_TARGET)}>
        <Facilities amenities={station.data?.data?.amenities} />
      </section>
      {/* The wrapper is the jump target, but StationExits' own section carries
          mt-8 inside it, so it lands 2rem shorter to put that heading where
          the other sections' headings land. */}
      <div ref={exitsRef} className="scroll-mt-[calc(var(--station-sticky-top,0px)+1rem)]">
        <StationExits exits={exits.data?.data} />
      </div>
      {/* Outside the timetable branch on purpose: TJ stops have no timetable
          but still deserve a way to the physical halte. */}
      <GoogleMapsLink station={station.data?.data} className="mt-8" />
      {transfers.data?.data?.length
        ? (
            <section ref={integrationRef} className={clsx('mt-8', JUMP_TARGET)}>
              <Integration transfers={transfers.data.data} />
            </section>
          )
        : null}
      <ReportIssueLink page={`/stations/${operator}/${code}`} className="mt-8 mx-4" />
    </>
  )

  if (!dockedActions || !pageActions) {
    return <div className="flex flex-col max-w-3xl mx-auto pb-8 px-4 mt-4">{body}</div>
  }

  /*
   * Docked on the phone map, the sheet morphs into the station page as it is
   * dragged up (BottomSheet's --sheet-progress, 0 at peek to 1 at full): the
   * docked pills fade out above while the page's own row fades in here, and
   * everything under it moves down to make room, all with the finger.
   *
   * Transform and opacity only. The row takes no space (absolute) and the
   * content is TRANSLATED down rather than pushed, so nothing reflows per
   * frame: the sheet's one rule. Two consequences, both handled:
   * - a translated list still scrolls as if it had not moved, so a spacer of
   *   the same height at the foot keeps its last stretch reachable at full
   * - the jump bar is sticky inside the moved content, and sticky works in
   *   layout terms, so it would pin that much lower too; its own offset
   *   (--jump-bar-top) is shifted back by the same amount to cancel it. The
   *   jump targets are left alone: scrollIntoView measures the translated
   *   position already
   *
   * The row only takes taps once the sheet has settled at full: below that it
   * is too faint to be what the rider meant to press.
   */
  // The card list's own mt-4 already is the gap under the row; the headway list has none.
  const rowShift = DOCKED_ROW_PX + (timetableData?.length ? 0 : DOCKED_ROW_GAP_PX)
  return (
    <div className="relative flex flex-col max-w-3xl mx-auto pb-8 px-4 mt-4">
      <DockedPageRow>{pageActions}</DockedPageRow>
      <div
        className="flex flex-col"
        data-sheet-content
        style={{
          'translate': `0 calc(var(--sheet-progress, 0) * ${rowShift}px)`,
          'willChange': 'translate',
          '--jump-bar-top': `calc(var(--station-sticky-top, 0px) - var(--sheet-progress, 0) * ${rowShift}px)`
        } as React.CSSProperties}
      >
        {body}
      </div>
      <div aria-hidden style={{ height: rowShift }} />
    </div>
  )
})

export default StationContent

// The desktop card's pills: OTW, Jadwal (a timetable station's) and the pin. TJ haltes show frequencies, so no Jadwal.
export function StationPillActions({ operator, code, stationId, onSelectDeparture }: {
  operator: string
  code: string
  stationId: string | undefined
  onSelectDeparture?: (end: 'from' | 'to') => void
}) {
  if (operator === 'TJ') return <StationActions stationId={stationId} onSelectDeparture={onSelectDeparture} save={false} variant="pill" />
  return (
    <StationActions
      stationId={stationId}
      onSelectDeparture={onSelectDeparture}
      variant="pill"
      extra={<JadwalLink operator={operator} code={code} />}
    />
  )
}

// A timetable station's Jadwal: labelled in the row, an icon-only pill beside the pin in the phone's dock.
export function JadwalLink({ operator, code, docked = false }: { operator: string, code: string, docked?: boolean }) {
  if (operator === 'TJ') return null
  return (
    <PaneLink
      pane={{ kind: 'timetable', operator, code }}
      data-dock-morph={docked ? undefined : 'jadwal'}
      data-dock-jadwal={docked ? '' : undefined}
      aria-label={docked ? 'Jadwal' : undefined}
      className={clsx(
        'shrink-0 flex flex-row items-center justify-center bg-paper text-slate-700 font-bold text-sm',
        // Docked, no gap: the label is folded away until the sheet's morph unfolds it (app.css).
        !docked && 'gap-2',
        docked ? 'p-3 inset-ring-1 inset-ring-edge/5 shadow-lg' : 'px-5 inset-ring-1 inset-ring-edge/10 shadow-sm'
      )}
    >
      <CalendarDotsIcon weight="bold" className={docked ? 'w-6 h-6' : 'w-5 h-5'} aria-hidden />
      {docked ? <span data-dock-label aria-hidden className="overflow-hidden whitespace-nowrap">Jadwal</span> : 'Jadwal'}
    </PaneLink>
  )
}
