import clsx from 'clsx'
import { CaretRightIcon } from '@phosphor-icons/react'
import type { OtwJourney } from '@commute/schemas'
import LineRoundel from '~/components/line-roundel'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { codeOfLineKey, useLines } from '~/hooks/use-lines'
import { ridesOf, type Ride } from './steps'

/**
 * A leg's lines with names and colours. A shared trunk has several, the primary first. Use this
 * everywhere, so colours agree.
 */
export function useLegLines() {
  const { line: lookupLine } = useLines()
  return (leg: Pick<Ride, 'line' | 'headsign' | 'serviceLines'>) =>
    (leg.serviceLines ?? [{ line: leg.line, headsign: leg.headsign }]).map(ref => ({
      key: ref.line,
      code: codeOfLineKey(ref.line),
      name: lookupLine(ref.line)?.name ?? codeOfLineKey(ref.line),
      color: lookupLine(ref.line)?.colorCode ?? LINE_COLOR_FALLBACK,
      headsign: ref.headsign
    }))
}

/** The lines ridden, in order. A shared trunk is one chip ("1 / 6B"). */
export function RideChain({ journey, align = 'end' }: { journey: OtwJourney, align?: 'start' | 'end' }) {
  const legLines = useLegLines()
  const rides = ridesOf(journey)
  return (
    <span className={clsx('flex items-center gap-1 flex-wrap', align === 'end' && 'justify-end')}>
      {rides.map((ride, index) => {
        const lines = legLines(ride)
        return (
          <span key={index} className="inline-flex items-center gap-1">
            {index > 0 ? <CaretRightIcon weight="bold" aria-hidden className="w-3 h-3 text-slate-500" /> : null}
            <span className={clsx('inline-flex flex-wrap items-center gap-0.5', align === 'end' && 'justify-end', lines.length > 1 && 'rounded-2xl bg-paper/80 px-0.5 py-0.5 ring-1 ring-edge/5')}>
              {lines.map((line, i) => (
                <span key={line.key} className="inline-flex items-center gap-0.5">
                  {i > 0 ? <span className="text-xs font-bold text-slate-400">/</span> : null}
                  <LineRoundel size="SM" operator={ride.operator} code={line.code} color={line.color as `#${string}`} />
                  <span className="sr-only">{line.name}</span>
                </span>
              ))}
            </span>
          </span>
        )
      })}
    </span>
  )
}
