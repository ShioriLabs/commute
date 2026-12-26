import type { FareJourneyDeparture, FareJourneyLabel, OtwJourney, OtwResult } from '@commute/schemas'
import { OPERATORS, type Operator } from '@commute/constants'
import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react'
import { ArmchairIcon, ArrowRightIcon, CaretLeftIcon, CaretRightIcon, CoinsIcon, LightningIcon, MoonIcon, PersonSimpleWalkIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { formatClock, formatDuration, formatKm, formatFare, formatRupiah } from 'utils/format'
import { boardsAtOf } from 'utils/journey-key'
import TransferIcon from '~/components/transfer-icon'
import { useClock } from '~/hooks/clock'
import { JOURNEY_LABELS } from './journey-labels'
import { arriveByNoticeOf, estimatedDurationOf, hasLeft, sortJourneyLabels, walkOnlyLength } from './journeys'
import { resolveArriveByLegs, resolveTimedLegs, retimeJourney, type TimedLeg } from './leg-departures'
import { useJourneyPager } from './journey-pager'
import { JourneyCards, JourneySummary } from './journey-cards'
import { RideChain } from './journey-chain'
import { feesOf, ridesOf } from './steps'

const operatorName = (code: string) => (OPERATORS as Record<string, { name: string }>)[code as Operator]?.name ?? code

/** Why to pick a route, as glyphs, after JR East's 早/楽/安. */
const LABEL_TOKENS: Record<FareJourneyLabel, { icon: ReactNode, bg: string }> = {
  CHEAPEST: { icon: <CoinsIcon weight="fill" />, bg: 'bg-amber-400' },
  FEWEST_CHANGES: { icon: <ArmchairIcon weight="fill" />, bg: 'bg-emerald-500' },
  LEAST_WALKING: { icon: <PersonSimpleWalkIcon weight="fill" />, bg: 'bg-sky-500' },
  SHORTEST_WAIT: { icon: <LightningIcon weight="fill" />, bg: 'bg-violet-500' }
}
const LAST_TRAIN_TOKEN = { icon: <MoonIcon weight="fill" />, bg: 'bg-[oklch(55.5%_0.163_48.998)]', name: 'Kereta terakhir' }

function Token({ icon, bg, name, small = false }: { icon: ReactNode, bg: string, name?: string, small?: boolean }) {
  return (
    <span
      title={name}
      aria-label={name}
      role={name ? 'img' : undefined}
      className={clsx(
        'shrink-0 rounded-full text-white flex items-center justify-center',
        small ? 'w-4 h-4 [&_svg]:w-2.5 [&_svg]:h-2.5' : 'w-6 h-6 [&_svg]:w-3.5 [&_svg]:h-3.5',
        bg
      )}
    >
      {icon}
    </span>
  )
}

const isLastTrain = (journey: OtwJourney) => journey.steps.some(step => step.type === 'BOARD' && step.lastService)

/** Names the glyphs in use, once. */
export function TokenLegend({ journeys }: { journeys: OtwJourney[] }) {
  const used = new Set(journeys.flatMap(journey => journey.labels))
  const lastTrain = journeys.some(isLastTrain)
  const labels = (Object.keys(LABEL_TOKENS) as FareJourneyLabel[]).filter(label => used.has(label))
  if (!labels.length && !lastTrain) return null
  return (
    <p className="px-4 pb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-600" aria-hidden>
      {lastTrain
        ? (
            <span className="inline-flex items-center gap-1">
              <Token {...LAST_TRAIN_TOKEN} name={undefined} small />
              {LAST_TRAIN_TOKEN.name}
            </span>
          )
        : null}
      {labels.map(label => (
        <span key={label} className="inline-flex items-center gap-1">
          <Token {...LABEL_TOKENS[label]} small />
          {JOURNEY_LABELS[label]}
        </span>
      ))}
    </p>
  )
}

/** One option: when to go, lines, fare, later trains and why. The rest is on the detail page. */
export function JourneyOptionRow({ journey, onSelect, departures, arriveBy }: {
  journey: OtwJourney
  onSelect: () => void
  /** Boardings still to come, soonest first. The cached answer's own train may have left. */
  departures?: readonly FareJourneyDeparture[]
  /** The deadline, on an arrive-by answer. */
  arriveBy?: string
}) {
  const now = useClock()
  const labels = sortJourneyLabels(journey.labels)
  const lastTrain = isLastTrain(journey)
  const live0 = departures?.[0]
  const boardsAt = live0?.departureAt ?? boardsAtOf(journey)
  const arrivalAt = live0 ? live0.arrivalAt : journey.arrivalAt
  const duration = boardsAt && arrivalAt
    ? formatDuration(boardsAt, arrivalAt)
    : estimatedDurationOf(journey)
  const onFoot = walkOnlyLength(journey)
  const fareText = journey.totalFare !== null ? formatFare(journey.totalFare) : null
  const minutesAway = boardsAt ? Math.floor((Date.parse(boardsAt) - now) / 60000) : null
  // A deadline trip is planned by the clock, so never count down.
  const live = !arriveBy && minutesAway !== null && minutesAway < 60
  const lead = boardsAt
    ? (!arriveBy && minutesAway! <= 0 ? 'Sekarang' : live ? `${minutesAway} mnt lagi` : formatClock(boardsAt))
    : journey.leaveBy ? formatClock(journey.leaveBy) : duration ?? onFoot ?? 'Tanpa jadwal'
  // When to be at the stop for a bus, which has no time of its own.
  const leaveBy = boardsAt ? undefined : journey.leaveBy
  const goAt = boardsAt ?? leaveBy
  const left = arriveBy && goAt ? hasLeft(goAt, now) : false
  // With a deadline these are earlier, so drop the ones that left.
  const later = (departures ? departures.slice(1) : journey.departures?.more ?? [])
    .filter(departure => !arriveBy || !hasLeft(departure.departureAt, now))
    .slice(0, 2).map(departure => formatClock(departure.departureAt))
  const from = ridesOf(journey)[0]?.board.station.name
  const eyebrow = !arriveBy || !goAt
    ? null
    : journey.late
      ? 'Kereta pertama'
      : leaveBy
        ? left ? 'Harusnya udah berangkat' : 'Berangkat sekitar'
        : left ? 'Udah berangkat' : 'Berangkat paling lambat'
  // A bus never gets an arrival, only how long the trip usually takes.
  const busNote = arriveBy && goAt && !arrivalAt
    ? duration ? `${duration}, ${leaveBy ? 'sisanya buat jaga-jaga' : 'lanjut bus tanpa jadwal'}` : 'Bus tanpa jadwal'
    : null

  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full text-left px-4 py-3 cursor-pointer transition-colors hover:bg-stone-100"
      style={{ '--plate-ground': 'var(--color-stone-100)' } as CSSProperties}
    >
      {/* Full width: long line chains leave little room beside them. */}
      {eyebrow ? <p className={clsx('text-xs font-bold', left || journey.late ? 'text-amber-800' : 'text-slate-600')}>{eyebrow}</p> : null}
      <div className="flex items-start gap-3">
        {/* Keep the lead whole; the chain wraps instead. */}
        <div className="flex-1 min-w-min">
          <p className={clsx('figure whitespace-nowrap text-2xl font-bold tracking-tight tabular-nums leading-tight', live && 'text-emerald-700', left && 'text-slate-500')}>
            {lead}
          </p>
          {busNote
            ? null
            : (
                <p className="mt-0.5 text-sm font-semibold text-slate-600">
                  {boardsAt && live
                    ? (
                        <>
                          <span className="figure tabular-nums">
                            {formatClock(boardsAt)}
                            {arrivalAt
                              ? (
                                  <>
                                    <ArrowRightIcon weight="bold" aria-label="sampai" className="inline mx-1 w-3.5 h-3.5 -mt-0.5 text-slate-500" />
                                    {formatClock(arrivalAt)}
                                  </>
                                )
                              : null}
                          </span>
                          {duration ? ` · ${duration}` : ''}
                        </>
                      )
                    : boardsAt
                    // The lead is already a clock, so show the arrival.
                      ? [arrivalAt ? `tiba ${formatClock(arrivalAt)}` : null, duration].filter(Boolean).join(' · ')
                      : onFoot ? 'Jalan kaki aja' : arriveBy ? 'Bus tanpa jadwal, jam tiba gak bisa dipastikan' : duration ? 'Bus tanpa jadwal, perkiraan' : 'Bus tanpa jadwal'}
                </p>
              )}
        </div>
        <div className="min-w-0 flex flex-col items-end gap-1">
          <RideChain journey={journey} />
          <span className="figure text-sm font-bold text-slate-900 text-right">{fareText ?? 'Tarif tidak tersedia'}</span>
        </div>
      </div>
      {busNote ? <p className="mt-1 text-sm font-semibold text-slate-600">{busNote}</p> : null}
      {from
        ? <p className="mt-1 text-sm font-semibold text-slate-600 truncate">{`${later.length ? `${arriveBy ? 'atau lebih awal' : 'berikutnya'} ${later.join(', ')} ` : ''}dari ${from}`}</p>
        : null}
      <div className="mt-2 flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 text-ground px-2 py-0.5 text-[11px] font-bold">
          {/* White badge on a dark chip. */}
          <TransferIcon className="w-3 h-3" arrowsClassName="text-slate-800" />
          {journey.transferCount === 0 ? 'Langsung' : `${journey.transferCount}× pindah`}
        </span>
        <span className="ml-auto flex items-center gap-1">
          {lastTrain ? <Token {...LAST_TRAIN_TOKEN} /> : null}
          {labels.map(label => <Token key={label} {...LABEL_TOKENS[label]} name={JOURNEY_LABELS[label]} />)}
        </span>
      </div>
    </button>
  )
}

/** The chosen option in full. */
function JourneyDetail({ journey, timed, onPick }: {
  journey: OtwJourney
  timed: TimedLeg[]
  onPick: (rideId: string, tripId: string) => void
}) {
  // Corridor fees are in totalFare, so list them too.
  const fees = feesOf(journey)
  const fareLabel = journey.segments.find(segment => segment.fareLabel)?.fareLabel

  // Only when every ride has a time; the API then sends `arrivalAt`.
  const boardsAt = ridesOf(journey)[0]?.board.at
  const recapDuration = boardsAt && journey.arrivalAt
    ? formatDuration(boardsAt, journey.arrivalAt)
    : estimatedDurationOf(journey)

  return (
    <>
      {/* Service is over, so say when it resumes. */}
      {journey.departures?.resumesAt
        ? (
            <p data-unroll-fade className="mt-4 rounded-sm bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              {'Layanan hari ini sudah selesai. Berangkat pertama '}
              <span className="figure">{ formatClock(journey.departures.resumesAt) }</span>
            </p>
          )
        : null}
      <JourneyCards journey={journey} timed={timed} onPick={onPick} />

      {/* A recap in one line. Show a duration only when timed or estimated. */}
      <div data-unroll className="mt-6 px-4 flex flex-wrap items-center gap-x-3 gap-y-1 figure text-sm text-slate-600" style={{ '--unroll-i': 2 } as CSSProperties}>
        {/* Not journeyClock, which is null for a single ride. */}
        {recapDuration ? <b className="text-slate-700">{ recapDuration }</b> : null}
        <span>
          {'transit '}
          { journey.transferCount }
          x
        </span>
        {journey.totalFare !== null
          ? <b className="text-slate-700">{ formatFare(journey.totalFare) }</b>
          : null}
        <span>{ formatKm(journey.totalDistanceM) }</span>
      </div>

      {/* Explain an odd fare, such as Rp1. */}
      {fareLabel
        ? <p data-unroll-fade className="mt-2 px-4 text-sm font-semibold text-slate-600">{ fareLabel }</p>
        : null}

      {journey.segments.length + fees.length > 1
        ? (
            <div data-unroll-fade className="mt-2">
              <h2 className="px-4 font-bold text-lg">Rincian Tarif</h2>
              <ul className="mt-2 flex flex-col gap-2">
                {journey.segments.map(segment => (
                  <li key={`${segment.from.id}-${segment.to.id}`} className="flex flex-row justify-between gap-4 bg-stone-100/80 rounded-sm px-4 py-3">
                    <div className="flex flex-col">
                      <b>{ operatorName(segment.operator) }</b>
                      <span className="text-sm text-slate-600 flex flex-row flex-wrap items-center gap-1">
                        { segment.from.name }
                        <CaretRightIcon weight="bold" className="w-3 h-3 shrink-0" />
                        { segment.to.name }
                      </span>
                    </div>
                    <b className="shrink-0 figure">{ segment.fare !== null ? formatFare(segment.fare) : 'N/A' }</b>
                  </li>
                ))}
                {fees.map(fee => (
                  <li key={fee.id} className="flex flex-row justify-between gap-4 bg-stone-100/80 rounded-sm px-4 py-3">
                    <div className="flex flex-col">
                      <b>{ fee.label }</b>
                      <span className="text-sm text-slate-600 flex flex-row flex-wrap items-center gap-1">
                        { fee.from.name }
                        <CaretRightIcon weight="bold" className="w-3 h-3 shrink-0" />
                        { fee.to.name }
                      </span>
                    </div>
                    <b className="shrink-0 figure">{ formatRupiah(fee.fare) }</b>
                  </li>
                ))}
              </ul>
            </div>
          )
        : null}

      <p data-unroll-fade className="mt-6 px-4 text-xs text-slate-600">
        Estimasi berdasarkan tarif resmi per 2 Januari 2027, dan bisa jadi kurang akurat karena skema tarif baru. Tarif LRT Jabodebek mengikuti waktu berangkat: maksimal Rp20.000 pada jam sibuk (Senin–Jumat 06.00–08.59 dan 16.00–19.59), dan maksimal Rp10.000 di luar jam sibuk, akhir pekan, serta hari libur
      </p>
    </>
  )
}

/**
 * One option with the rider's train picks, which move both the summary and the timeline. Key by
 * option, so picks don't carry over.
 */
export function JourneyPage({ journey, arriveBy }: { journey: OtwJourney, arriveBy?: string }) {
  const [picks, setPicks] = useState<Record<string, string>>({})
  const now = useClock()
  const timed = useMemo(() => (arriveBy ? resolveArriveByLegs : resolveTimedLegs)(journey, picks, now), [journey, picks, now, arriveBy])
  const view = useMemo(() => retimeJourney(journey, timed), [journey, timed])
  return (
    <>
      <JourneySummary journey={view} />
      <JourneyDetail
        journey={view}
        timed={timed}
        onPick={(rideId, tripId) => setPicks(current => ({ ...current, [rideId]: tripId }))}
      />
    </>
  )
}

/** Above an arrive-by answer that can't be met any more. */
function ArriveByNotice({ result, onLeaveNow }: { result: OtwResult, onLeaveNow?: () => void }) {
  const now = useClock()
  const notice = arriveByNoticeOf(result, now)
  if (!notice) return null
  return (
    <div className="mb-3 p-4 bg-amber-100 text-amber-950 rounded-xl font-semibold flex flex-col gap-3 items-start">
      <p>
        {notice.kind === 'MISSED'
          ? 'Kereta terakhir yang nyampe tepat waktu udah berangkat '
          : notice.kind === 'MISSED_BUS' ? 'Udah gak keburu, harusnya berangkat sekitar ' : 'Belum ada kereta yang nyampe sebelum '}
        <span className="figure">
          {formatClock(notice.kind === 'MISSED' ? notice.departureAt : notice.kind === 'MISSED_BUS' ? notice.leaveBy : notice.arriveBy)}
        </span>
      </p>
      {notice.kind !== 'LATE' && onLeaveNow
        ? (
            <button type="button" onClick={onLeaveNow} className="bg-brand text-white font-bold px-4 py-2 rounded-lg cursor-pointer">
              Berangkat sekarang
            </button>
          )
        : null}
    </div>
  )
}

export default function FareResultCard({
  result,
  selectedIndex,
  onSelectIndex,
  openOnDetail = false,
  onLeaveNow
}: {
  result: OtwResult
  /** Which option is open. Only the map controls it. */
  selectedIndex?: number
  onSelectIndex?: (index: number) => void
  /** Open on the detail, for a `?j=` link. See journey-pager.ts. */
  openOnDetail?: boolean
  /** Ask again for now, once an arrive-by answer has nothing left. */
  onLeaveNow?: () => void
}) {
  // Often one entry, which is a normal answer.
  const journeys = result.journeys

  // Ignored when the caller controls it.
  const [ownSelected, setOwnSelected] = useState(0)
  const controlled = selectedIndex !== undefined
  const selected = controlled ? selectedIndex : ownSelected

  // Reset on a new answer; the index means nothing across answers.
  useEffect(() => {
    if (!controlled) setOwnSelected(0)
  }, [result, controlled])

  const { showing, hasOptions, toDetail, toOptions, pageFadeRef } = useJourneyPager(journeys, openOnDetail)

  const select = (index: number) => {
    if (!controlled) setOwnSelected(index)
    onSelectIndex?.(index)
    // Picking an option shows it.
    toDetail()
  }

  const journey = journeys[selected] ?? journeys[0]!

  return (
    <article className="mt-6">
      <ArriveByNotice result={result} onLeaveNow={onLeaveNow} />
      {/* A way back, only when there is a list. See journey-pager.ts. */}
      {hasOptions
        ? (
            <div className="flex items-center h-8 px-4">
              {showing === 'detail'
                ? (
                    <button
                      type="button"
                      onClick={toOptions}
                      aria-label="Kembali ke pilihan rute"
                      className="flex items-center gap-1 -ml-1 rounded-lg px-1 py-1 cursor-pointer transition-colors duration-150 ease hover:bg-slate-100"
                    >
                      <CaretLeftIcon weight="bold" className="w-3.5 h-3.5 shrink-0 text-slate-600" />
                      <span className="font-bold text-sm text-slate-600">Rincian perjalanan</span>
                    </button>
                  )
                : (
                    <h2 className="font-bold text-sm text-slate-600">
                      {journeys.length}
                      {' pilihan rute'}
                    </h2>
                  )}
            </div>
          )
        : null}

      <div ref={pageFadeRef} className="content-fade">
        {showing === 'options'
          ? (
              <>
                <TokenLegend journeys={journeys} />
                <ul className="mt-2 rounded-xl border-2 border-stone-200/40 bg-stone-100/80 divide-y-2 divide-stone-200/60 overflow-hidden">
                  {journeys.map((option, index) => (
                    <li key={index}>
                      <JourneyOptionRow
                        journey={option}
                        onSelect={() => select(index)}
                        arriveBy={result.arriveBy}
                      />
                    </li>
                  ))}
                </ul>
              </>
            )
          : (
              <JourneyPage key={selected} journey={journey} arriveBy={result.arriveBy} />
            )}
      </div>
    </article>
  )
}
