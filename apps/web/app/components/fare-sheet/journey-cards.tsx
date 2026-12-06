import { useState } from 'react'
import clsx from 'clsx'
import { ArrowCircleRightIcon, CaretDownIcon, MapPinIcon, PersonSimpleWalkIcon, SignInIcon, SignOutIcon, TicketIcon } from '@phosphor-icons/react'
import { OPERATORS } from '@commute/constants'
import type { FareJourney, FareResultLeg, FareResultRideLeg, FareResultTransferLeg } from '@commute/schemas'
import { getForegroundColor, getTintFromColor } from 'utils/colors'
import { formatClock, formatDuration, formatEstimate, formatKm, formatRupiah } from 'utils/format'
import { formatPlatformCode, joinLabels, shortStationName } from 'utils/labels'
import ExitBadge from '~/components/exit-badge'
import LineRoundel from '~/components/line-roundel'
import TransferIcon from '~/components/transfer-icon'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { useClock } from '~/hooks/clock'
import { ConnectionNote, optionNote } from './departure-picker'
import { RideChain, useLegLines } from './journey-chain'
import { estimatedDurationOf } from './journeys'
import { changeAt, leaveInLabel, tileLead, type TimedLeg } from './leg-departures'

export const CHANGE_HINT_COPY: Record<NonNullable<FareResultRideLeg['changeHint']>, string> = {
  ORIGIN_SEAT: 'Keretanya berangkat dari sini',
  SAME_PLATFORM: 'Keretanya bakal berangkat dari peron kamu'
}

const CARD = 'rounded-xl border-2 border-stone-200/40 bg-stone-100/80'
const BAND_PX = 8
const BAND_CENTRE_PX = BAND_PX / 2
const isTj = (leg: FareResultRideLeg) => leg.operator === OPERATORS.TJ.code

// Rides grow by their time (published, else the TJ estimate); walks are a fixed
// three dots, so the bar never implies how long a walk takes.
function ProportionBar({ journey }: { journey: FareJourney }) {
  const legLines = useLegLines()
  return (
    <div className="flex items-center gap-1 h-3" aria-hidden>
      {journey.legs.map((leg, index) => {
        if (leg.type !== 'RIDE') {
          return (
            <span key={index} className="flex gap-0.5">
              {[0, 1, 2].map(dot => <span key={dot} className="w-1.5 h-1.5 rounded-full bg-slate-400" />)}
            </span>
          )
        }
        const seconds = leg.departureAt && leg.arrivalAt
          ? (Date.parse(leg.arrivalAt) - Date.parse(leg.departureAt)) / 1000
          : journey.estimate?.rideS[index] ?? 600
        return (
          <span
            key={index}
            className="h-3 rounded-full"
            style={{ flexGrow: Math.max(60, seconds), flexBasis: 0, background: legLines(leg)[0]?.color ?? LINE_COLOR_FALLBACK }}
          />
        )
      })}
    </div>
  )
}

/** The detail page's head: the row it was opened from, continued. */
export function JourneySummary({ journey }: { journey: FareJourney }) {
  const now = useClock()
  const rides = journey.legs.filter((leg): leg is FareResultRideLeg => leg.type === 'RIDE')
  const boardsAt = rides.find(leg => leg.departureAt)?.departureAt
  const duration = boardsAt && journey.arrivalAt ? formatDuration(boardsAt, journey.arrivalAt) : estimatedDurationOf(journey)
  const leaveIn = boardsAt ? leaveInLabel(boardsAt, now) : null
  return (
    <div className={clsx(CARD, 'mt-2 px-4 py-3')}>
      <div className="flex items-center gap-3">
        <RideChain journey={journey} />
        <span className="ml-auto text-sm font-bold text-brand">{journey.totalFare !== null ? formatRupiah(journey.totalFare) : null}</span>
        <span className="figure text-2xl font-bold tracking-tight">{duration ?? '—'}</span>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2 text-sm font-semibold">
        <span className={clsx(leaveIn && 'text-emerald-700')}>
          {leaveIn ?? (boardsAt ? `Berangkat ${formatClock(boardsAt)}` : 'Bus tanpa jadwal')}
        </span>
        {journey.arrivalAt ? <span className="text-slate-500">{`Tiba ${formatClock(journey.arrivalAt)}`}</span> : null}
      </div>
      <div className="mt-3"><ProportionBar journey={journey} /></div>
    </div>
  )
}

/*
 * The trains this leg can be ridden on, as tiles that sit on the card's top
 * edge. They are the picker: tapping one re-times the legs after it. The
 * chosen train is the line's colour; the rest its pale tint.
 */
function DepartureTiles({ leg, timed, color, onPick }: {
  leg: FareResultRideLeg
  timed: TimedLeg | undefined
  color: string
  onPick: (tripId: string) => void
}) {
  const now = useClock()
  if (!timed) {
    return (
      <div className="relative z-10 -mb-5 px-1 flex">
        <span className="rounded-2xl px-3 py-2 text-sm font-bold text-slate-700" style={{ background: getTintFromColor(color, 0.3) }}>
          Tanpa jadwal
        </span>
      </div>
    )
  }
  const onColor = getForegroundColor(color) === 'LIGHT' ? 'text-white' : 'text-slate-900'
  const elsewhereOf = (headsign: string | undefined) => (headsign && headsign !== leg.headsign ? headsign : null)
  // One tile naming another destination reserves that line on all, so the row keeps one height.
  const anyElsewhere = timed.options.some(option => elsewhereOf(option.departure.headsign))
  return (
    <ul className="relative z-10 -mb-5 -mx-4 px-5 scroll-px-5 flex items-stretch gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Pilih kereta">
      {timed.options.map((option) => {
        const lead = tileLead(option.departure.departureAt, now)
        const note = optionNote(option)
        const blocked = option.blocked !== null
        const elsewhere = elsewhereOf(option.departure.headsign)
        return (
          <li key={option.departure.tripId} className="shrink-0 flex">
            <button
              type="button"
              disabled={blocked}
              aria-pressed={option.selected}
              onClick={() => onPick(option.departure.tripId)}
              aria-label={`${formatClock(option.departure.departureAt)}${elsewhere ? `, ke ${elsewhere}` : ''}, ${note.text}`}
              className={clsx(
                'min-w-[4.5rem] max-w-[7rem] rounded-2xl px-2 py-2 flex flex-col items-center justify-between',
                option.selected ? clsx(onColor, 'shadow-md') : 'text-slate-800',
                blocked ? 'opacity-50 cursor-default' : 'cursor-pointer'
              )}
              style={{ background: option.selected ? color : getTintFromColor(color, 0.25) }}
            >
              <span className={clsx('figure font-black leading-none tabular-nums', lead.unit ? 'text-2xl' : 'text-lg', blocked && 'line-through')}>{lead.value}</span>
              {lead.unit ? <span className="text-[10px] font-bold">{lead.unit}</span> : null}
              {anyElsewhere
                ? (
                    <span className={clsx('mt-0.5 w-full flex items-center justify-center gap-0.5 text-[10px] font-bold leading-tight', !elsewhere && 'invisible')} aria-hidden={!elsewhere}>
                      <ArrowCircleRightIcon weight="fill" aria-hidden className="w-3 h-3 shrink-0" />
                      <span className="truncate">{elsewhere ? shortStationName(elsewhere) : '—'}</span>
                    </span>
                  )
                : null}
              <span className={clsx('mt-0.5 figure text-[10px] leading-tight whitespace-nowrap', option.selected ? 'opacity-85' : note.tight ? 'text-amber-700 font-bold' : 'opacity-70')}>
                {note.text}
              </span>
              {leg.platformCode
                ? (
                    <span className={clsx('mt-1 rounded-full px-1.5 text-[10px] font-black', option.selected ? 'bg-white text-slate-900' : 'bg-white/70')}>
                      {`PERON ${formatPlatformCode(leg.platformCode)}`}
                    </span>
                  )
                : null}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function RideCard({ leg, timed, rideS, onPick }: {
  leg: FareResultRideLeg
  timed: TimedLeg | undefined
  rideS: number | null
  onPick: (tripId: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const legLines = useLegLines()
  const lines = legLines(leg)
  const color = lines[0]?.color ?? LINE_COLOR_FALLBACK
  const directions = [...new Set(lines.map(line => line.headsign).filter((h): h is string => h !== null))]
  const intermediate = leg.stops?.slice(1, -1) ?? []
  const summary = [
    `${leg.stationCount - 1} stasiun`,
    formatKm(leg.distanceM),
    ...(rideS !== null ? [formatEstimate(rideS)] : [])
  ].join(' · ')

  // Nodes centre on the band: it is the rail. Rows start at the card's edge, so
  // `left: BAND_CENTRE` is the band's middle; the card no longer clips (only the
  // band's own layer does), so nodes can overhang it.
  const node = 'absolute top-1/2 -translate-x-1/2 -translate-y-1/2'
  const nodeAt = { left: BAND_CENTRE_PX }

  return (
    <div className="flex flex-col">
      <DepartureTiles leg={leg} timed={timed} color={color} onPick={onPick} />
      <div className="relative rounded-xl pt-7" style={{ background: getTintFromColor(color, 0.16) }}>
        {/* A straight strip clipped by the card's corners, in its own layer so nothing else is clipped. */}
        <span aria-hidden className="absolute inset-0 rounded-xl overflow-hidden pointer-events-none">
          <span className="absolute inset-y-0 left-0" style={{ width: BAND_PX, background: color }} />
        </span>

        <div className="relative pl-7 pr-4 pb-3">
          {/* The line's roundel(s), on the band like the first node of the rail. */}
          <span className="absolute z-10 top-0 flex flex-col gap-1 -translate-x-1/2" style={nodeAt}>
            {lines.map(line => (
              <LineRoundel key={line.key} size="SM" operator={leg.operator} code={line.code} color={line.color as `#${string}`} />
            ))}
          </span>
          {/* As tall as the roundel, so the line's name centres on it. */}
          <p className="min-h-6 flex flex-wrap items-center gap-x-2 font-bold leading-tight">
            {`Naik ${lines.map(line => line.name).join(' / ')}`}
            {/* Missing this one means no leg tonight, not a later one. */}
            {leg.lastService ? <span className="text-xs font-bold text-amber-800 bg-amber-100 rounded-full px-2 py-0.5">Terakhir</span> : null}
          </p>
          {lines.length > 1
            ? <p className="text-sm text-slate-600">{isTj(leg) ? 'Naik salah satu bus' : 'Naik salah satu kereta'}</p>
            : null}
          {/* The filled arrow stands in for "arah". */}
          <p className="mt-0.5 flex items-center gap-1 text-sm font-semibold text-slate-600">
            <ArrowCircleRightIcon weight="fill" aria-hidden className="w-4 h-4 shrink-0" style={{ color }} />
            <span className="sr-only">arah</span>
            {directions.length ? joinLabels(directions) : leg.to.name}
          </p>
          {leg.continuesAs
            ? <p className="mt-0.5 text-sm text-slate-500">{`Ganti nomor di ${shortStationName(leg.continuesAs.station.name)}, tetap di kereta`}</p>
            : null}
        </div>

        {/* Board, ride, alight on the band: hollow where you get on, filled where you get off. */}
        <ol className="relative border-t-2 py-3 flex flex-col gap-2" style={{ borderColor: getTintFromColor(color, 0.3) }}>
          <li className="relative pl-7 pr-4 flex items-center gap-3">
            <span aria-hidden className={clsx(node, 'w-4 h-4 rounded-full bg-white border-4')} style={{ ...nodeAt, borderColor: color }} />
            <span className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{leg.from.name}</span>
              {leg.platformCode
                ? <span className="text-xs font-semibold text-slate-500" aria-label={`Berangkat dari peron ${leg.platformCode}`}>{`Peron ${formatPlatformCode(leg.platformCode)}`}</span>
                : null}
            </span>
            <span className="figure shrink-0 text-sm text-slate-500 tabular-nums">{leg.departureAt ? formatClock(leg.departureAt) : ''}</span>
          </li>
          <li className="pl-7 pr-4">
            {intermediate.length
              ? (
                  <button
                    type="button"
                    onClick={() => setExpanded(value => !value)}
                    aria-expanded={expanded}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 cursor-pointer"
                  >
                    {summary}
                    <CaretDownIcon weight="bold" className={clsx('w-3.5 h-3.5 transition-transform', expanded && 'rotate-180')} />
                  </button>
                )
              : <span className="text-sm text-slate-500">{summary}</span>}
          </li>
          {expanded
            ? intermediate.map((stop, index) => (
                <li key={stop.id} className="relative pl-7 pr-4 flex items-center gap-3 text-sm text-slate-600">
                  {/* A stop passed through: a dot on the band. */}
                  <span aria-hidden className={clsx(node, 'w-1.5 h-1.5 rounded-full bg-white')} style={nodeAt} />
                  <span className="flex-1 min-w-0">{stop.name}</span>
                  {/* stopTimes is index-aligned with `stops`; intermediate starts one in. */}
                  <span className="figure shrink-0 text-slate-500 tabular-nums">{leg.stopTimes?.[index + 1] ? formatClock(leg.stopTimes[index + 1]!) : ''}</span>
                </li>
              ))
            : null}
          <li className="relative pl-7 pr-4 flex items-center gap-3">
            <span aria-hidden className={clsx(node, 'w-4 h-4 rounded-full border-4')} style={{ ...nodeAt, borderColor: color, background: color }} />
            <span className="flex-1 min-w-0 font-bold">{`Turun di ${leg.to.name}`}</span>
            <span className="figure shrink-0 text-sm font-semibold tabular-nums">{leg.arrivalAt ? formatClock(leg.arrivalAt) : ''}</span>
          </li>
        </ol>
      </div>
    </div>
  )
}

function Exits({ leg }: { leg: FareResultTransferLeg }) {
  if (!leg.fromExit && !leg.toExit) return null
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
      {leg.fromExit
        ? (
            <span className="inline-flex items-center gap-1.5">
              <SignOutIcon weight="bold" aria-hidden className="w-4 h-4 opacity-60" />
              keluar
              <ExitBadge code={leg.fromExit.ref} />
              {leg.fromExit.name ? <span className="opacity-70">{leg.fromExit.name}</span> : null}
            </span>
          )
        : null}
      {leg.toExit
        ? (
            <span className="inline-flex items-center gap-1.5">
              <SignInIcon weight="bold" aria-hidden className="w-4 h-4 opacity-60" />
              masuk
              <ExitBadge code={leg.toExit.ref} />
              {leg.toExit.name ? <span className="opacity-70">{leg.toExit.name}</span> : null}
            </span>
          )
        : null}
    </span>
  )
}

function WalkCard({ leg, gap, viaConcourse }: {
  leg: FareResultTransferLeg
  gap: { gapS: number, tight: boolean } | null
  viaConcourse: boolean
}) {
  // A paid corridor (Dukuh Atas via KCI Sudirman) is a ticketed step, not a free walk.
  if (leg.corridorLabel != null && leg.fare != null) {
    return (
      <li className="rounded-xl border-2 border-rose-200 bg-rose-50 px-4 py-3 flex items-start gap-2 text-sm">
        <TicketIcon weight="fill" className="w-4 h-4 shrink-0 mt-0.5 text-rose-500" />
        <span className="flex flex-col">
          <span className="text-rose-700">
            {leg.corridorLabel}
            {' · '}
            <b>{formatRupiah(leg.fare)}</b>
          </span>
          {leg.distanceM > 0 ? <span className="text-slate-500">{`Jalan kaki ±${leg.distanceM} m`}</span> : null}
        </span>
      </li>
    )
  }
  return (
    <li className={clsx(CARD, 'px-4 py-3 flex flex-col gap-2')}>
      <p className="flex items-center gap-2 font-bold">
        <span className="w-7 h-7 shrink-0 rounded-lg bg-slate-700 text-white flex items-center justify-center">
          <PersonSimpleWalkIcon weight="fill" className="w-4 h-4" />
        </span>
        <span className="min-w-0">{leg.distanceM > 0 ? `Jalan ${leg.distanceM} m ke ${leg.to.name}` : `Pindah ke ${leg.to.name}`}</span>
        {gap ? <span className="ml-auto"><ConnectionNote gapS={gap.gapS} tight={gap.tight} /></span> : null}
      </p>
      <Exits leg={leg} />
      {/* The level crossing on the far side will be shut for a train: say which way round. */}
      {viaConcourse ? <p className="text-sm text-amber-700">Perlintasan ditutup, lewat atas</p> : null}
    </li>
  )
}

/*
 * The trip as steps: a card per ride (its trains on top, the line's colour on
 * the band), a card per walk, the destination last.
 */
export function JourneyCards({ journey, timed, onPick }: {
  journey: FareJourney
  timed: TimedLeg[]
  onPick: (legIndex: number, tripId: string) => void
}) {
  const legs: FareResultLeg[] = journey.legs
  const last = legs.at(-1)
  return (
    <ol className="mt-4 flex flex-col gap-3">
      {legs.map((leg, index) => {
        if (leg.type === 'TRANSFER') {
          const next = legs[index + 1]
          return (
            <WalkCard
              key={index}
              leg={leg}
              gap={changeAt(legs, timed, index)}
              viaConcourse={next?.type === 'RIDE' && next.crossingVia === 'CONCOURSE'}
            />
          )
        }
        // Two rides through one station with no walk between: a change on the spot.
        const previous = index > 0 ? legs[index - 1] : null
        const sameStation = previous?.type === 'RIDE' && previous.to.id === leg.from.id
        const gap = sameStation ? changeAt(legs, timed, index) : null
        return (
          <li key={index} className="flex flex-col gap-3">
            {sameStation
              ? (
                  <div className="px-4 flex flex-col text-sm text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <TransferIcon mode={isTj(leg) ? 'bus' : 'train'} className="w-3.5 h-3.5" />
                      {isTj(leg) ? 'Pindah bus' : 'Pindah kereta'}
                      {gap ? <ConnectionNote gapS={gap.gapS} tight={gap.tight} /> : null}
                    </span>
                    {leg.changeHint ? <span className="pl-5 text-xs">{CHANGE_HINT_COPY[leg.changeHint]}</span> : null}
                  </div>
                )
              : null}
            <RideCard
              leg={leg}
              timed={timed.find(entry => entry.index === index)}
              rideS={journey.estimate?.rideS[index] ?? null}
              onPick={tripId => onPick(index, tripId)}
            />
          </li>
        )
      })}
      {last
        ? (
            <li className={clsx(CARD, 'px-4 py-3 flex items-center gap-3')}>
              <MapPinIcon weight="fill" className="w-6 h-6 shrink-0 text-brand" />
              <span className="flex-1 min-w-0 font-bold">{last.to.name}</span>
              <span className="figure font-bold tabular-nums">{journey.arrivalAt ? formatClock(journey.arrivalAt) : ''}</span>
            </li>
          )
        : null}
    </ol>
  )
}
