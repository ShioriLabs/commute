import type { LineDetailStation } from '@commute/schemas'
import { lineStroke } from 'utils/oklch'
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
  /** End the rail at the node on the first and last rows. */
  railCap?: 'START' | 'END'
  side?: RowSide
  compact?: boolean
}

/** Heavier than the fare timeline's. The loop and pills align to it. */
export const RAIL_WIDTH_PX = 10
export const RAIL_CENTER_PX = 26
export const GUTTER_PX = 52
export const GUTTER_CLASS = 'grid-cols-[3.25rem_1fr]'

/** Aligned to the top, so long names grow down. Must match the name classes. */
const ROW_PAD_PX = 10
const NAME_LINE_PX = { MAJOR: 28, REGULAR: 24, COMPACT: 20 }

/** Line letter over station number, or a dot for TJ. */
function Node({ stationNumber, operator, color }: { stationNumber: string, operator?: string, color: string }) {
  // No numbers for TJ.
  if (operator === 'TJ') {
    return <span data-strip-node className="block w-2 h-2 rounded-full bg-white" />
  }
  const { prefix, num } = splitStationNumber(stationNumber)
  // The Kalayang shows a plane.
  const planePrefix = operator === 'APCGK'
  return (
    <span
      data-strip-node
      className="flex flex-col items-center justify-center w-8 h-8 rounded-full border-4 bg-white text-ink font-roundel-narrow font-bold tabular-nums leading-none"
      style={{ borderColor: color }}
    >
      {planePrefix
        ? <AirplaneIcon weight="fill" className="w-2.25 h-2.25" />
        : prefix && <span className="text-[8px]">{prefix}</span>}
      <span className="text-[11px]">{num}</span>
    </span>
  )
}

/** Rail lines link to their page. TJ ones are capped and don't take taps. */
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
            <ExitLink to={`/lines/${op}/${codeOfLineKey(key)}`} aria-label={`${line.lineCode}, ${line.name}`} className="block rounded-full">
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
        <li className="pointer-events-none text-xs font-bold text-slate-600 pl-0.5">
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
  // TJ's dots are inside the rail, so widen it.
  const railWidth = operator === 'TJ' ? 14 : RAIL_WIDTH_PX
  const lineHeight = compact ? NAME_LINE_PX.COMPACT : major ? NAME_LINE_PX.MAJOR : NAME_LINE_PX.REGULAR
  const nodeCenter = ROW_PAD_PX + lineHeight / 2
  const name = (
    <span
      className={`min-w-0 wrap-break-word ${major ? 'font-bold text-slate-900' : 'font-semibold text-slate-600'} ${compact ? 'text-sm' : major ? 'text-lg' : 'text-base'}`}
      style={{ lineHeight: `${lineHeight}px` }}
    >
      {station.name}
    </span>
  )

  // PaneLink, so the map stacks a card. A plain link elsewhere.
  const stretchedLink = (
    <PaneLink
      pane={{ kind: 'station', operator, code: station.code }}
      className="absolute inset-0 z-0 rounded-lg"
      aria-label={station.name}
    />
  )
  const node = <Node color={color} stationNumber={station.stationNumber} operator={operator} />

  if (side === 'LEFT' || side === 'RIGHT') {
    // Pin the node onto the ring.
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
            backgroundColor: lineStroke(color),
            width: railWidth,
            left: RAIL_CENTER_PX - railWidth / 2,
            // Round ends on the end stops. 1px up elsewhere hides a seam.
            top: railCap === 'START' ? nodeCenter - railWidth / 2 : -1,
            ...(railCap === 'END' ? { height: nodeCenter + railWidth / 2 + 1 } : { bottom: 0 }),
            // Round only the outer ends.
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
      <div className="pl-2 flex flex-col gap-1" style={{ paddingBlock: ROW_PAD_PX }}>
        {name}
        <Transfers station={station} compact={compact} align="start" />
      </div>
    </div>
  )
}
