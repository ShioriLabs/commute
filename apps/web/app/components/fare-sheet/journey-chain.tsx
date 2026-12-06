import clsx from 'clsx'
import { CaretRightIcon } from '@phosphor-icons/react'
import type { FareJourney, FareResultRideLeg } from '@commute/schemas'
import LineRoundel from '~/components/line-roundel'
import { LINE_COLOR_FALLBACK } from '~/components/transit-geometry'
import { codeOfLineKey, useLines } from '~/hooks/use-lines'

/*
 * A leg's lines, resolved to display identity.
 *
 * Legs carry keys; names and colours live in the dictionary from /operators.
 * On interlined track (the LRT Jabodebek trunk) several service lines run the
 * same leg — any train works, and the primary leads. A leg without
 * `serviceLines` predates the field, so it stands in as its own single service.
 *
 * One resolver for the whole card: the timeline and the route bar were reading
 * the same dictionary through two different shapes, which is how they could
 * have come to disagree about a line's colour on one screen.
 */
export function useLegLines() {
  const { line: lookupLine } = useLines()
  return (leg: FareResultRideLeg) =>
    (leg.serviceLines ?? [{ line: leg.line, headsign: leg.headsign }]).map(ref => ({
      key: ref.line,
      code: codeOfLineKey(ref.line),
      name: lookupLine(ref.line)?.name ?? codeOfLineKey(ref.line),
      color: lookupLine(ref.line)?.colorCode ?? LINE_COLOR_FALLBACK,
      headsign: ref.headsign
    }))
}

// The lines ridden, in order, chevron-joined; a shared trunk is one chip ("1 / 6B").
export function RideChain({ journey }: { journey: FareJourney }) {
  const legLines = useLegLines()
  const rides = journey.legs.filter((leg): leg is FareResultRideLeg => leg.type === 'RIDE')
  return (
    <span className="flex items-center gap-1 flex-wrap justify-end">
      {rides.map((ride, index) => {
        const lines = legLines(ride)
        return (
          <span key={index} className="inline-flex items-center gap-1">
            {index > 0 ? <CaretRightIcon weight="bold" aria-hidden className="w-3 h-3 text-slate-400" /> : null}
            <span className={clsx('inline-flex items-center gap-0.5', lines.length > 1 && 'rounded-full bg-white/80 px-0.5 py-0.5 ring-1 ring-black/5')}>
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
