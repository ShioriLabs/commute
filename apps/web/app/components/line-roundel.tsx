import clsx from 'clsx'
import { AirplaneIcon } from '@phosphor-icons/react'
import { getForegroundColor } from 'utils/colors'
import { splitStationNumber } from 'utils/station-number'

export { splitStationNumber } from 'utils/station-number'

// Filled for buses, ringed for rail, stacked for stations: Jak Lingko's rules, not ours. See
// docs/jaklingko-wayfinding.md.

/** SM matches FDTJ's map roundels. */
const SIZES = {
  MD: { circle: 'w-9 h-9', ring: 'border-[5px]', prefix: 'text-[8px]', num: 'text-[16px]', numCompact: 'text-[14px]', icon: 'w-[18px] h-[18px]', prefixIcon: 'w-[9px] h-[9px]' },
  SM: { circle: 'w-6 h-6', ring: 'border-[3.5px]', prefix: 'text-[6px]', num: 'text-[12.5px]', numCompact: 'text-[10px]', icon: 'w-[12px] h-[12px]', prefixIcon: 'w-[7px] h-[7px]' }
}

interface Props {
  code: string
  color: `#${string}`
  /** Usually taken from `operator`. Set only without one. */
  mode?: 'RAIL' | 'TJ'
  /** 'TJ' is filled; 'APCGK' shows an aircraft. */
  operator?: string
  size?: keyof typeof SIZES
  station?: boolean
  dimmed?: boolean
}

export default function LineRoundel({ code, color, mode, operator, size = 'MD', station = false, dimmed = false }: Props) {
  const resolvedMode = mode ?? (operator === 'TJ' ? 'TJ' : 'RAIL')
  const filled = resolvedMode === 'TJ'
  // The Kalayang shows a plane instead of a letter, as FDTJ draws it.
  const pictogram = operator === 'APCGK'
  const lightText = filled && getForegroundColor(color) === 'LIGHT'
  const compact = station || code.length >= 2
  const { prefix, num } = station ? splitStationNumber(code) : { prefix: '', num: code }
  const sizes = SIZES[size]

  return (
    <span
      className={clsx(
        'relative inline-flex flex-col items-center justify-center rounded-full font-bold tabular-nums leading-none shrink-0',
        // Narrow is the standard's face for tight spots.
        compact ? 'font-roundel-narrow' : 'font-roundel',
        sizes.circle,
        lightText ? 'text-white' : 'text-ink',
        !filled && clsx('bg-white', sizes.ring),
        dimmed && 'opacity-30'
      )}
      style={filled ? { backgroundColor: color } : { borderColor: color }}
      aria-hidden="true"
    >
      {/* Near black, as FDTJ draws it. Grey would be hard to read. */}
      {pictogram
        ? (
            <AirplaneIcon
              weight="fill"
              className={clsx(station ? sizes.prefixIcon : sizes.icon, lightText ? 'text-white' : 'text-ink')}
            />
          )
        : prefix && <span className={sizes.prefix}>{prefix}</span>}
      {/* A line is the plane alone; a station keeps its number. Keep `leading-none`, or the two overlap. */}
      {station
        ? <span className={sizes.numCompact}>{num}</span>
        : !pictogram && (
            // SVG text centred on its cap height; HTML text sits up to 0.5px low.
            <svg className={clsx('absolute inset-0 size-full overflow-visible', compact ? sizes.numCompact : sizes.num)}>
              <text x="50%" y="50%" dy="0.36em" textAnchor="middle" className="fill-current">{num}</text>
            </svg>
          )}
    </span>
  )
}
