import { Fragment, useState } from 'react'
import type { LineDetail } from '@commute/schemas'
import StationRow, { type NodeKind } from './station-row'
import BranchRamp from './branch-ramp'
import LoopSection from './loop-section'
import { hasRailTransfer } from './summary'

interface LineStripProps {
  detail: LineDetail
}

/** Keeps the active branch, so mount with key={operator+lineCode}. */
export default function LineStrip({ detail }: LineStripProps) {
  // The branch shown inline. 0 is the main one.
  const [activeTailIndex, setActiveTailIndex] = useState(0)

  const color = detail.line.colorCode
  const operator = detail.operator.code

  const trunk = detail.segments.find(s => s.kind === 'TRUNK')
  const loop = detail.segments.find(s => s.kind === 'LOOP')
  if (!trunk || trunk.stations.length === 0) return null

  // Cikarang: the trunk's last station is where the loop starts.
  if (loop) {
    const stick = trunk.stations
    return (
      // `isolate`, or the nodes paint over the sticky header.
      <div className="max-w-md mx-auto w-full isolate">
        {stick.map((station, i) => (
          <StationRow
            key={`${station.id}-${i}`}
            station={station}
            operator={operator}
            color={color}
            nodeKind={i === 0
              ? 'TERMINUS'
              : i === stick.length - 1
                ? 'JUNCTION'
                : hasRailTransfer(station) ? 'INTERCHANGE' : 'REGULAR'}
            // End the rail at the node; the loop's stroke takes over behind it.
            railCap={i === 0 ? 'START' : i === stick.length - 1 ? 'END' : undefined}
          />
        ))}
        <LoopSection segment={loop} operator={operator} color={color} />
      </div>
    )
  }

  // One tail inline, the rest as pills.
  const trunkEndCode = trunk.stations[trunk.stations.length - 1].code
  /** Leave out trunk stops; a TJ return trip can pass one again. */
  const onTrunk = new Set(trunk.stations.map(s => s.id))
  const tails = detail.segments
    .filter(s => (s.kind === 'CONTINUATION' || s.kind === 'RAMP') && s.joinsAtCode === trunkEndCode)
    .map(s => ({ ...s, stations: s.stations.filter(st => !onTrunk.has(st.id)) }))
    .filter(s => s.stations.length > 0)
  const activeTail = tails.length > 0 ? tails[Math.min(activeTailIndex, tails.length - 1)] : null
  const main = activeTail ? [...trunk.stations, ...activeTail.stations] : trunk.stations
  const junctionCode = tails.length > 1 ? trunkEndCode : null

  const nodeKindFor = (index: number): NodeKind => {
    const station = main[index]
    if (station.code === junctionCode) return 'JUNCTION'
    if (index === 0 || index === main.length - 1) return 'TERMINUS'
    return hasRailTransfer(station) ? 'INTERCHANGE' : 'REGULAR'
  }

  return (
    // `isolate`, as above.
    <div className="max-w-md mx-auto w-full isolate">
      {main.map((station, i) => (
        // A corridor can pass a halte twice.
        <Fragment key={`${station.id}-${i}`}>
          <StationRow
            station={station}
            operator={operator}
            color={color}
            nodeKind={nodeKindFor(i)}
            railCap={i === 0 ? 'START' : i === main.length - 1 ? 'END' : undefined}
          />
          {station.code === junctionCode && tails.map((tail, tailIndex) => (
            tail !== activeTail && (
              <BranchRamp
                key={tail.stations[0]?.id ?? tailIndex}
                segment={tail}
                color={color}
                onActivate={() => setActiveTailIndex(tailIndex)}
              />
            )
          ))}
        </Fragment>
      ))}
    </div>
  )
}
