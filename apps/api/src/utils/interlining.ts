import { isSeparatelyGated, type Operator } from '@commute/constants'
import { TOPOLOGY } from 'db/data/topology'
import type { RouteLeg } from '@commute/tsundere'
import { stationCodeOf } from 'utils/ids'

/** Operators whose lines share a trunk, where riders can take any of them. */
export const INTERLINING_OPERATORS = new Set<Operator>(['LRTJBDB', 'TJ'])

/** True when `needle` is a contiguous run in `haystack`. */
function containsContiguous(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    if (needle.every((code, j) => haystack[i + j] === code)) return true
  }
  return false
}

/** Whether a line runs on the day asked about. */
export type LineFilter = (lineCode: string) => boolean

/** Lines calling at `stationCodes` in that order. Two or more means shared track. Pass `runs` to leave out lines off that day. */
export function findInterliningLineCodes(operator: Operator, stationCodes: string[], runs: LineFilter = () => true): string[] {
  if (!INTERLINING_OPERATORS.has(operator)) return []
  const reversed = [...stationCodes].reverse()
  const codesOf = (seq: { station: string }[]) => seq.map(stop => stop.station)
  /** Match `path` or `pathReverse` forwards; reading an asymmetric path backwards is wrong. */
  const serves = (topology: (typeof TOPOLOGY)[number]): boolean => topology.pathReverse
    ? containsContiguous(codesOf(topology.path), stationCodes) || containsContiguous(codesOf(topology.pathReverse), stationCodes)
    : containsContiguous(codesOf(topology.path), stationCodes) || containsContiguous(codesOf(topology.path), reversed)
  return TOPOLOGY
    .filter(topology => topology.operator === operator && runs(topology.lineCode) && serves(topology))
    .map(topology => topology.lineCode)
}

/** Merge legs one service line covers whole, such as Dukuh Atas to Harjamukti. Fares don't change. */
export function mergeInterlinedLegs(legs: RouteLeg[], runs?: LineFilter): RouteLeg[] {
  const merged: RouteLeg[] = []
  for (const leg of legs) {
    const last = merged[merged.length - 1]
    if (
      last?.type === 'RIDE' && leg.type === 'RIDE'
      && last.operator === leg.operator
      && last.lineCode !== leg.lineCode
      && last.toStationId === leg.fromStationId
      // A gated line is always its own journey.
      && !isSeparatelyGated(last.operator, last.lineCode)
      && !isSeparatelyGated(leg.operator, leg.lineCode)
    ) {
      const combinedIds = [...last.stationIds, ...leg.stationIds.slice(1)]
      const operator = last.operator as Operator
      const codes = combinedIds.map(id => stationCodeOf(operator, id))
      const [throughLine] = findInterliningLineCodes(operator, codes, runs)
      if (throughLine) {
        merged[merged.length - 1] = {
          ...last,
          lineCode: throughLine,
          toStationId: leg.toStationId,
          stationIds: combinedIds,
          distanceM: last.distanceM + leg.distanceM
        }
        continue
      }
    }
    merged.push(leg)
  }
  return merged
}
