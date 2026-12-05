import { memo, useMemo, type JSX, useEffect, useState, useCallback, useRef } from 'react'
import { Link } from 'react-router'
import useSWR from 'swr'
import {
  ArrowSquareOutIcon,
  BabyIcon,
  BicycleIcon,
  NavigationArrowIcon,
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
  WheelchairIcon,
  PushPinSlashIcon,
  PushPinIcon,
  XIcon
} from '@phosphor-icons/react'
import { OPERATORS, type AmenityType } from '@commute/constants'
import type { StandardResponse } from '@schema/response'
import type { Station } from '@commute/schemas'
import type { CompactLineGroupedTimetable } from '@commute/schemas'
import type { Transfer, StationExit } from '@commute/schemas'
import type { HeadwayRow } from '@commute/schemas'
import type { StationDensity } from '@commute/schemas'
import { directionalBaseName } from 'utils/directional-stations'
import { groupAmenities } from 'utils/amenity-groups'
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
import StationJumpBar, { type JumpSection } from '~/components/station-jump-bar'
import { fetcher } from 'utils/fetcher'
import { normalizeGroupedTimetable } from 'utils/timetable-shim'
import { serviceDayOf } from 'utils/service-day'
import { useNextDayTimetable } from '~/hooks/use-next-day-timetable'
import { sortLinesForDisplay } from '~/utils/lines'
import { useNetworkStatus } from '~/hooks/network'
import { getUnservedStation } from '~/lib/unserved-stations'
import { getRetiredStation } from '~/lib/retired-stations'
import { useLines } from '~/hooks/use-lines'
import { buildFareDestinationPath, buildFareOriginPath } from 'utils/fare-url'
import PaneLink from '~/components/pane-stack/pane-link'
import { readSavedStations, toggleSavedStation } from 'utils/saved-stations'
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
function BekasiTimurMemorial() {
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
  PARKING: <LetterCirclePIcon weight="duotone" className="w-6 h-6 text-blue-500" />,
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
const JUMP_TARGET = 'scroll-mt-[calc(var(--station-sticky-top,0px)+3rem)]'

const StationContent = memo(function StationContent({ operator, code, onSelectDeparture, onIsolateLine }: StationContentProps) {
  const unserved = getUnservedStation(operator, code)
  const retired = getRetiredStation(operator, code)

  const isBekasiTimur = operator.toUpperCase() === 'KCI' && code.toUpperCase() === 'BKST'
  const stationUrl = useMemo(() =>
    new URL(`/stations/${operator}/${code}`, import.meta.env.VITE_API_BASE_URL).href,
  [operator, code]
  )

  const day = serviceDayOf(new Date())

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
  /*
   * Rail only, the mirror of headwayUrl: the density model has no TransJakarta
   * estimate (no usable departures per hour), so TJ pages skip the request.
   */
  const densityUrl = useMemo(() =>
    !usesHeadway
      ? new URL(`/stations/${operator}/${code}/density?day=${day}`, import.meta.env.VITE_API_BASE_URL).href
      : null,
  [operator, code, day, usesHeadway]
  )

  const station = useSWR<StandardResponse<Station>>(unserved ? null : stationUrl, fetcher, swrConfig)
  const timetable = useSWR<StandardResponse<CompactLineGroupedTimetable>>(unserved ? null : timetableUrl, fetcher, swrConfig)
  const timetableData = useMemo(() => normalizeGroupedTimetable(timetable.data?.data), [timetable.data])
  const nextDayLine = useNextDayTimetable(operator, code)
  const transfers = useSWR<StandardResponse<Transfer[]>>(unserved ? null : transfersUrl, fetcher, swrConfig)
  const exits = useSWR<StandardResponse<StationExit[]>>(unserved ? null : exitsUrl, fetcher, swrConfig)
  const headway = useSWR<StandardResponse<HeadwayRow[]>>(unserved ? null : headwayUrl, fetcher, swrConfig)
  const density = useSWR<StandardResponse<StationDensity>>(unserved ? null : densityUrl, fetcher, swrConfig)
  // Line keys on stations and transfers resolve through the dictionary.
  const { lines: resolveLines } = useLines()
  const networkStatus = useNetworkStatus()
  const [saved, setSaved] = useState(false)
  // Whether OTW has been opened onto its "Dari Sini" / "Ke Sini" choices.
  const [otwOpen, setOtwOpen] = useState(false)
  // The reference sections the jump bar scrolls to. Refs rather than ids: a
  // pane stack can mount two of these at once.
  const facilitiesRef = useRef<HTMLElement>(null)
  const exitsRef = useRef<HTMLDivElement>(null)
  const integrationRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (station.isLoading) return
    if (!station.data?.data?.id) {
      setSaved(false)
      return
    }

    setSaved(readSavedStations().includes(station.data.data.id))
  }, [station.isLoading, station?.data?.data])

  const handleSaveStationButton = useCallback(() => {
    if (!station.data?.data?.id) return
    setSaved(toggleSavedStation(station.data?.data?.id).includes(station.data?.data?.id))
  }, [station.data?.data?.id])

  if (unserved) {
    return (
      <div className="flex flex-col max-w-3xl mx-auto pb-8 px-4 mt-4">
        <EmptyState mode="NO_DATA" title={unserved.title} message={unserved.message} />
      </div>
    )
  }

  // Whichever board this page shows is the one worth waiting for.
  if ((usesHeadway ? headway.isLoading : timetable.isLoading) || station.isLoading) {
    return (
      <div className="px-4 pb-8 mt-2 flex flex-col gap-2 max-w-3xl mx-auto">
        <div className="animate-pulse w-full h-72 bg-slate-200 rounded-lg" />
      </div>
    )
  }

  /*
   * Planning a trip here has nothing to do with whether this station publishes
   * a timetable — TransJakarta publishes none at all, and its haltes are
   * exactly the ones a rider is most likely to be heading to. So this is built
   * once and rendered beside the schedule when there is one, and on its own
   * when there isn't.
   *
   * In the map sheet it primes departure picking on the map; on the full page
   * it deep-links to /fare with this station as the destination. Built from the
   * API id, not the route params — params are not case-normalised (see the
   * Bekasi Timur fold above) and the id is canonical.
   */
  //
  // OTW asks which end this station is first, the same "Dari Sini" / "Ke Sini"
  // the search page's rows ask. The answer takes the button row's own slot
  // (see withOtwChoices), so OTW itself only ever opens it.
  const stationId = station.data?.data?.id
  const canOtw = !!onSelectDeparture || !!stationId
  const otwButton = canOtw
    ? (
        <button
          type="button"
          onClick={() => setOtwOpen(true)}
          aria-expanded={otwOpen}
          className="flex flex-row gap-2 justify-center bg-brand text-white font-bold p-4 rounded-xl text-center w-full text-sm cursor-pointer"
        >
          <NavigationArrowIcon className="w-5 h-5" weight="bold" mirrored aria-hidden />
          OTW
        </button>
      )
    : null
  const otwChoices = (() => {
    if (!canOtw) return null
    const choiceClass = 'flex flex-1 items-center justify-center bg-[#F55875] text-white font-bold p-4 rounded-xl text-center text-sm cursor-pointer'
    const ends = [
      { end: 'from' as const, label: 'Dari Sini', path: buildFareOriginPath(stationId) },
      { end: 'to' as const, label: 'Ke Sini', path: buildFareDestinationPath(stationId) }
    ]
    return (
      <>
        {ends.map(({ end, label, path }) => {
          if (onSelectDeparture) {
            return (
              <button key={end} type="button" onClick={() => onSelectDeparture(end)} className={choiceClass}>
                {label}
              </button>
            )
          }
          return path ? <Link key={end} to={path} className={choiceClass}>{label}</Link> : null
        })}
        <button
          type="button"
          onClick={() => setOtwOpen(false)}
          aria-label="Batal OTW"
          className="flex items-center justify-center bg-slate-200 text-brand p-4 rounded-xl cursor-pointer"
        >
          <XIcon weight="bold" className="w-6 h-6" />
        </button>
      </>
    )
  })()
  /*
   * The button row and the OTW choices share one slot: OTW slides the row up
   * and out, and the choices up into its place; X plays it back. Both rows sit
   * in the same grid cell, so the slot is as tall as the taller one and nothing
   * below moves. The row out of view is `inert`, so neither a tab nor a screen
   * reader can land on buttons nobody can see.
   */
  const withOtwChoices = (row: JSX.Element) => {
    if (!otwChoices) return <div className="flex flex-row gap-2">{row}</div>
    /*
     * The rows travel one button-gap apart (gap-2, 0.5rem) rather than edge to
     * edge, so they read as two rows passing instead of one block. Rounded like
     * the buttons so the clip doesn't cut square corners into them as they pass.
     *
     * The fades are shaped so the slot is never empty. Fading both alike left
     * each half-transparent at the same moment and the page's white flashed
     * through. Now the leaving row holds and fades late (delayed), mostly once
     * the clip has already taken it, while the arriving row fades in at once.
     * Whatever is in view is close to opaque throughout. Everything rides
     * --ease-ios-spring, the curve every other entrance in the app uses.
     *
     * Per-row inline transitions, because the leaving and arriving roles swap
     * on every toggle and Tailwind's duration/delay can't differ per property.
     * Reduced motion uses `!` to beat the inline style.
     */
    const EASE = 'var(--ease-ios-spring)'
    const leaving = { transition: `translate 300ms ${EASE}, opacity 150ms ${EASE} 90ms` }
    const arriving = { transition: `translate 300ms ${EASE}, opacity 200ms ${EASE}` }
    const slide = 'col-start-1 row-start-1 flex flex-row gap-2 motion-reduce:transition-none!'
    return (
      <div className="grid overflow-hidden rounded-xl">
        <div
          className={clsx(slide, otwOpen && '-translate-y-[calc(100%+0.5rem)] opacity-0')}
          style={otwOpen ? leaving : arriving}
          inert={otwOpen}
        >
          {row}
        </div>
        <div
          className={clsx(slide, !otwOpen && 'translate-y-[calc(100%+0.5rem)] opacity-0')}
          style={otwOpen ? arriving : leaving}
          inert={!otwOpen}
        >
          {otwChoices}
        </div>
      </div>
    )
  }

  const amenityGroups = groupAmenities(station.data?.data?.amenities ?? [])

  // Only the sections that render: exits and transfers are absent at most
  // stations, and a chip that scrolls nowhere is worse than none.
  const jumpSections: JumpSection[] = [
    { key: 'facilities', label: 'Fasilitas', ref: facilitiesRef },
    ...(exits.data?.data?.length ? [{ key: 'exits', label: 'Pintu Keluar', ref: exitsRef }] : []),
    ...(transfers.data?.data?.length ? [{ key: 'integration', label: 'Integrasi', ref: integrationRef }] : [])
  ]

  return (
    <div className="flex flex-col max-w-3xl mx-auto pb-8 px-4 mt-4">
      {/*
        * Retired-station notice. Sits above everything because it reframes the
        * whole page: the name, lines and facilities below are all still true of
        * the building, but no train calls there. Same amber treatment as the
        * offline banner, which is the established "this page needs a caveat"
        * shape here.
        */}
      {retired && (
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
      )}
      {(() => {
        if (timetableData?.length) {
          return (
            <>
              {networkStatus === 'OFFLINE' && (
                <div className="text-amber-950 bg-amber-100 flex flex-row gap-2 rounded-xl p-4 font-semibold mb-4">
                  <WarningIcon weight="duotone" className="w-6 h-6" />
                  Kamu sedang offline, data mungkin tidak up-to-date
                </div>
              )}
              <DensityBadge range={currentHourRange(density.data?.data, new Date())} />
              {withOtwChoices(
                <>
                  {otwButton}
                  <PaneLink
                    pane={{ kind: 'timetable', operator, code }}
                    className="flex flex-row gap-2 justify-center bg-slate-200 text-brand font-bold p-4 rounded-xl text-center text-sm"
                  >
                    Jadwal
                  </PaneLink>
                  <button
                    onClick={handleSaveStationButton}
                    aria-label={saved ? 'Hapus stasiun ini dari favorit' : 'Simpan stasiun ini ke favorit'}
                    className={clsx('inline-flex flex-row gap-2 justify-center font-bold p-4 rounded-xl text-center text-sm', saved ? 'bg-brand text-white' : 'bg-slate-200 text-brand')}
                  >
                    {saved
                      ? (
                          <PushPinSlashIcon weight="bold" className="w-6 h-6" />
                        )
                      : (
                          <PushPinIcon weight="bold" className="w-6 h-6" />
                        )}
                  </button>
                </>
              )}
              <ul className="flex flex-col gap-2 mt-4">
                {timetableData.map(line => (
                  <LineCard key={line.line} line={line} operator={operator} onIsolateLine={onIsolateLine} nextDayLine={nextDayLine(line)} />
                ))}
              </ul>
              <LastDepartures timetable={timetableData} />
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
              {otwButton && <div className="mb-4">{withOtwChoices(otwButton)}</div>}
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
        <h2 className="font-semibold text-lg px-4">Fasilitas</h2>
        {amenityGroups.length
          ? (
              /* Icon over name, two columns to fit twice the list on screen.
                 Variants fold into one tile (Toilet + Aksesibel, Lift + its
                 areas; see utils/amenity-groups.ts). "Tersedia" is dropped,
                 since being listed already says so.

                 One bordered block rather than separate tiles: the 1px gap over
                 the container's colour draws the inner lines, and an odd count
                 gets a blank cell so the last row doesn't show a grey hole. */
              <ul className="grid grid-cols-2 gap-px mt-4 rounded-xl overflow-hidden border border-slate-200 bg-slate-200">
                {amenityGroups.map(group => (
                  /* min-h: a cell with one line of description, measured
                     (110px), so a row of bare names doesn't sit squatter than
                     its neighbours and the grid keeps an even rhythm. */
                  <li key={group.key} className="flex flex-col gap-2 p-4 min-h-[6.875rem] bg-white">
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
                                        ? <WheelchairIcon weight="bold" className="inline w-3.5 h-3.5 me-1 align-[-2px] text-blue-500" aria-hidden />
                                        : null}
                                      {variant.label}
                                    </span>
                                  )
                                : null}
                              {variant.text ? <span className="text-slate-500">{variant.text}</span> : null}
                            </span>
                          )
                        : null))}
                    </span>
                  </li>
                ))}
                {amenityGroups.length % 2 === 1
                  ? <li aria-hidden className="bg-white" />
                  : null}
              </ul>
            )
          : (
              <p className="mt-4 px-4 text-gray-600">Tidak ada data fasilitas untuk stasiun ini</p>
            )}
      </section>
      {/* The wrapper is the jump target, but StationExits' own section carries
          mt-8 inside it, so it lands 2rem shorter to put that heading where
          the other sections' headings land. */}
      <div ref={exitsRef} className="scroll-mt-[calc(var(--station-sticky-top,0px)+1rem)]">
        <StationExits exits={exits.data?.data} />
      </div>
      {/* Outside the timetable branch on purpose: TJ stops have no timetable
          but still deserve a way to the physical halte. */}
      {station.data?.data?.latitude && station.data.data.longitude
        ? (
            <section className="mt-8">
              <a
                href={`https://maps.google.com/maps?q=${station.data.data.latitude},${station.data.data.longitude}(${encodeURIComponent(station.data.data.name)})`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-row gap-2 justify-center bg-slate-200 text-brand font-bold p-4 rounded-xl text-center w-full text-sm"
              >
                Buka di Google Maps
                <ArrowSquareOutIcon className="w-5 h-5" weight="bold" aria-label="Link eksternal, akan membuka Google Maps" />
              </a>
            </section>
          )
        : null}
      {transfers.data?.data?.length
        ? (
            <section ref={integrationRef} className={clsx('mt-8', JUMP_TARGET)}>
              <h2 className="font-semibold text-lg px-4">Integrasi</h2>
              <ul className="flex flex-col gap-4 mt-4">
                {transfers.data.data.map(transfer => (
                  <li key={transfer.id} className="flex flex-col px-4">
                    <div className="flex flex-col">
                      <span className="font-semibold flex items-start justify-between gap-3">
                        <span className="min-w-0">{transfer.toStation.name}</span>
                        <span className="text-gray-600 flex flex-row items-center h-lh shrink-0">
                          <PersonSimpleWalkIcon weight="bold" className="w-4 h-4" aria-label="Jarak transit" />
                          &nbsp;
                          {transfer.distanceM}
                          m
                        </span>
                      </span>
                      <span className="font-semibold text-gray-600 flex items-center">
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
                          <p className="text-gray-600 mt-1">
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
                          <p className="text-gray-600 mt-1">{transfer.notes}</p>
                        )
                      : null}
                  </li>
                ))}
              </ul>
            </section>
          )
        : null}
    </div>
  )
})

export default StationContent
