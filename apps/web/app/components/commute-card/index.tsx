import { ArrowsLeftRightIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import { useState } from 'react'
import { commuteOf, DIRECTION_LABELS, formatMinuteOfDay, isCommuteSaved, nextCommute, useCommutePlaces, type CommuteDirection, type CommutePlaces } from 'utils/commute-places'
import { formatDepartureLabel } from 'utils/departure-time'
import { formatClock } from 'utils/format'
import { haptic } from 'utils/haptics'
import { boardingClock } from 'utils/journey-key'
import { splitSponsor } from 'utils/labels'
import { useSavedEntries } from 'utils/saved-stations'
import { RideChain } from '~/components/fare-sheet/journey-chain'
import { estimatedDurationOf } from '~/components/fare-sheet/journeys'
import { ridesOf } from '~/components/fare-sheet/steps'
import { useClock, useClockValue } from '~/hooks/clock'
import { useNetworkStatus } from '~/hooks/network'
import { useOpenRoute } from '~/hooks/open-route'
import { deadlineNoticeOf, type LeavePlan } from './leave-plan'
import { useLeavePlan } from './use-leave-plan'

/** The direction the rider flipped away from. Kept until the app reopens or the time turns it. */
let flippedFrom: CommuteDirection | null = null

/** Whether the card has a trip to show: both directions are set and saved, and it isn't a day off. */
export function useHasCommute(): boolean {
  const places = useCommutePlaces()
  const saved = isCommuteSaved(places, useSavedEntries())
  return useClockValue(now => saved && nextCommute(now, places) !== null)
}

/** Home's commute card. See useHasCommute. */
export default function CommuteCard() {
  const places = useCommutePlaces()
  const now = useClock()
  const [flipped, setFlipped] = useState(flippedFrom)
  const next = nextCommute(now, places)
  if (!next) return null
  const isFlipped = flipped === next.direction
  const direction = isFlipped ? (next.direction === 'OUT' ? 'HOME' : 'OUT') : next.direction
  const commute = commuteOf(places, direction)
  if (!commute) return null

  const flip = () => {
    haptic()
    flippedFrom = isFlipped ? null : next.direction
    setFlipped(flippedFrom)
  }
  return (
    <article className="content-fade">
      <h1 className="px-8 pt-5 pb-3 flex items-center font-bold text-xl leading-6">
        {DIRECTION_LABELS[direction]}
        <button
          type="button"
          onClick={flip}
          aria-label="Balik arah"
          className="ml-auto -my-2 -mr-3 w-10 h-10 shrink-0 flex items-center justify-center rounded-full text-slate-600 cursor-pointer transition-colors hover:bg-rose-100"
        >
          <ArrowsLeftRightIcon weight="bold" className="w-5 h-5" />
        </button>
      </h1>
      <CommutePlan
        // Never carry an answer over to the other direction.
        key={`${commute.from}>${commute.to}`}
        places={places}
        direction={direction}
        // A flipped trip is for now, not for the set times.
        at={isFlipped ? null : next.at}
        commute={commute}
      />
    </article>
  )
}

function CommutePlan({ places, direction, at, commute: { from, to, minutes, minutesAfter } }: {
  places: CommutePlaces
  direction: CommuteDirection
  at: number | null
  commute: NonNullable<ReturnType<typeof commuteOf>>
}) {
  const { now, plan, when, missed, late, resumesAt, answered, isLoading, retry } = useLeavePlan({
    from,
    to,
    minutes,
    arriveBy: direction === 'OUT' && at !== null ? at - minutesAfter * 60_000 : null,
    leaveFrom: direction === 'HOME' ? at : null
  })
  const networkStatus = useNetworkStatus()
  const openRoute = useOpenRoute()

  if (isLoading) return <div className="mx-4 h-[148px] rounded-2xl bg-slate-200 animate-pulse" />

  if (!plan) {
    if (answered || resumesAt) {
      return (
        <div className="mx-4 px-4 py-3 rounded-2xl bg-stone-100 shadow-lg flex flex-col">
          <span className="text-lg font-bold leading-tight text-slate-600">Udahan</span>
          <span className="text-xs font-semibold text-slate-600">
            {resumesAt ? `mulai lagi ${formatDepartureLabel(resumesAt)}` : 'Udah gak ada keberangkatan lagi'}
          </span>
        </div>
      )
    }
    return (
      <div className="mx-4 p-4 bg-rose-50 rounded-xl flex flex-col gap-3 items-start">
        <span className="font-semibold text-slate-700">
          {networkStatus === 'OFFLINE' ? 'Tidak dapat memuat rute ini saat offline' : 'Gagal memuat rute ini'}
        </span>
        <button type="button" onClick={retry} className="bg-brand text-white font-bold px-4 py-2 rounded-lg cursor-pointer">
          Coba Lagi
        </button>
      </div>
    )
  }

  const goal = direction === 'OUT'
    ? ` dari rumah${at === null ? '' : `, masuk ${formatMinuteOfDay(places.startsAt)}`}`
    : at !== null && at > now ? ` setelah ${formatMinuteOfDay(places.endsAt)}` : ''
  const notice = deadlineNoticeOf({ missed, late })
  const eyebrow = resumesAt
    ? `Udahan, mulai lagi ${formatDepartureLabel(resumesAt)}`
    : notice
      ? `${notice}, ini yang paling cepat`
      : `${plan.leaveAt ? `Berangkat${plan.approx ? ' sekitar' : ''}` : 'Perjalanan'}${goal}`
  return (
    <button
      type="button"
      onClick={() => openRoute({
        from,
        to,
        journey: plan.journey.key,
        ...(plan.boardsAt ? { boardsAt: boardingClock(plan.boardsAt) } : {}),
        // Also for now, or Temukan uses the rider's stored time.
        ...(when ? { when } : {})
      })}
      className="block w-[calc(100%-2rem)] mx-4 px-4 py-3 rounded-2xl bg-stone-100 shadow-lg text-left cursor-pointer"
    >
      <span className={clsx('block text-xs font-bold', notice && !resumesAt ? 'text-amber-800' : 'text-slate-600')}>{eyebrow}</span>
      <Lead plan={plan} now={now} />
      <Ride plan={plan} />
      {plan.others.length > 0
        ? (
            <span className="block mt-1 text-xs font-semibold text-slate-600">
              {`Atau ${Date.parse(plan.others[0]!) < Date.parse(plan.leaveAt!) ? 'lebih awal' : 'berangkat'} `}
              <span className="figure">{plan.others.map(formatClock).join(', ')}</span>
            </span>
          )
        : null}
    </button>
  )
}

/** The countdown with the clock beside it. Only the clock when it is over an hour away. */
function Lead({ plan, now }: { plan: LeavePlan, now: number }) {
  if (!plan.leaveAt) {
    return <span className="block figure text-3xl font-bold tracking-tight">{estimatedDurationOf(plan.journey) ?? 'Tanpa jadwal'}</span>
  }
  const minutesLeft = Math.floor((Date.parse(plan.leaveAt) - now) / 60_000)
  const live = minutesLeft < 60
  return (
    <span className="flex items-baseline justify-between gap-3">
      <span className={clsx('figure whitespace-nowrap text-3xl font-bold tracking-tight tabular-nums', live && 'text-emerald-700')}>
        {!live ? formatDepartureLabel(plan.leaveAt) : minutesLeft <= 0 ? 'Sekarang' : `${minutesLeft} mnt lagi`}
      </span>
      {live ? <span className="figure text-xl font-bold tabular-nums">{formatClock(plan.leaveAt)}</span> : null}
    </span>
  )
}

function Ride({ plan }: { plan: LeavePlan }) {
  const station = ridesOf(plan.journey)[0]?.board.station.name
  return (
    // A long chain takes its own row.
    <span className="mt-2 pt-2 border-t border-slate-300/60 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-slate-700">
      <RideChain journey={plan.journey} align="start" />
      <span className="grow min-w-0 max-w-full flex justify-between gap-3">
        <span className="truncate">
          {plan.boardsAt ? <span className="figure">{`${formatClock(plan.boardsAt)} `}</span> : 'Bus tanpa jadwal '}
          {station ? `dari ${splitSponsor(station).name}` : null}
        </span>
        {plan.arrivalAt ? <span className="shrink-0">{`Tiba ${formatClock(plan.arrivalAt)}`}</span> : null}
      </span>
    </span>
  )
}
