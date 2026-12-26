import { ArrowCircleRightIcon, ClockIcon } from '@phosphor-icons/react'
import { lineStroke } from 'utils/oklch'
import { formatDepartureLabel } from 'utils/departure-time'
import type { FareCriteria } from 'utils/fare-criteria'
import { MODES_LABELS, PAYMENT_METHOD_SHORT_LABELS, WALKING_SHORT_LABELS } from './criteria/labels'

/**
 * Origin, then the destination behind a coloured arrow. Names wrap, never truncate. Shared, so the
 * card can morph into the map's chip.
 */
export default function FoldedPairNames({ from, to, accent }: { from: string, to: string, accent: string }) {
  return (
    <>
      <span className="block font-bold leading-snug text-pretty">{from}</span>
      <span className="flex items-start gap-1.5 font-bold leading-snug">
        <span className="h-lh flex items-center shrink-0">
          <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5" style={{ color: lineStroke(accent) }} />
        </span>
        <span className="min-w-0 text-pretty">{to}</span>
      </span>
    </>
  )
}

/** Payment, then anything not default, then the time. */
export function FoldedPairSettings({ criteria }: { criteria: FareCriteria }) {
  const settings = [
    PAYMENT_METHOD_SHORT_LABELS[criteria.paymentMethod],
    criteria.modes === 'all' ? null : MODES_LABELS[criteria.modes],
    criteria.walking === 'AVERAGE' ? null : `Jalan ${WALKING_SHORT_LABELS[criteria.walking].toLowerCase()}`
  ].filter(Boolean).join(' · ')
  return (
    <span className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-slate-600">
      {settings}
      <span className="text-slate-500">·</span>
      <ClockIcon weight="bold" className="w-3.5 h-3.5 shrink-0" />
      <span className="whitespace-nowrap">{formatDepartureLabel(criteria.fareTime)}</span>
    </span>
  )
}
