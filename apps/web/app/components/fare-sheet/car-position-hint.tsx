import clsx from 'clsx'
import { CaretRightIcon, SignOutIcon } from '@phosphor-icons/react'
import { CarPosition } from '@commute/constants'
import { lineStroke } from 'utils/oklch'
import ExitBadge from '~/components/exit-badge'
import LineRoundel from '~/components/line-roundel'
import { carPositionReason, carPositionWords, womenOnlyCars } from './car-position'
import CarPositionTrain from './car-position-train'
import { useLegLines } from './journey-chain'
import type { Ride } from './steps'

// Back to front: positions are relative to the way the train runs, drawn to the right.
const THIRDS = [[CarPosition.BACK, 'Belakang'], [CarPosition.MIDDLE, 'Tengah'], [CarPosition.FRONT, 'Depan']] as const

/** Where on the train to board so the way out, or the next train, is close. */
export default function CarPositionHint({ ride, next, color }: { ride: Ride, next: Ride | null, color: string }) {
  const legLines = useLegLines()
  const { carPosition, carPositionFor } = ride.board
  if (!carPosition) return null
  const reason = carPositionReason(carPositionFor)
  const nextLines = next ? legLines(next) : []
  const nextLine = next && next.line !== ride.line ? nextLines[0]?.name : undefined
  const womenOnly = womenOnlyCars(ride)
  const lit = THIRDS.flatMap(([third], index) => (carPosition & third ? [index] : []))
  return (
    <li className="pl-11 pr-4 text-sm text-slate-900">
      <p className="sr-only">
        {`Naik di gerbong ${carPositionWords(carPosition)}`}
        {reason?.type === 'EXIT' ? `, dekat pintu ${reason.ref}` : null}
        {reason?.type === 'CHANGE' && next ? `, buat pindah ${nextLine ? `ke ${nextLine}` : 'kereta'}` : null}
      </p>
      <div className="w-60 max-w-full" aria-hidden>
        <div className="grid grid-cols-3">
          {/* What the spot is close to, over the middle of the lit thirds. */}
          <span className="flex flex-col items-center" style={{ gridColumn: `${lit[0]! + 1} / ${lit.at(-1)! + 2}` }}>
            {reason?.type === 'EXIT'
              ? <ExitBadge code={reason.ref} />
              : reason?.type === 'CHANGE' && next && nextLines.length
                ? (
                    <span className="flex gap-1">
                      {nextLines.slice(0, 2).map(line => <LineRoundel key={line.key} size="SM" operator={next.operator} code={line.code} color={line.color as `#${string}`} />)}
                    </span>
                  )
                : (
                    <span className="w-6 h-6 rounded-full flex items-center justify-center bg-white text-ink border-2 border-slate-400">
                      <SignOutIcon weight="bold" className="w-3.5 h-3.5" />
                    </span>
                  )}
            <span className="w-0.5 h-1.5" style={{ background: lineStroke(color) }} />
          </span>
        </div>
        <CarPositionTrain mask={carPosition} color={color} womenOnly={womenOnly} />
        <div className="mt-1 grid grid-cols-3 text-center text-xs">
          {THIRDS.map(([third, name]) => (
            <span key={third} className={clsx(carPosition & third ? 'font-bold text-slate-900' : 'text-slate-600')}>
              <span className="relative">
                {name}
                {third === CarPosition.FRONT ? <CaretRightIcon weight="bold" className="absolute left-full top-1/2 -translate-y-1/2 ml-0.5 w-3 h-3" /> : null}
              </span>
            </span>
          ))}
        </div>
      </div>
      {womenOnly
        ? (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
              <span aria-hidden className="w-2.5 h-1 bg-brand" />
              {`Gerbong paling ${womenOnly.where} khusus wanita`}
            </p>
          )
        : null}
    </li>
  )
}
