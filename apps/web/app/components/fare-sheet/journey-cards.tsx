import { type CSSProperties, useState } from 'react'
import clsx from 'clsx'
import { ArrowCircleRightIcon, CaretDownIcon, ClockIcon, MapPinIcon, PersonSimpleWalkIcon, SignInIcon, SignOutIcon, TicketIcon } from '@phosphor-icons/react'
import { OPERATORS } from '@commute/constants'
import type { FareJourney, FareResultLeg, FareResultRideLeg, FareResultTransferLeg } from '@commute/schemas'
import { getForegroundColor, getTintFromColor } from 'utils/colors'
import { lineStroke } from 'utils/oklch'
import { formatClock, formatDuration, formatEstimate, formatKm, formatRupiah } from 'utils/format'
import { formatPlatformCode, joinLabels, shortStationName } from 'utils/labels'
import ExitBadge from '~/components/exit-badge'
import LineRoundel from '~/components/line-roundel'
import TransferIcon from '~/components/transfer-icon'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { useClock } from '~/hooks/clock'
import { useLines } from '~/hooks/use-lines'
import { ConnectionNote, optionNote } from './departure-picker'
import { RideChain, useLegLines } from './journey-chain'
import { estimatedDurationOf } from './journeys'
import { changeAt, leaveInLabel, tileLead, type TimedLeg } from './leg-departures'

export const CHANGE_HINT_COPY: Record<NonNullable<FareResultRideLeg['changeHint']>, string> = {
  ORIGIN_SEAT: 'Keretanya berangkat dari sini',
  SAME_PLATFORM: 'Keretanya bakal berangkat dari peron kamu'
}

const CARD = 'rounded-xl border-2 border-stone-200/40 bg-stone-100/80'
// The trip's rail, centred on the cards' 16px padding line.
const RAIL_PX = 8
const RAIL_INSET_PX = 16 - RAIL_PX / 2
const RAIL_CENTRE_PX = RAIL_INSET_PX + RAIL_PX / 2
const isTj = (leg: FareResultRideLeg) => leg.operator === OPERATORS.TJ.code

/*
 * A leg's lines with the one being ridden first. On a shared trunk (Bekasi /
 * Cibubur) the picked train sets `leg.line` (retimeJourney), so the card, rail
 * and roundels take the colour of the train the rider is actually boarding.
 */
function useRiddenLines() {
  const legLines = useLegLines()
  return (leg: FareResultRideLeg) => {
    const lines = legLines(leg)
    return [...lines.filter(line => line.key === leg.line), ...lines.filter(line => line.key !== leg.line)]
  }
}

// Rides grow by their time (published, else the TJ estimate); walks are a fixed
// three dots, so the bar never implies how long a walk takes.
function ProportionBar({ journey }: { journey: FareJourney }) {
  const legLines = useRiddenLines()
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
            style={{ flexGrow: Math.max(60, seconds), flexBasis: 0, background: lineStroke(legLines(leg)[0]?.color ?? LINE_COLOR_FALLBACK) }}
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
    <div data-unroll className={clsx(CARD, 'mt-2 px-4 py-3')}>
      <div className="flex items-center gap-3">
        <RideChain journey={journey} />
        <span className="ml-auto text-sm font-bold text-brand">{journey.totalFare !== null ? formatRupiah(journey.totalFare) : null}</span>
        <span className="figure text-2xl font-bold tracking-tight">{duration ?? '—'}</span>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2 text-sm font-semibold">
        <span className={clsx(leaveIn && 'text-emerald-700')}>
          {leaveIn ?? (boardsAt ? `Berangkat ${formatClock(boardsAt)}` : 'Bus tanpa jadwal')}
        </span>
        {journey.arrivalAt ? <span className="text-slate-900">{`Tiba ${formatClock(journey.arrivalAt)}`}</span> : null}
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
  const { line: lookupLine } = useLines()
  if (!timed) {
    return (
      <div className="relative z-10 -mb-5 flex">
        <span className="rounded-2xl px-3 py-2 text-sm font-bold text-slate-900" style={{ background: getTintFromColor(color, 0.3) }}>
          Tanpa jadwal
        </span>
      </div>
    )
  }
  // Each train in its own line's colour: on a shared trunk the tiles mix Bekasi and Cibubur.
  const colorOf = (key: string) => lookupLine(key)?.colorCode ?? color
  const elsewhereOf = (headsign: string | undefined) => (headsign && headsign !== leg.headsign ? headsign : null)
  // One tile naming another destination reserves that line on all, so the row keeps one height.
  const anyElsewhere = timed.options.some(option => elsewhereOf(option.departure.headsign))
  return (
    <ul className="relative z-10 -mb-5 -mx-4 px-4 scroll-px-4 flex items-stretch gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Pilih kereta">
      {timed.options.map((option) => {
        const lead = tileLead(option.departure.departureAt, now)
        const note = optionNote(option)
        const blocked = option.blocked !== null
        const elsewhere = elsewhereOf(option.departure.headsign)
        const tileColor = colorOf(option.departure.line)
        const onColor = getForegroundColor(tileColor) === 'LIGHT' ? 'text-white' : 'text-ink'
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
              style={{ background: option.selected ? tileColor : getTintFromColor(tileColor, 0.25) }}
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
                    <span className={clsx('mt-1 rounded-full px-1.5 text-[10px] font-black', option.selected ? 'bg-white text-ink' : 'bg-paper/70')}>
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
  const legLines = useRiddenLines()(leg)
  // A picked train settles which line of a shared trunk this is; untimed legs still list them all.
  const picked = legLines.filter(line => line.key === timed?.chosen.line)
  const lines = picked.length ? picked : legLines
  const color = lines[0]?.color ?? LINE_COLOR_FALLBACK
  const directions = [...new Set(lines.map(line => line.headsign).filter((h): h is string => h !== null))]
  const intermediate = leg.stops?.slice(1, -1) ?? []
  const summary = [
    `${leg.stationCount - 1} stasiun`,
    formatKm(leg.distanceM),
    ...(rideS !== null ? [formatEstimate(rideS)] : [])
  ].join(' · ')

  // Rows start at the card's edge, so `left: RAIL_CENTRE_PX` is the rail's middle.
  const node = 'absolute z-[2] top-1/2 -translate-x-1/2 -translate-y-1/2'
  const nodeAt = { left: RAIL_CENTRE_PX }

  return (
    <div className="flex flex-col">
      <DepartureTiles leg={leg} timed={timed} color={color} onPick={onPick} />
      <div className="relative rounded-xl pt-7" style={{ background: getTintFromColor(color, 0.16) }}>
        <div className="relative pl-11 pr-4 pb-3">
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
            ? <p className="text-sm text-slate-900">{isTj(leg) ? 'Naik salah satu bus' : 'Naik salah satu kereta'}</p>
            : null}
          {/* The filled arrow stands in for "arah". */}
          <p className="mt-0.5 flex items-center gap-1 text-sm font-semibold text-slate-900">
            <ArrowCircleRightIcon weight="fill" aria-hidden className="w-4 h-4 shrink-0" style={{ color: lineStroke(color) }} />
            <span className="sr-only">arah</span>
            {directions.length ? joinLabels(directions) : leg.to.name}
          </p>
          {leg.continuesAs
            ? <p className="mt-0.5 text-sm text-slate-900">{`Ganti nomor di ${shortStationName(leg.continuesAs.station.name)}, tetap di kereta`}</p>
            : null}
        </div>

        {/* Board, ride, alight on the band: hollow where you get on, filled where you get off. */}
        <ol className="relative border-t-2 py-3 flex flex-col gap-2" style={{ borderColor: getTintFromColor(color, 0.3) }}>
          <li className="relative pl-11 pr-4 flex items-center gap-3">
            <span aria-hidden className={clsx(node, 'w-4 h-4 rounded-full bg-white border-4')} style={{ ...nodeAt, borderColor: lineStroke(color) }} />
            <span className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{leg.from.name}</span>
              {leg.platformCode
                ? <span className="text-xs font-semibold text-slate-900" aria-label={`Berangkat dari peron ${leg.platformCode}`}>{`Peron ${formatPlatformCode(leg.platformCode)}`}</span>
                : null}
            </span>
            <span className="figure shrink-0 text-sm text-slate-900 tabular-nums">{leg.departureAt ? formatClock(leg.departureAt) : ''}</span>
          </li>
          <li className="pl-11 pr-4">
            {intermediate.length
              ? (
                  <button
                    type="button"
                    onClick={() => setExpanded(value => !value)}
                    aria-expanded={expanded}
                    className="inline-flex items-center gap-1 text-sm font-semibold text-slate-900 cursor-pointer"
                  >
                    {summary}
                    <CaretDownIcon weight="bold" className={clsx('w-3.5 h-3.5 transition-transform', expanded && 'rotate-180')} />
                  </button>
                )
              : <span className="text-sm text-slate-900">{summary}</span>}
          </li>
          {expanded
            ? intermediate.map((stop, index) => (
                <li key={stop.id} className="relative pl-11 pr-4 flex items-center gap-3 text-sm text-slate-900">
                  {/* A stop passed through: a dot on the band. */}
                  <span aria-hidden className={clsx(node, 'w-1.5 h-1.5 rounded-full bg-white')} style={nodeAt} />
                  <span className="flex-1 min-w-0">{stop.name}</span>
                  {/* stopTimes is index-aligned with `stops`; intermediate starts one in. */}
                  <span className="figure shrink-0 text-slate-900 tabular-nums">{leg.stopTimes?.[index + 1] ? formatClock(leg.stopTimes[index + 1]!) : ''}</span>
                </li>
              ))
            : null}
          <li className="relative pl-11 pr-4 flex items-center gap-3">
            <span aria-hidden className={clsx(node, 'w-4 h-4 rounded-full border-4')} style={{ ...nodeAt, borderColor: lineStroke(color), background: lineStroke(color) }} />
            <span className="flex-1 min-w-0 font-bold">{`Turun di ${leg.to.name}`}</span>
            <span className="figure shrink-0 text-sm font-semibold tabular-nums">{leg.arrivalAt ? formatClock(leg.arrivalAt) : ''}</span>
          </li>
        </ol>
      </div>
    </div>
  )
}

function ExitRow({ exit, way }: { exit: NonNullable<FareResultTransferLeg['fromExit']>, way: 'keluar' | 'masuk' }) {
  const Icon = way === 'keluar' ? SignOutIcon : SignInIcon
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-slate-900">
      <Icon weight="bold" aria-hidden className="w-4 h-4 opacity-60" />
      {way}
      <ExitBadge code={exit.ref} />
      {exit.name ? <span className="opacity-70">{exit.name}</span> : null}
    </p>
  )
}

// One stretch of the trip's rail, the full height of its step so the stretches
// meet: solid in a line's colour on a ride, dotted grey on foot. Above card
// backgrounds, under nodes and tiles.
function RailStretch({ color, dotted = false, end = false, top, bottom }: {
  color?: string
  dotted?: boolean
  end?: boolean
  // Explicit extents, in px from the step's top / bottom edge (a negative top reaches into the step above).
  top?: number
  bottom?: number
}) {
  return (
    <span
      aria-hidden
      // Only a ride's top is ever bare: its bottom runs into the next stretch or under a node.
      className={clsx('absolute z-[1]', !dotted && !end && 'rounded-t-full', top === undefined && 'top-0', bottom === undefined && (end ? 'bottom-1/2' : 'bottom-0'))}
      style={{
        ...(top !== undefined ? { top } : {}),
        ...(bottom !== undefined ? { bottom } : {}),
        left: RAIL_INSET_PX,
        width: RAIL_PX,
        ...(dotted
          ? {
              backgroundImage: 'radial-gradient(circle, var(--color-slate-400) 2.5px, transparent 3px)',
              backgroundSize: `${RAIL_PX}px 10px`,
              backgroundRepeat: 'repeat-y'
            }
          : { background: color && lineStroke(color) })
      }}
    />
  )
}

// The step cards' border-2: an absolute `left` inside them starts past it.
const CARD_BORDER_PX = 2
// A ride step's alight node, up from the step's bottom: its pb-3, the stop list's py-3, half the row.
const ALIGHT_NODE_FROM_BOTTOM_PX = 12 + 12 + 12

// A step's mark on the rail: the walker, the ticket, the pin. `bordered`: inside a border-2 card.
function RailNode({ children, className, top = false, bordered = true }: { children: React.ReactNode, className?: string, top?: boolean, bordered?: boolean }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'absolute z-[2] -translate-x-1/2 w-6 h-6 rounded-full flex items-center justify-center',
        // `top`: level with a card's first line, the way a ride's roundel sits.
        top ? 'top-2' : 'top-1/2 -translate-y-1/2',
        className
      )}
      style={{ left: RAIL_CENTRE_PX - (bordered ? CARD_BORDER_PX : 0) }}
    >
      {children}
    </span>
  )
}

// The step's destination, as a ride names its direction: the filled arrow stands in for "ke".
function Toward({ name }: { name: string }) {
  return (
    <p className="mt-0.5 flex items-start gap-1 text-sm font-semibold text-slate-900">
      <span className="h-lh flex items-center shrink-0"><ArrowCircleRightIcon weight="fill" aria-hidden className="w-4 h-4 text-slate-900" /></span>
      <span className="sr-only">ke</span>
      <span className="min-w-0">{name}</span>
    </p>
  )
}

/*
 * A walk, off the cards: just the dotted rail, the walker on it, and what to
 * do beside it, as Transit, Naver and JR East set theirs. Boxing it made a grey
 * card the rail had to cut through, competing with the rides it joins.
 */
function WalkCard({ leg, gap, viaConcourse }: {
  leg: FareResultTransferLeg
  gap: { gapS: number, tight: boolean } | null
  viaConcourse: boolean
}) {
  // A paid corridor (Dukuh Atas via KCI Sudirman) is a ticketed step, not a free walk.
  if (leg.corridorLabel != null && leg.fare != null) {
    return (
      <div className="relative pl-11 pr-4 py-2 flex flex-col text-sm">
        <RailNode top bordered={false} className="bg-rose-500 text-white"><TicketIcon weight="fill" className="w-3.5 h-3.5" /></RailNode>
        <p className="min-h-6 flex items-center gap-2 font-bold text-rose-700">
          <span className="min-w-0">{leg.corridorLabel}</span>
          <span className="shrink-0 figure">{`· ${formatRupiah(leg.fare)}`}</span>
        </p>
        <Toward name={leg.to.name} />
        {leg.distanceM > 0 ? <p className="mt-0.5 text-slate-900">{`Jalan kaki ±${leg.distanceM} m`}</p> : null}
      </div>
    )
  }
  return (
    <div className="relative pl-11 pr-4 py-2 flex flex-col text-sm">
      <RailNode top bordered={false} className="bg-slate-700 text-ground"><PersonSimpleWalkIcon weight="fill" className="w-3.5 h-3.5" /></RailNode>
      <p className="min-h-6 flex items-center font-bold text-slate-900">
        {leg.distanceM > 0 ? `Jalan ${leg.distanceM} m` : 'Pindah'}
      </p>
      <Toward name={leg.to.name} />
      {/* In walking order: out of one station, the change's time, into the next. */}
      {leg.fromExit || leg.toExit || gap
        ? (
            <div className="mt-1.5 flex flex-col gap-1">
              {leg.fromExit ? <ExitRow exit={leg.fromExit} way="keluar" /> : null}
              {gap
                ? (
                    <p className="flex items-center gap-1.5">
                      <ClockIcon weight="bold" aria-hidden className="w-4 h-4 text-slate-500" />
                      <ConnectionNote gapS={gap.gapS} tight={gap.tight} />
                    </p>
                  )
                : null}
              {leg.toExit ? <ExitRow exit={leg.toExit} way="masuk" /> : null}
            </div>
          )
        : null}
      {/* The level crossing on the far side will be shut for a train: say which way round. */}
      {viaConcourse ? <p className="mt-1 text-amber-700">Perlintasan ditutup, lewat atas</p> : null}
    </div>
  )
}

/*
 * The trip as steps on one rail: a card per ride (its trains on top), a card
 * per walk, the destination last. Steps touch (spacing is padding inside each)
 * so their rail stretches join into one line.
 */
export function JourneyCards({ journey, timed, onPick }: {
  journey: FareJourney
  timed: TimedLeg[]
  onPick: (legIndex: number, tripId: string) => void
}) {
  const legLines = useRiddenLines()
  const legs: FareResultLeg[] = journey.legs
  const last = legs.at(-1)
  return (
    <ol data-unroll className="mt-4 flex flex-col" style={{ '--unroll-i': 1 } as CSSProperties}>
      {legs.flatMap((leg, index) => {
        if (leg.type === 'TRANSFER') {
          const next = legs[index + 1]
          return [
            <li key={index} className="relative pb-3">
              {/* One element from the previous ride's alight node, so the dots never restart. */}
              <RailStretch dotted top={legs[index - 1]?.type === 'RIDE' ? -ALIGHT_NODE_FROM_BOTTOM_PX : undefined} />
              <WalkCard
                leg={leg}
                gap={changeAt(legs, timed, index)}
                viaConcourse={next?.type === 'RIDE' && next.crossingVia === 'CONCOURSE'}
              />
            </li>
          ]
        }
        // Two rides through one station with no walk between: a change on the spot.
        const previous = index > 0 ? legs[index - 1] : null
        const sameStation = previous?.type === 'RIDE' && previous.to.id === leg.from.id
        const gap = sameStation ? changeAt(legs, timed, index) : null
        const color = legLines(leg)[0]?.color ?? LINE_COLOR_FALLBACK
        return [
          ...(sameStation
            ? [
                <li key={`${index}-change`} className="relative pb-3">
                  <RailStretch dotted top={-ALIGHT_NODE_FROM_BOTTOM_PX} />
                  {/* A change on the spot, set like a walk: node on the rail, where to, how long. */}
                  <div className="relative pl-11 pr-4 py-2 flex flex-col text-sm">
                    <RailNode top bordered={false} className="bg-slate-700 text-ground">
                      <TransferIcon mode={isTj(leg) ? 'bus' : 'train'} className="w-3.5 h-3.5" arrowsClassName="text-slate-900" />
                    </RailNode>
                    <p className="min-h-6 flex items-center font-bold text-slate-900">{isTj(leg) ? 'Pindah bus' : 'Pindah kereta'}</p>
                    {leg.platformCode ? <Toward name={`Peron ${formatPlatformCode(leg.platformCode)}`} /> : null}
                    {gap
                      ? (
                          <p className="mt-1.5 flex items-center gap-1.5">
                            <ClockIcon weight="bold" aria-hidden className="w-4 h-4 text-slate-500" />
                            <ConnectionNote gapS={gap.gapS} tight={gap.tight} />
                          </p>
                        )
                      : null}
                    {leg.changeHint ? <p className="mt-1 text-slate-900">{CHANGE_HINT_COPY[leg.changeHint]}</p> : null}
                  </div>
                </li>
              ]
            : []),
          <li key={index} className="relative pb-3">
            {/* The line's colour ends on the alight node (the next step's dots reach up to
                meet it); straight into the pin when it is the last ride. */}
            {index === legs.length - 1
              ? <RailStretch color={color} />
              : <RailStretch color={color} bottom={ALIGHT_NODE_FROM_BOTTOM_PX} />}
            <RideCard
              leg={leg}
              timed={timed.find(entry => entry.index === index)}
              rideS={journey.estimate?.rideS[index] ?? null}
              onPick={tripId => onPick(index, tripId)}
            />
          </li>
        ]
      })}
      {last
        ? (
            <li className="relative">
              {/* The rail ends on the pin. */}
              <RailStretch dotted={last.type === 'TRANSFER'} color={last.type === 'RIDE' ? legLines(last)[0]?.color ?? LINE_COLOR_FALLBACK : undefined} end />
              <div className={clsx(CARD, 'relative pl-11 pr-4 py-3 flex items-center gap-3')}>
                <RailNode className="bg-paper text-brand"><MapPinIcon weight="fill" className="w-5 h-5" /></RailNode>
                <span className="flex-1 min-w-0 font-bold">{last.to.name}</span>
                <span className="figure font-bold tabular-nums">{journey.arrivalAt ? formatClock(journey.arrivalAt) : ''}</span>
              </div>
            </li>
          )
        : null}
    </ol>
  )
}
