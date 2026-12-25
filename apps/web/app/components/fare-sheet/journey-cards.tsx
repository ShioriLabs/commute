import { type CSSProperties, type ReactNode, useState } from 'react'
import clsx from 'clsx'
import { ArrowCircleRightIcon, CaretDownIcon, ClockIcon, MapPinIcon, PersonSimpleWalkIcon, SignInIcon, SignOutIcon, TicketIcon } from '@phosphor-icons/react'
import { OPERATORS } from '@commute/constants'
import type { OtwJourney } from '@commute/schemas'
import { getForegroundColor, getTintFromColor } from 'utils/colors'
import { lineStroke } from 'utils/oklch'
import { formatClock, formatDuration, formatEstimate, formatKm, formatFare, formatRupiah } from 'utils/format'
import { boardsAtOf } from 'utils/journey-key'
import { formatPlatformCode, joinLabels, shortStationName } from 'utils/labels'
import ExitBadge from '~/components/exit-badge'
import LineRoundel from '~/components/line-roundel'
import TransferIcon from '~/components/transfer-icon'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { useClock } from '~/hooks/clock'
import { useLines } from '~/hooks/use-lines'
import { ConnectionNote, optionNote } from './departure-picker'
import CarPositionHint from './car-position-hint'
import { RideChain, useLegLines } from './journey-chain'
import { estimatedDurationOf, walkLength, walkOnlyLength } from './journeys'
import { changeBetween, leaveInLabel, tileLead, type TimedLeg } from './leg-departures'
import { endsOf, rowsOf, type BoardStep, type ChangeItem, type GateStep, type Ride, type TimelineRow } from './steps'

export const CHANGE_HINT_COPY: Record<NonNullable<BoardStep['hint']>, string> = {
  ORIGIN_SEAT: 'Keretanya berangkat dari sini',
  SAME_PLATFORM: 'Keretanya bakal berangkat dari peron kamu'
}

const CARD = 'rounded-xl border-2 border-stone-200/40 bg-stone-100/80'
// The trip's rail, centred on the cards' 16px padding line.
const RAIL_PX = 8
const RAIL_INSET_PX = 16 - RAIL_PX / 2
const RAIL_CENTRE_PX = RAIL_INSET_PX + RAIL_PX / 2
const DOTS = {
  backgroundImage: 'radial-gradient(circle, var(--color-slate-400) 2.5px, transparent 3px)',
  backgroundSize: `${RAIL_PX}px 10px`,
  backgroundRepeat: 'repeat-y'
}
const isTj = (leg: Ride) => leg.operator === OPERATORS.TJ.code

/*
 * A leg's lines with the one being ridden first. On a shared trunk (Bekasi /
 * Cibubur) the picked train sets `leg.line` (retimeJourney), so the card, rail
 * and roundels take the colour of the train the rider is actually boarding.
 */
function useRiddenLines() {
  const legLines = useLegLines()
  return (leg: Ride) => {
    const lines = legLines(leg)
    return [...lines.filter(line => line.key === leg.line), ...lines.filter(line => line.key !== leg.line)]
  }
}

// Rides grow by their time (published, else the TJ estimate); walks are a fixed
// three dots, so the bar never implies how long a walk takes.
function ProportionBar({ journey }: { journey: OtwJourney }) {
  const legLines = useRiddenLines()
  return (
    <div className="flex items-center gap-1 h-3" aria-hidden>
      {rowsOf(journey).map((row, index) => {
        if (row.type !== 'RIDE') {
          if (!row.items.some(item => item.kind === 'WALK')) return null
          return (
            <span key={index} className="flex gap-0.5">
              {[0, 1, 2].map(dot => <span key={dot} className="w-1.5 h-1.5 rounded-full bg-slate-400" />)}
            </span>
          )
        }
        return (
          <span
            key={index}
            className="h-3 rounded-full"
            style={{ flexGrow: Math.max(60, row.ride.durationS ?? 600), flexBasis: 0, background: lineStroke(legLines(row.ride)[0]?.color ?? LINE_COLOR_FALLBACK) }}
          />
        )
      })}
    </div>
  )
}

/** The detail page's head: the row it was opened from, continued. */
export function JourneySummary({ journey }: { journey: OtwJourney }) {
  const now = useClock()
  const boardsAt = boardsAtOf(journey)
  const duration = boardsAt && journey.arrivalAt ? formatDuration(boardsAt, journey.arrivalAt) : estimatedDurationOf(journey)
  const onFoot = walkOnlyLength(journey)
  const leaveIn = boardsAt ? leaveInLabel(boardsAt, now) : null
  return (
    <div data-unroll className={clsx(CARD, 'mt-2 px-4 py-3')}>
      <div className="flex items-center gap-3">
        <RideChain journey={journey} />
        <span className="ml-auto text-sm font-bold text-brand">{journey.totalFare !== null ? formatFare(journey.totalFare) : null}</span>
        <span className="figure text-2xl font-bold tracking-tight">{duration ?? onFoot ?? '—'}</span>
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2 text-sm font-semibold">
        <span className={clsx(leaveIn && 'text-emerald-700')}>
          {leaveIn ?? (boardsAt ? `Berangkat ${formatClock(boardsAt)}` : onFoot ? 'Jalan kaki aja' : 'Bus tanpa jadwal')}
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
  leg: Ride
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
              {leg.board.platform
                ? (
                    <span className={clsx('mt-1 rounded-full px-1.5 text-[10px] font-black', option.selected ? 'bg-white text-ink' : 'bg-paper/70')}>
                      {`PERON ${formatPlatformCode(leg.board.platform)}`}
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

function RideCard({ leg, next, exit, stays, ends, timed, onPick }: {
  leg: Ride
  next: Ride | null
  /** Leaving the station it ends at: still inside it, so still on this card. */
  exit: ChangeLine | null
  /** The next train leaves from this same station. */
  stays: boolean
  /** The trip is over where this ride is. */
  ends: boolean
  timed: TimedLeg | undefined
  onPick: (tripId: string) => void
}) {
  const [expanded, setExpanded] = useState(false)
  const legLines = useRiddenLines()(leg)
  // A picked train settles which line of a shared trunk this is; untimed legs still list them all.
  const picked = legLines.filter(line => line.key === timed?.chosen.line)
  const lines = picked.length ? picked : legLines
  const color = lines[0]?.color ?? LINE_COLOR_FALLBACK
  const directions = [...new Set(lines.map(line => line.headsign).filter((h): h is string => h !== null))]
  const intermediate = leg.stops.slice(1, -1)
  const summary = [
    `${leg.stops.length - 1} stasiun`,
    formatKm(leg.distanceM),
    ...(leg.board.at === undefined && leg.durationS !== undefined ? [formatEstimate(leg.durationS)] : [])
  ].join(' · ')

  // Rows start at the card's edge, so `left: RAIL_CENTRE_PX` is the rail's middle.
  // Level with a row's first line, however far its name wraps.
  const node = 'absolute z-[2] top-[0.5lh] -translate-x-1/2 -translate-y-1/2'
  const nodeAt = { left: RAIL_CENTRE_PX }
  const tint = getTintFromColor(color, 0.16)
  const dotsOver = { left: RAIL_INSET_PX, width: RAIL_PX, ...DOTS, backgroundPosition: 'bottom', backgroundColor: tint }

  return (
    <div className="flex flex-col">
      <DepartureTiles leg={leg} timed={timed} color={color} onPick={onPick} />
      <div className="relative rounded-xl pt-7" style={{ background: tint }}>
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
            {leg.board.lastService ? <span className="text-xs font-bold text-amber-800 bg-amber-100 rounded-full px-2 py-0.5">Terakhir</span> : null}
          </p>
          {lines.length > 1
            ? <p className="text-sm text-slate-900">{isTj(leg) ? 'Naik salah satu bus' : 'Naik salah satu kereta'}</p>
            : null}
          {/* The filled arrow stands in for "arah". */}
          <p className="mt-0.5 flex items-start gap-1 text-sm font-semibold text-slate-900">
            <span className="h-lh flex items-center shrink-0"><ArrowCircleRightIcon weight="fill" aria-hidden className="w-4 h-4" style={{ color: lineStroke(color) }} /></span>
            <span className="sr-only">arah</span>
            {directions.length ? joinLabels(directions) : leg.alight.station.name}
          </p>
          {leg.stays.map(stay => (
            <p key={stay.id} className="mt-0.5 text-sm text-slate-900">{`Ganti nomor di ${shortStationName(stay.station.name)}, tetap di kereta`}</p>
          ))}
        </div>

        {/* Board, ride, alight on the band: hollow where you get on, filled where you get off. */}
        <ol className="relative border-t-2 py-3 flex flex-col gap-2" style={{ borderColor: getTintFromColor(color, 0.3) }}>
          <li className="relative pl-11 pr-4 flex items-baseline gap-3">
            <span aria-hidden className={clsx(node, 'w-4 h-4 rounded-full bg-white border-4')} style={{ ...nodeAt, borderColor: lineStroke(color) }} />
            <span className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-2">
              <span className="font-semibold">{leg.board.station.name}</span>
              {leg.board.platform
                ? <span className="text-xs font-semibold text-slate-900" aria-label={`Berangkat dari peron ${leg.board.platform}`}>{`Peron ${formatPlatformCode(leg.board.platform)}`}</span>
                : null}
            </span>
            <span className="figure shrink-0 text-sm text-slate-900 tabular-nums">{leg.board.at ? formatClock(leg.board.at) : ''}</span>
          </li>
          <CarPositionHint ride={leg} next={next} color={color} />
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
                <li key={stop.id} className="relative pl-11 pr-4 flex items-baseline gap-3 text-sm text-slate-900">
                  {/* A stop passed through: a dot on the band. */}
                  <span aria-hidden className={clsx(node, 'w-1.5 h-1.5 rounded-full bg-white')} style={nodeAt} />
                  <span className="flex-1 min-w-0">{stop.name}</span>
                  {/* stopTimes is index-aligned with `stops`; intermediate starts one in. */}
                  <span className="figure shrink-0 text-slate-900 tabular-nums">{leg.stopTimes?.[index + 1] ? formatClock(leg.stopTimes[index + 1]!) : ''}</span>
                </li>
              ))
            : null}
          <li className="relative pl-11 pr-4 flex items-baseline gap-3">
            {/* The line's colour stops at the node: what follows is painted over the rest of it.
                Solid grey means still in the station; an exit's row is a gap-2 below. */}
            {ends
              ? null
              : exit || stays
                ? <span aria-hidden className={clsx('absolute z-[1] top-[0.5lh] bg-slate-400', exit ? '-bottom-2' : 'bottom-0')} style={{ left: RAIL_INSET_PX, width: RAIL_PX }} />
                : <span aria-hidden className="absolute z-[1] top-[0.5lh] bottom-0" style={dotsOver} />}
            <span aria-hidden className={clsx(node, 'w-4 h-4 rounded-full border-4')} style={{ ...nodeAt, borderColor: lineStroke(color), background: lineStroke(color) }} />
            <span className="flex-1 min-w-0 font-bold">{`Turun di ${leg.alight.station.name}`}</span>
            <span className="figure shrink-0 text-sm font-semibold tabular-nums">{leg.alight.at ? formatClock(leg.alight.at) : ''}</span>
          </li>
          {exit
            ? (
                <li className="relative pl-11 pr-4 text-sm">
                  <span aria-hidden className="absolute z-[1] top-0 h-3 bg-slate-400" style={{ left: RAIL_INSET_PX, width: RAIL_PX }} />
                  <span aria-hidden className="absolute z-[1] top-3 bottom-0" style={dotsOver} />
                  <GateMark out />
                  <div className="min-h-6 flex flex-wrap items-center gap-x-1.5 font-bold text-slate-900">{exit.title}</div>
                </li>
              )
            : null}
        </ol>
      </div>
    </div>
  )
}

// One stretch of the trip's rail, the full height of its step so the stretches
// meet: solid in a line's colour on a ride, solid grey changing inside a station,
// dotted grey outside. Above card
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
      className={clsx('absolute z-[1]', color && !end && 'rounded-t-full', top === undefined && 'top-0', bottom === undefined && (end ? 'h-6' : 'bottom-0'))}
      style={{
        ...(top !== undefined ? { top } : {}),
        ...(bottom !== undefined ? { bottom } : {}),
        left: RAIL_INSET_PX,
        width: RAIL_PX,
        ...(dotted
          ? DOTS
          : { background: color ? lineStroke(color) : 'var(--color-slate-400)' })
      }}
    />
  )
}

// The step cards' border-2: an absolute `left` inside them starts past it.
const CARD_BORDER_PX = 2
// A ride step's alight row, up from the step's bottom: its pb-3 and the stop list's py-3.
const ALIGHT_ROW_FROM_BOTTOM_PX = 12 + 12
// The middle of a change's first mark: its list's py-2 and half a mark.
const FIRST_MARK_PX = 8 + 12

// A step's mark on the rail: the walker, the ticket, the pin. `bordered`: inside a border-2 card.
// `className` sets the top, level with the first line beside it.
function RailNode({ children, className, bordered = true }: { children: ReactNode, className: string, bordered?: boolean }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'absolute z-[2] -translate-x-1/2 w-6 h-6 rounded-full flex items-center justify-center',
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

const doorLabel = (exit: GateStep['exit']) => (exit
  ? (
      <>
        <ExitBadge code={exit.ref} />
        {exit.name ? <span className="font-semibold text-slate-600">{exit.name}</span> : null}
      </>
    )
  : null)

interface ChangeLine {
  key: string
  title: ReactNode
  detail?: ReactNode
}

/** One thing to do between two rides, in words. */
function lineOf(item: ChangeItem, after: Ride | null): ChangeLine {
  switch (item.kind) {
    case 'GATE': {
      const { step } = item
      const verb = step.type === 'EXIT' ? 'keluar' : 'masuk'
      return {
        key: step.id,
        title: (
          <>
            {step.tap ? `Tap ${verb}` : `${step.type === 'EXIT' ? 'Keluar' : 'Masuk'} lewat`}
            {doorLabel(step.exit)}
          </>
        )
      }
    }
    case 'REGATE':
      return { key: item.id, title: 'Tap keluar, terus tap masuk lagi' }
    case 'FEE':
      return {
        key: item.step.id,
        title: (
          <>
            Tap keluar
            {doorLabel(item.step.exit)}
          </>
        ),
        detail: (
          <p className="mt-0.5 flex items-start gap-1 font-semibold text-rose-700">
            <span className="h-lh flex items-center shrink-0"><TicketIcon weight="fill" aria-hidden className="w-4 h-4" /></span>
            <span>
              {item.surcharge.label}
              <span className="figure">{` · ${formatRupiah(item.surcharge.fare)}`}</span>
            </span>
          </p>
        )
      }
    case 'WALK': {
      const { step } = item
      const platform = after?.board.platform ? ` ke Peron ${formatPlatformCode(after.board.platform)}` : ''
      if (step.via === 'CROSSING') return { key: step.id, title: `Nyebrang rel${platform}` }
      if (step.via === 'CONCOURSE') {
        return { key: step.id, title: `Lewat atas${platform}`, detail: <p className="mt-0.5 text-amber-700">Perlintasan ditutup</p> }
      }
      return {
        key: step.id,
        title: `Jalan ${walkLength(step)}`,
        detail: step.from.id === step.to.id
          ? <p className="mt-0.5 font-semibold text-slate-900">{`Lewat dalam ${step.to.name}`}</p>
          : <Toward name={step.to.name} />
      }
    }
  }
}

function GapNote({ gap }: { gap: { gapS: number, tight: boolean } | null }) {
  if (!gap) return null
  return (
    <p className="mt-1 flex items-center gap-1.5">
      <ClockIcon weight="bold" aria-hidden className="w-4 h-4 text-slate-500" />
      <span className="text-xs text-slate-600">Waktu pindah</span>
      <ConnectionNote gapS={gap.gapS} tight={gap.tight} />
    </p>
  )
}

/** Changing vehicles without leaving the station. */
function SpotChange({ row, after, gap }: { row: TimelineRow & { type: 'CHANGE' }, after: Ride, gap: { gapS: number, tight: boolean } | null }) {
  const { platform, hint } = after.board
  const walk = row.spot?.walk
  return (
    <div className="relative pl-11 pr-4 py-2 flex flex-col text-sm">
      <RailNode bordered={false} className="top-2 bg-slate-700 text-ground">
        <TransferIcon mode={isTj(after) ? 'bus' : 'train'} className="w-3.5 h-3.5" arrowsClassName="text-slate-900" />
      </RailNode>
      <p className="min-h-6 flex items-center font-bold text-slate-900">{isTj(after) ? 'Pindah bus' : 'Pindah kereta'}</p>
      {platform ? <Toward name={`Peron ${formatPlatformCode(platform)}`} /> : null}
      {row.items.map((item) => {
        const line = lineOf(item, after)
        return <p key={line.key} className="mt-1 font-semibold text-slate-900">{line.title}</p>
      })}
      {walk ? <p className="mt-1 text-slate-900">{`Lewat concourse, jalan ${formatEstimate(walk.durationS)}`}</p> : null}
      <GapNote gap={gap} />
      {hint ? <p className="mt-1 text-slate-900">{CHANGE_HINT_COPY[hint]}</p> : null}
    </div>
  )
}

/** A station's gate on the rail, white like the line roundels. */
function GateMark({ out }: { out: boolean }) {
  const Icon = out ? SignOutIcon : SignInIcon
  return <RailNode bordered={false} className="top-0 bg-white text-ink border-2 border-slate-400"><Icon weight="bold" className="w-3.5 h-3.5" /></RailNode>
}

/** Changing stations, in order: a mark for every gate and one for setting off on foot. */
function ChangeList({ items, after, gap }: { items: ChangeItem[], after: Ride | null, gap: { gapS: number, tight: boolean } | null }) {
  // The change's time belongs to its walk; a paid corridor has three, so the first.
  const walkAt = Math.max(0, items.findIndex(item => item.kind === 'WALK'))
  const gates = items.map(item => (item.kind === 'GATE' ? item.step.type : item.kind === 'FEE' ? 'EXIT' : null))
  return (
    <ul className="py-2 flex flex-col gap-1.5 text-sm">
      {items.map((item, index) => {
        const line = lineOf(item, after)
        const gate = gates[index]
        const inside = gates.slice(0, index + 1).filter(Boolean).at(-1) === 'ENTER'
        return (
          <li key={line.key} className="relative pl-11 pr-4">
            {/* Over the dots while inside a station: past this list's py-2 and the step's pb-3 to
                the train, which also overlaps the next line's stretch so no seam shows. */}
            {inside
              ? <span aria-hidden className="absolute z-[1] top-3 -bottom-5 bg-slate-400" style={{ left: RAIL_INSET_PX, width: RAIL_PX }} />
              : null}
            {gate
              ? <GateMark out={gate === 'EXIT'} />
              : item.kind === 'WALK' && index === walkAt
                ? <RailNode bordered={false} className="top-0 bg-slate-700 text-ground"><PersonSimpleWalkIcon weight="fill" className="w-3.5 h-3.5" /></RailNode>
                : null}
            <div className="min-h-6 flex flex-wrap items-center gap-x-1.5 font-bold text-slate-900">{line.title}</div>
            {line.detail}
            {index === walkAt ? <GapNote gap={gap} /> : null}
          </li>
        )
      })}
    </ul>
  )
}

/** The way out of the station a ride ends at, which its own card shows. */
function exitAfter(ride: TimelineRow | undefined, change: TimelineRow | undefined): ChangeItem | null {
  if (ride?.type !== 'RIDE' || change?.type !== 'CHANGE' || change.spot) return null
  const first = change.items[0]
  return first?.kind === 'GATE' && first.step.type === 'EXIT' ? first : null
}

/*
 * The trip as steps on one rail: a card per ride (its trains on top), what to do
 * between rides, the destination last. Steps touch (spacing is padding inside
 * each) so their rail stretches join into one line.
 */
export function JourneyCards({ journey, timed, onPick }: {
  journey: OtwJourney
  timed: TimedLeg[]
  onPick: (rideId: string, tripId: string) => void
}) {
  const legLines = useRiddenLines()
  const rows = rowsOf(journey)
  const rides = rows.flatMap(row => (row.type === 'RIDE' ? [row.ride] : []))
  const last = rows.at(-1)
  const ends = endsOf(journey)
  const colorOf = (ride: Ride) => legLines(ride)[0]?.color ?? LINE_COLOR_FALLBACK
  return (
    <ol data-unroll className="mt-4 flex flex-col" style={{ '--unroll-i': 1 } as CSSProperties}>
      {rows.map((row, index) => {
        if (row.type === 'CHANGE') {
          const { before, after } = row
          const items = row.items.filter(item => item !== exitAfter(rows[index - 1], row))
          const gap = before && after ? changeBetween(journey, timed, before.id, after.id) : null
          return (
            <li key={index} className="relative pb-3">
              {/* Picks up where the previous ride's last row leaves the rail. */}
              <RailStretch dotted={!row.spot} top={before ? -ALIGHT_ROW_FROM_BOTTOM_PX : FIRST_MARK_PX} />
              {row.spot && after
                ? <SpotChange row={row} after={after} gap={gap} />
                : items.length > 0 ? <ChangeList items={items} after={after} gap={gap} /> : null}
            </li>
          )
        }
        const { ride } = row
        const exit = exitAfter(row, rows[index + 1])
        return (
          <li key={ride.id} className="relative pb-3">
            {/* Down to the alight row, which ends it on its node; straight into the pin
                when it is the last ride. */}
            <RailStretch color={colorOf(ride)} bottom={index === rows.length - 1 ? undefined : ALIGHT_ROW_FROM_BOTTOM_PX} />
            <RideCard
              leg={ride}
              next={rides[rides.indexOf(ride) + 1] ?? null}
              exit={exit && lineOf(exit, null)}
              stays={rows.slice(index + 1, index + 2).some(after => after.type === 'CHANGE' && after.spot)}
              ends={index === rows.length - 1}
              timed={timed.find(entry => entry.id === ride.id)}
              onPick={tripId => onPick(ride.id, tripId)}
            />
          </li>
        )
      })}
      {last && ends
        ? (
            <li className="relative">
              {/* The rail ends on the pin. */}
              <RailStretch dotted={last.type === 'CHANGE'} color={last.type === 'RIDE' ? colorOf(last.ride) : undefined} end />
              <div className={clsx(CARD, 'relative pl-11 pr-4 py-3 flex items-baseline gap-3')}>
                <RailNode className="top-3 bg-paper text-brand"><MapPinIcon weight="fill" className="w-5 h-5" /></RailNode>
                <span className="flex-1 min-w-0 font-bold">{ends.to.name}</span>
                <span className="figure font-bold tabular-nums">{journey.arrivalAt ? formatClock(journey.arrivalAt) : ''}</span>
              </div>
            </li>
          )
        : null}
    </ol>
  )
}
