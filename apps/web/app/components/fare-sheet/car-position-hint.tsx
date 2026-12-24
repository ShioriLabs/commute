import clsx from 'clsx'
import { CarPosition } from '@commute/constants'
import ExitBadge from '~/components/exit-badge'
import { carPositionReason, carPositionWords, nearWomenOnlyCar } from './car-position'
import { useLegLines } from './journey-chain'
import type { Ride } from './steps'

// Back to front, nose on the right: positions are relative to the way the train runs.
const CARS = [CarPosition.BACK, CarPosition.MIDDLE, CarPosition.FRONT]

function TrainGlyph({ mask }: { mask: number }) {
  return (
    <span className="flex gap-0.5 shrink-0" aria-hidden>
      {CARS.map(car => (
        <span
          key={car}
          className={clsx(
            'h-2.5 w-4 border-[1.5px] border-slate-700 rounded-xs',
            car === CarPosition.FRONT && 'rounded-r-full',
            mask & car && 'bg-slate-700'
          )}
        />
      ))}
    </span>
  )
}

/** Where on the train to board so the way out, or the next train, is close. */
export default function CarPositionHint({ ride, next }: { ride: Ride, next: Ride | null }) {
  const legLines = useLegLines()
  const { carPosition, carPositionFor } = ride.board
  if (!carPosition) return null
  const reason = carPositionReason(carPositionFor)
  const nextLine = next && next.line !== ride.line ? legLines(next)[0]?.name : undefined
  return (
    <li className="pl-11 pr-4 text-sm text-slate-900">
      <div className="flex items-start gap-2">
        <span className="h-lh flex items-center"><TrainGlyph mask={carPosition} /></span>
        <p>
          {'Naik di gerbong '}
          <b>{carPositionWords(carPosition)}</b>
          {reason?.type === 'EXIT'
            ? (
                <span className="whitespace-nowrap">
                  {', dekat pintu '}
                  <ExitBadge code={reason.ref} className="align-middle" />
                </span>
              )
            : null}
          {reason?.type === 'CHANGE' ? `, buat pindah ${nextLine ? `ke ${nextLine}` : 'kereta'}` : null}
        </p>
      </div>
      {nearWomenOnlyCar(ride) ? <p className="mt-0.5 text-xs text-slate-600">Gerbong paling ujung khusus wanita</p> : null}
    </li>
  )
}
