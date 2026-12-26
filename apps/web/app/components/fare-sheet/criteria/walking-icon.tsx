import { PersonSimpleRunIcon, PersonSimpleWalkIcon } from '@phosphor-icons/react'
import clsx from 'clsx'
import type { WalkingPreference } from 'utils/fare-criteria'

/** Lines trailing the walker, so four similar figures differ. */
const SPEED_LINES: Record<WalkingPreference, number> = {
  BRISK: 3,
  AVERAGE: 2,
  SLOW: 1,
  SLOWEST: 0
}

/** The walker faces right, so lines go left. `reserve` the space in a list; collapse it in a chip. */
export default function WalkingIcon({ level, className, reserve = true }: {
  level: WalkingPreference
  className?: string
  reserve?: boolean
}) {
  const lines = SPEED_LINES[level]
  const Figure = level === 'BRISK' ? PersonSimpleRunIcon : PersonSimpleWalkIcon
  return (
    <span className={clsx('inline-flex items-center shrink-0', className)} aria-hidden="true">
      {lines === 0 && !reserve
        ? null
        : (
            <svg viewBox="0 0 8 16" className="h-full w-auto" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round">
              {[5, 8, 11].slice(0, lines).map((y, i) => (
                <line key={y} x1={1 + i} y1={y} x2={7} y2={y} />
              ))}
            </svg>
          )}
      <Figure weight="bold" className="h-full w-auto" />
    </span>
  )
}
