import { THROUGH_RUNNING } from '@commute/constants'
import { GroupingSchedule } from 'db/schemas/schedules'
import { StationNameIndex, resolveBoundForCode } from 'utils/directions'

export interface OnwardLookup {
  (stationId: string, lineCode: string, tripNumbers: string[]): Promise<{ tripNumber: string | null, boundFor: string }[]>
}

const nextTrip = (tripNumber: string) => String(Number(tripNumber) + 1)

/*
 * Full Racket trains change number at Kampung Bandan and run on as N+1. At the
 * stations listed in THROUGH_RUNNING.showAt, show where N+1 ends instead of the
 * number-change station, so the board says where the train actually goes.
 */
export async function applyThroughRunning<T extends GroupingSchedule>(
  rows: T[],
  params: { operator: string, stationCode: string, nameIndex: StationNameIndex, onward: OnwardLookup }
): Promise<T[]> {
  let result = rows
  for (const [line, config] of Object.entries(THROUGH_RUNNING)) {
    const [operator, lineCode] = line.split(':')
    if (operator !== params.operator || !config.showAt.includes(params.stationCode)) continue

    const continuing = result.filter(row =>
      row.lineCode === lineCode
      && /^\d+$/.test(row.tripNumber ?? '')
      && config.prefixes.some(prefix => row.tripNumber!.startsWith(prefix))
      && resolveBoundForCode(row.boundFor, params.nameIndex) === config.station)
    if (continuing.length === 0) continue

    const found = await params.onward(`${operator}-${config.station}`, lineCode!, [...new Set(continuing.map(row => nextTrip(row.tripNumber!)))])
    const onwardBoundFor = new Map(found.flatMap(row => row.tripNumber ? [[row.tripNumber, row.boundFor]] : []))
    const rewrite = new Set(continuing)
    result = result.map((row) => {
      const boundFor = rewrite.has(row) ? onwardBoundFor.get(nextTrip(row.tripNumber!)) : undefined
      return boundFor ? { ...row, boundFor } : row
    })
  }
  return result
}
