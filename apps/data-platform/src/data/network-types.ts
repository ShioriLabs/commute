/** API types from @commute/schemas. Never copy them here; copies drift. */

export type {
  Amenity as StationAmenity,
  FareLeg,
  FareResult,
  FareRideLeg,
  FareStation as FareStationRef,
  FareTransferLeg,
  Line as StationLine,
  OperatorWithLines as OperatorSummary,
  Station as StationDetail,
  Transfer as StationTransfer
} from '@commute/schemas'

import type { Line, OperatorWithLines } from '@commute/schemas'

/** Line keys (`KCI:C`) to names and colours. */
export type LineDictionary = Map<string, Line>

export function buildLineDictionary(operators: readonly OperatorWithLines[]): LineDictionary {
  const dictionary: LineDictionary = new Map()
  for (const operator of operators) {
    for (const line of operator.lines) {
      dictionary.set(`${operator.code}:${line.lineCode}`, line)
    }
  }
  return dictionary
}

/** `KCI:C` to `C`. */
export function lineCodeOf(key: string): string {
  return key.split(':')[1] ?? key
}
