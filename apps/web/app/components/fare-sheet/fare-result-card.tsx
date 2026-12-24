import type { FareJourneyDeparture, FareJourney, FareJourneyLabel, FareResult, FareResultRideLeg, FareResultTransferLeg, TripResult } from '@commute/schemas'
import { OPERATORS, type Operator } from '@commute/constants'
import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react'
import { ArmchairIcon, ArrowRightIcon, CaretLeftIcon, CaretRightIcon, CoinsIcon, LightningIcon, MoonIcon, PersonSimpleWalkIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { formatClock, formatDuration, formatKm, formatRupiah } from 'utils/format'
import TransferIcon from '~/components/transfer-icon'
import { useClock } from '~/hooks/clock'
import { JOURNEY_LABELS } from './journey-labels'
import { estimatedDurationOf, journeysOf, sortJourneyLabels } from './journeys'
import { resolveTimedLegs, retimeJourney, type TimedLeg } from './leg-departures'
import { useJourneyPager } from './journey-pager'
import { JourneyCards, JourneySummary } from './journey-cards'
import { RideChain } from './journey-chain'

const operatorName = (code: string) => (OPERATORS as Record<string, { name: string }>)[code as Operator]?.name ?? code

/*
 * The "why" as glyph tokens, after JR East's 早/楽/安. Named once by the legend
 * above the list, and on each token for screen readers.
 */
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

const isLastTrain = (journey: FareJourney) => journey.legs.some(leg => leg.type === 'RIDE' && leg.lastService)

// Names only the tokens this answer uses, once, above the list.
export function TokenLegend({ journeys }: { journeys: FareJourney[] }) {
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

/*
 * One option in the list. Leads with when to go ("8 mnt lagi" within the hour,
 * else the clock), after Transit; the lines and fare on the right; where it
 * boards and the later trains, after Citymapper; transfers and the "why"
 * tokens at the foot. Counts and the route bar live on the detail page.
 */
export function JourneyOptionRow({ journey, onSelect, departures }: {
  journey: FareJourney
  onSelect: () => void
  // Live boardings, soonest first (home's saved routes): the answer is cached per
  // slot, so the journey's own train may have left; lead with [0] instead.
  departures?: readonly FareJourneyDeparture[]
}) {
  const now = useClock()
  const labels = sortJourneyLabels(journey.labels)
  const lastTrain = isLastTrain(journey)
  const rides = journey.legs.filter((leg): leg is FareResultRideLeg => leg.type === 'RIDE')
  const live0 = departures?.[0]
  const boardsAt = live0?.departureAt ?? rides.find(leg => leg.departureAt)?.departureAt
  const arrivalAt = live0 ? live0.arrivalAt : journey.arrivalAt
  const duration = boardsAt && arrivalAt
    ? formatDuration(boardsAt, arrivalAt)
    : estimatedDurationOf(journey)
  const fareText = journey.totalFare !== null ? formatRupiah(journey.totalFare) : null
  const minutesAway = boardsAt ? Math.floor((Date.parse(boardsAt) - now) / 60000) : null
  const live = minutesAway !== null && minutesAway < 60
  const lead = boardsAt
    ? (minutesAway! <= 0 ? 'Sekarang' : live ? `${minutesAway} mnt lagi` : formatClock(boardsAt))
    : duration ?? 'Tanpa jadwal'
  const later = (departures ? departures.slice(1) : journey.moreDepartures ?? []).slice(0, 2).map(departure => formatClock(departure.departureAt))
  const from = rides[0]?.from.name

  return (
    <button
      type="button"
      onClick={onSelect}
      className="w-full text-left px-4 py-3 cursor-pointer transition-colors hover:bg-stone-100"
      style={{ '--plate-ground': 'var(--color-stone-100)' } as CSSProperties}
    >
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <p className={clsx('figure text-2xl font-bold tracking-tight tabular-nums leading-tight', live && 'text-emerald-700')}>
            {lead}
          </p>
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
                // The lead is already the clock: say when it lands instead.
                ? [arrivalAt ? `tiba ${formatClock(arrivalAt)}` : null, duration].filter(Boolean).join(' · ')
                : duration ? 'Bus tanpa jadwal, perkiraan' : 'Bus tanpa jadwal'}
          </p>
        </div>
        <div className="shrink-0 flex flex-col items-end gap-1">
          <RideChain journey={journey} />
          <span className="figure text-sm font-bold text-slate-900">{fareText ?? 'Tarif tidak tersedia'}</span>
        </div>
      </div>
      {from
        ? <p className="mt-1 text-sm font-semibold text-slate-600 truncate">{`${later.length ? `berikutnya ${later.join(', ')} ` : ''}dari ${from}`}</p>
        : null}
      <div className="mt-2 flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 text-ground px-2 py-0.5 text-[11px] font-bold">
          {/* White badge on the dark chip: the arrows take the chip's colour. */}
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

/** The chosen option in full: itinerary, fare breakdown, disclaimer. */
function JourneyDetail({ journey, timed, onPick }: {
  journey: FareJourney
  timed: TimedLeg[]
  onPick: (legIndex: number, tripId: string) => void
}) {
  // Surcharged transfers (e.g. the Dukuh Atas corridor) aren't ride segments but
  // do contribute to totalFare, so they need their own breakdown rows for the
  // line items to reconcile with the total.
  const surchargedTransfers = journey.legs.filter(
    (leg): leg is FareResultTransferLeg & { fare: number, corridorLabel: string } =>
      leg.type === 'TRANSFER' && leg.fare != null && leg.corridorLabel != null
  )

  /*
   * The whole journey's clock, shown only when every ride leg is timed.
   *
   * The API omits `arrivalAt` the moment one leg cannot be timed, so this is
   * all-or-nothing by construction rather than by a check here — a total that
   * skipped an untimed leg would read as more certain than the legs it came
   * from.
   */
  const rides = journey.legs.filter(leg => leg.type === 'RIDE')
  const start = rides[0]
  const recapDuration = start?.type === 'RIDE' && start.departureAt && journey.arrivalAt
    ? formatDuration(start.departureAt, journey.arrivalAt)
    : estimatedDurationOf(journey)

  return (
    <>
      {/*
        * Tonight's service is over: say so, and when it starts again, rather
        * than leave a timeline that looks like a journey someone can take.
        */}
      {journey.resumesAt
        ? (
            <p data-unroll-fade className="mt-4 rounded-sm bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
              {'Layanan hari ini sudah selesai. Berangkat pertama '}
              <span className="figure">{ formatClock(journey.resumesAt) }</span>
            </p>
          )
        : null}
      <JourneyCards journey={journey} timed={timed} onPick={onPick} />

      {/*
        * The journey in one line, after the itinerary that justifies it.
        *
        * JR East closes its detail the same way, and the reason it works is
        * that every figure here was already drawn above in context — this is a
        * recap for someone who has finished reading, not the first statement of
        * any of them. Duration on a fully timed journey, for the reason
        * formatDuration documents, or the ±-marked TransJakarta estimate; the
        * rest are always knowable.
        */}
      <div data-unroll className="mt-6 px-4 flex flex-wrap items-center gap-x-3 gap-y-1 figure text-sm text-slate-600" style={{ '--unroll-i': 2 } as CSSProperties}>
        {/* Not gated on journeyClock: that one is deliberately null on a
            single-ride journey (it would repeat the leg's own times), but a
            one-seat ride still has a duration worth stating here. The real
            precondition is the pair of published times formatDuration needs. */}
        {recapDuration ? <b className="text-slate-700">{ recapDuration }</b> : null}
        <span>
          {'transit '}
          { journey.transferCount }
          x
        </span>
        {journey.totalFare !== null
          ? <b className="text-slate-700">{ formatRupiah(journey.totalFare) }</b>
          : null}
        <span>{ formatKm(journey.totalDistanceM) }</span>
      </div>

      {journey.segments.length + surchargedTransfers.length > 1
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
                    <b className="shrink-0 figure">{ segment.fare !== null ? formatRupiah(segment.fare) : 'N/A' }</b>
                  </li>
                ))}
                {surchargedTransfers.map((leg, index) => (
                  <li key={`transfer-${index}`} className="flex flex-row justify-between gap-4 bg-stone-100/80 rounded-sm px-4 py-3">
                    <div className="flex flex-col">
                      <b>{ leg.corridorLabel }</b>
                      <span className="text-sm text-slate-600 flex flex-row flex-wrap items-center gap-1">
                        { leg.from.name }
                        <CaretRightIcon weight="bold" className="w-3 h-3 shrink-0" />
                        { leg.to.name }
                      </span>
                    </div>
                    <b className="shrink-0 figure">{ formatRupiah(leg.fare) }</b>
                  </li>
                ))}
              </ul>
            </div>
          )
        : null}

      <p data-unroll-fade className="mt-6 px-4 text-xs text-slate-600">
        Estimasi berdasarkan tarif resmi per Oktober 2026. Tarif LRT Jabodebek mengikuti waktu berangkat: maksimal Rp20.000 pada jam sibuk (Senin–Jumat 06.00–08.59 dan 16.00–19.59), dan maksimal Rp10.000 di luar jam sibuk, akhir pekan, serta hari libur
      </p>
    </>
  )
}

/*
 * One option, face and detail together, with the rider's train picks.
 *
 * The picks live here, above both, because the plate and the timeline must tell
 * the same story: choosing a later train changes the plate's clock as well as
 * the leg's. Keyed by the caller on the selected option, so a pick never
 * carries over to a different route; and a pick that no longer matches any
 * train (a fresh answer arrived) is ignored by resolveTimedLegs rather than
 * applied. The clock drops trains that have left while the page was open.
 */
export function JourneyPage({ journey }: { journey: FareJourney }) {
  const [picks, setPicks] = useState<Record<number, string>>({})
  const now = useClock()
  const timed = useMemo(() => resolveTimedLegs(journey.legs, picks, now), [journey, picks, now])
  const view = useMemo(() => retimeJourney(journey, timed), [journey, timed])
  return (
    <>
      <JourneySummary journey={view} />
      <JourneyDetail
        journey={view}
        timed={timed}
        onPick={(legIndex, tripId) => setPicks(current => ({ ...current, [legIndex]: tripId }))}
      />
    </>
  )
}

export default function FareResultCard({
  result,
  selectedIndex,
  onSelectIndex,
  openOnDetail = false
}: {
  result: FareResult | TripResult
  /*
   * Which option is open, lifted.
   *
   * Optional, and uncontrolled when omitted — every surface but the map keeps
   * owning selection here, because nothing outside the card needs to know. The
   * map does: its overlay draws the chosen journey's legs and its chip shows
   * that journey's total, so a selection private to this component would leave
   * the corridor on screen disagreeing with the card the rider just tapped.
   */
  selectedIndex?: number
  onSelectIndex?: (index: number) => void
  /*
   * Open on the chosen journey rather than the list, for a link that named a
   * route (`?j=`). See journey-pager.ts.
   */
  openOnDetail?: boolean
}) {
  /*
   * Every journey the answer carries, however many that is.
   *
   * One entry is a normal answer, not a special case: a pair with a single
   * non-dominated journey gets one card, and the engine already declines to
   * label a lone journey — a badge is a comparison, and "paling murah" means
   * nothing beside no alternative. So the list needs no trimming here.
   *
   * A `/fares`-shaped body served from a warm cache also lands as one, promoted
   * by journeysOf. See there for why that path outlives the endpoint switch.
   */
  const journeys = useMemo(() => journeysOf(result), [result])

  /*
   * The uncontrolled half. Declared unconditionally — hooks cannot be skipped —
   * and simply ignored when the caller controls selection.
   */
  const [ownSelected, setOwnSelected] = useState(0)
  const controlled = selectedIndex !== undefined
  const selected = controlled ? selectedIndex : ownSelected

  /*
   * Reset on a new answer. The index is an ordinal into a set recomputed per
   * request, not a stable identifier: change the payment method and the third
   * option may be a different route, or may not exist at all.
   *
   * A controlled caller resets its own — the map keys its state on the same
   * response, so doing it here too would fight it.
   */
  useEffect(() => {
    if (!controlled) setOwnSelected(0)
  }, [result, controlled])

  const { showing, hasOptions, toDetail, toOptions, pageFadeRef } = useJourneyPager(journeys, openOnDetail)

  const select = (index: number) => {
    if (!controlled) setOwnSelected(index)
    onSelectIndex?.(index)
    // Picking an option is asking to see it, not to stay in the list.
    toDetail()
  }

  const journey = journeys[selected] ?? journeys[0]!

  return (
    <article className="mt-6">
      {/*
        * A way back, and only where there is something to go back to.
        *
        * The list and the timeline answer different questions — "which of
        * these" and "what is this one" — and a rider is only ever asking one of
        * them. Stacking both meant every plate had to be scrolled past to reach
        * the detail of the one just chosen, which at six rows put it off screen
        * entirely. Same reasoning, and the same two pages, as the map's trip
        * card; see journey-pager.ts.
        */}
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
                      />
                    </li>
                  ))}
                </ul>
              </>
            )
          : (
              <JourneyPage key={selected} journey={journey} />
            )}
      </div>
    </article>
  )
}
