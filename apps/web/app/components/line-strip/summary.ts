import type { LineDetail, LineDetailStation } from '@commute/schemas'
import { operatorOfLineKey } from '~/hooks/line-keys'

// The line's end stations: "Jakarta Kota – Bogor". A continuation counts as
// the line's end, a side branch doesn't. On a loop the far end is the
// turnaround at its middle (Kampung Bandan), where loop-section folds it.
export function lineSummary(detail: LineDetail): string | null {
  const trunk = detail.segments.find(s => s.kind === 'TRUNK')
  const first = trunk?.stations[0]
  const trunkEnd = trunk?.stations.at(-1)
  if (!first || !trunkEnd) return null
  const continuation = detail.segments.find(s => s.kind === 'CONTINUATION' && s.joinsAtCode === trunkEnd.code)
  const loop = detail.segments.find(s => s.kind === 'LOOP' && s.joinsAtCode === trunkEnd.code)
  const turnaround = loop?.stations[Math.ceil(loop.stations.length / 2) - 1]
  // A TJ corridor's official name is its ends ("Ragunan - Galunggung").
  if (detail.operator.code === 'TJ') return detail.line.name.replace(/\s+-\s+/g, ' – ')
  const last = continuation?.stations.at(-1) ?? turnaround ?? trunkEnd
  return `${first.name} – ${last.name}`
}

// What riders call the line: TJ corridors by number, everything else by name.
export function lineTitle(operator: string, line: { name: string, lineCode: string }): string {
  return operator === 'TJ' ? `Koridor ${line.lineCode}` : line.name
}

// Other lines here, split by mode: rail (same operator first) and TJ, so a TJ
// line's parallel corridors land with TJ, not rail.
export function stationTransfers(station: LineDetailStation): { rail: string[], tj: string[] } {
  // transferLines is absent in responses cached before it existed.
  const all = [...station.otherLines, ...(station.transferLines ?? [])]
  return {
    rail: all.filter(key => operatorOfLineKey(key) !== 'TJ'),
    tj: all.filter(key => operatorOfLineKey(key) === 'TJ')
  }
}

// A stop worth emphasising: a rail transfer. A TJ halte alone doesn't count,
// or nearly every MRT stop would be promoted.
export function hasRailTransfer(station: LineDetailStation): boolean {
  return stationTransfers(station).rail.length > 0
}
