import type { LineDetailStation } from '@commute/schemas'
import ExitLink from '~/components/exit-link'
import PaneLink from '~/components/pane-stack/pane-link'
import LineRoundel, { splitStationNumber } from '~/components/line-roundel'
import { useLines, codeOfLineKey, operatorOfLineKey } from '~/hooks/use-lines'
import { sortLineKeysForDisplay } from '~/utils/lines'
import { AirplaneIcon } from '@phosphor-icons/react'
import { stationTransfers } from './summary'

export type NodeKind = 'TERMINUS' | 'REGULAR' | 'INTERCHANGE' | 'JUNCTION'
export type RowSide = 'SINGLE' | 'LEFT' | 'RIGHT'

interface StationRowProps {
  station: LineDetailStation
  operator: string
  color: string
  nodeKind: NodeKind
  // First/last row of a rail run: the rail bar only spans half the row so it
  // caps at the node instead of bleeding past the strip.
  railCap?: 'START' | 'END'
  side?: RowSide
  compact?: boolean
}

// The strip's own gauge, heavier than the fare timeline's (transit-geometry).
// The loop ring and branch ramp align to the same centerline.
export const RAIL_WIDTH_PX = 10
export const RAIL_CENTER_PX = 26
export const GUTTER_PX = 52
export const GUTTER_CLASS = 'grid-cols-[3.25rem_1fr]'

// Rows are top-aligned: node and transfer roundels sit on the name's first
// line, so a wrapping name grows downward. Line heights match the name classes.
const ROW_PAD_PX = 10
const NAME_LINE_PX = { MAJOR: 28, REGULAR: 24, COMPACT: 20 }
const ROUNDEL_PX = 24

// FDTJ-map node: line letter stacked over the station number, one size for
// every stop. TJ gets a plain dot.
function Node({ stationNumber, operator, color }: { stationNumber: string, operator?: string, color: string }) {
  // TJ haltes have no station numbers worth showing: a dot on the rail.
  if (operator === 'TJ') {
    return <span data-strip-node className="block w-2 h-2 rounded-full bg-white" />
  }
  const { prefix, num } = splitStationNumber(stationNumber)
  // The Kalayang stacks an aircraft over the stop position instead of a letter.
  const planePrefix = operator === 'APCGK'
  return (
    <span
      data-strip-node
      className="flex flex-col items-center justify-center w-8 h-8 rounded-full border-4 bg-white text-slate-900 font-roundel-narrow font-bold tabular-nums leading-none"
      style={{ borderColor: color }}
    >
      {planePrefix
        ? <AirplaneIcon weight="fill" className="w-[9px] h-[9px]" />
        : prefix && <span className="text-[8px]">{prefix}</span>}
      <span className="text-[11px]">{num}</span>
    </span>
  )
}

// Transfer roundels: rail lines link to their line page; TJ corridors are
// capped with a "+N" and don't take taps (the row does).
function Transfers({ station, compact, align }: { station: LineDetailStation, compact: boolean, align: 'start' | 'end' }) {
  const { lines } = useLines()
  const { rail, tj } = stationTransfers(station)
  const tjSorted = sortLineKeysForDisplay(tj, 'TJ')
  const tjShown = tjSorted.slice(0, compact ? 2 : 3)
  const tjMore = tjSorted.length - tjShown.length
  if (rail.length === 0 && tjSorted.length === 0) return null
  return (
    <ul className={`relative z-10 flex flex-wrap items-center gap-0.5 ${align === 'end' ? 'justify-end' : ''}`}>
      {rail.map((key) => {
        const line = lines([key])[0]
        const op = operatorOfLineKey(key)
        if (!line || !op) return null
        return (
          <li key={key}>
            <ExitLink to={`/lines/${op}/${codeOfLineKey(key)}`} aria-label={`Lihat ${line.name}`} className="block rounded-full">
              <LineRoundel size="SM" code={line.lineCode} color={line.colorCode as `#${string}`} operator={op} />
            </ExitLink>
          </li>
        )
      })}
      {tjShown.map((key) => {
        const line = lines([key])[0]
        if (!line) return null
        return (
          <li key={key} className="pointer-events-none">
            <LineRoundel size="SM" code={line.lineCode} color={line.colorCode as `#${string}`} operator="TJ" />
          </li>
        )
      })}
      {tjMore > 0 && (
        <li className="pointer-events-none text-xs font-bold text-slate-500 pl-0.5">
          +
          {tjMore}
        </li>
      )}
    </ul>
  )
}

export default function StationRow({
  station,
  operator,
  color,
  nodeKind,
  railCap,
  side = 'SINGLE',
  compact = false
}: StationRowProps) {
  const major = nodeKind !== 'REGULAR'
  // TJ's dots sit inside the rail, so it runs wider.
  const railWidth = operator === 'TJ' ? 14 : RAIL_WIDTH_PX
  const lineHeight = compact ? NAME_LINE_PX.COMPACT : major ? NAME_LINE_PX.MAJOR : NAME_LINE_PX.REGULAR
  const nodeCenter = ROW_PAD_PX + lineHeight / 2
  const name = (
    <span
      className={`min-w-0 break-words ${major ? 'font-bold text-slate-900' : 'font-medium text-slate-600'} ${compact ? 'text-sm' : major ? 'text-lg' : 'text-base'}`}
      style={{ lineHeight: `${lineHeight}px` }}
    >
      {station.name}
    </span>
  )

  /*
   * PaneLink, not ExitLink: inside the map's deck a station opens as a card
   * pushed over the line instead of leaving the map. It degrades to a plain
   * link wherever there is no deck.
   */
  const stretchedLink = (
    <PaneLink
      pane={{ kind: 'station', operator, code: station.code }}
      className="absolute inset-0 z-0 rounded-lg"
      aria-label={station.name}
    />
  )
  const node = <Node color={color} stationNumber={station.stationNumber} operator={operator} />

  if (side === 'LEFT' || side === 'RIGHT') {
    // Loop cell: the ring (loop-section) is the rail; the node pins onto the
    // ring's centreline just outside this cell's edge.
    const offset = `-${RAIL_WIDTH_PX / 2}px`
    const nodeStyle = side === 'LEFT'
      ? { left: offset, top: nodeCenter, transform: 'translate(-50%, -50%)' }
      : { right: offset, top: nodeCenter, transform: 'translate(50%, -50%)' }
    return (
      <div className={`relative ${side === 'LEFT' ? 'pl-7 pr-1' : 'pr-7 pl-1'}`}>
        {stretchedLink}
        <span className="absolute z-10" style={nodeStyle}>{node}</span>
        <div className={`flex flex-col gap-1 ${side === 'RIGHT' ? 'items-end text-right' : ''}`} style={{ paddingBlock: ROW_PAD_PX }}>
          {name}
          <Transfers station={station} compact align={side === 'RIGHT' ? 'end' : 'start'} />
        </div>
      </div>
    )
  }

  return (
    <div className={`relative grid ${GUTTER_CLASS}`}>
      {stretchedLink}
      <div className="relative">
        <span
          className="absolute"
          style={{
            backgroundColor: color,
            width: railWidth,
            left: RAIL_CENTER_PX - railWidth / 2,
            // Ends round off centred on the end stop. Elsewhere 1px up into the
            // row above guards against a hairline seam at fractional pixels.
            top: railCap === 'START' ? nodeCenter - railWidth / 2 : -1,
            ...(railCap === 'END' ? { height: nodeCenter + railWidth / 2 + 1 } : { bottom: 0 }),
            // Round only the strip's outer ends so consecutive rows read as one rail.
            borderRadius: railCap === 'START'
              ? '9999px 9999px 0 0'
              : railCap === 'END' ? '0 0 9999px 9999px' : 0
          }}
        />
        <span
          className="absolute z-10"
          style={{ left: RAIL_CENTER_PX, top: nodeCenter, transform: 'translate(-50%, -50%)' }}
        >
          {node}
        </span>
      </div>
      <div className="pl-2 flex items-start justify-between gap-2" style={{ paddingBlock: ROW_PAD_PX }}>
        {name}
        {/* First row of roundels centred on the name's first line. */}
        <div className="shrink-0 max-w-[45%]" style={{ marginTop: (lineHeight - ROUNDEL_PX) / 2 }}>
          <Transfers station={station} compact={compact} align="end" />
        </div>
      </div>
    </div>
  )
}
