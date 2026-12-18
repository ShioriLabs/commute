import clsx from 'clsx'

/*
 * Four people, one per level, filled up to `level` in that level's status
 * colour; the rest stay a translucent ink, which takes on the tint behind it
 * (a cool grey clashed with the floating header's warm scrims). Status colours, never line colours, so it can't
 * be mistaken for a LineRoundel.
 */
const LEVEL_FILLS = ['fill-emerald-500', 'fill-amber-400', 'fill-orange-500', 'fill-rose-600'] as const

/** Left edge of each person in the 20-unit box: 3 wide, 2 apart, 1 of margin each side. 20 units so w-5 lands on whole pixels. */
const PEOPLE_X = [1, 6, 11, 16] as const

export default function CrowdIcon({ level, className }: { level: number, className?: string }) {
  const fill = LEVEL_FILLS[Math.min(Math.max(level, 0), LEVEL_FILLS.length - 1)]
  return (
    <svg viewBox="0 0 20 20" className={clsx('shrink-0', className)} aria-hidden>
      {PEOPLE_X.map((x, person) => (
        <g key={x} className={person <= level ? fill : 'fill-slate-900/15'}>
          <circle cx={x + 1.5} cy={3.5} r={1.5} />
          <rect x={x} y={6} width={3} height={13} rx={1.5} />
        </g>
      ))}
    </svg>
  )
}
