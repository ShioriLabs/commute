import { ArrowCircleRightIcon } from '@phosphor-icons/react'

/*
 * A route's two ends as two lines: origin, then the destination behind the
 * line-coloured arrow. Names wrap, never truncate. Shared by the folded Dari/Ke
 * card and the map's fare chip, so one can morph into the other.
 */
export default function FoldedPairNames({ from, to, accent }: { from: string, to: string, accent: string }) {
  return (
    <>
      <span className="block font-bold leading-snug text-pretty">{from}</span>
      <span className="flex items-start gap-1.5 font-bold leading-snug">
        <span className="h-lh flex items-center shrink-0">
          <ArrowCircleRightIcon weight="fill" aria-hidden className="w-5 h-5" style={{ color: accent }} />
        </span>
        <span className="min-w-0 text-pretty">{to}</span>
      </span>
    </>
  )
}
