import { ArrowBendDownRightIcon } from '@phosphor-icons/react'
import type { LineDetailSegment } from '@commute/schemas'
import { getTintFromColor } from 'utils/colors'
import { lineStroke } from 'utils/oklch'
import { GUTTER_CLASS, GUTTER_PX, RAIL_CENTER_PX, RAIL_WIDTH_PX } from './station-row'

interface BranchRampProps {
  segment: LineDetailSegment // the inactive tail
  color: string
  onActivate: () => void
}

/** From the pill to the rail's left edge. */
const RAMP_REACH_PX = GUTTER_PX + 12 - (RAIL_CENTER_PX - RAIL_WIDTH_PX / 2)

/** The direction not shown. Tapping it swaps the two, as on JR East's N'EX map. */
export default function BranchRamp({ segment, color, onActivate }: BranchRampProps) {
  const terminus = segment.stations[segment.stations.length - 1]
  if (!terminus) return null

  return (
    <div className={`relative grid ${GUTTER_CLASS}`}>
      {/* The rail runs on behind. */}
      <div className="relative">
        <span
          className="absolute inset-y-0"
          style={{ backgroundColor: lineStroke(color), width: RAIL_WIDTH_PX, left: RAIL_CENTER_PX - RAIL_WIDTH_PX / 2 }}
        />
      </div>
      <div className="py-1 pl-3">
        {/* A quarter turn into the pill. */}
        <div className="relative">
          <span
            className="absolute rounded-bl-2xl"
            style={{
              left: -RAMP_REACH_PX,
              top: -6,
              // Tuck 7px under the pill.
              width: RAMP_REACH_PX + 7,
              height: 28,
              borderLeft: `${RAIL_WIDTH_PX}px solid ${color}`,
              borderBottom: `${RAIL_WIDTH_PX}px solid ${color}`
            }}
            aria-hidden
          />
          <button
            type="button"
            onClick={onActivate}
            className="relative z-10 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-bold text-slate-900 cursor-pointer"
            style={{ backgroundColor: getTintFromColor(color, 0.15) }}
            aria-label={`Tampilkan rute arah ${terminus.name}`}
          >
            <ArrowBendDownRightIcon weight="bold" className="w-3.5 h-3.5" />
            {`arah ${terminus.name}`}
          </button>
        </div>
      </div>
    </div>
  )
}
