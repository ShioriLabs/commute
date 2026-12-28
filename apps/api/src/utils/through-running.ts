import { THROUGH_RUNNING } from '@commute/constants'
import { GroupingSchedule } from 'db/schemas/schedules'
import { onwardNumbers } from 'utils/continuations'
import { StationNameIndex, resolveBoundForCode } from 'utils/directions'

export interface OnwardLookup {
  (stationId: string, lineCode: string, tripNumbers: string[]): Promise<{ tripNumber: string | null, boundFor: string }[]>
}

/** At THROUGH_RUNNING.showAt stations, show where train N+1 ends instead of where the number changes. */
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
      && onwardNumbers(row.tripNumber ?? '').length > 0
      && config.prefixes.some(prefix => row.tripNumber!.startsWith(prefix))
      && resolveBoundForCode(row.boundFor, params.nameIndex) === config.station)
    if (continuing.length === 0) continue

    const found = await params.onward(`${operator}-${config.station}`, lineCode!, [...new Set(continuing.flatMap(row => onwardNumbers(row.tripNumber!)))])
    const onwardBoundFor = new Map(found.flatMap(row => row.tripNumber ? [[row.tripNumber, row.boundFor]] : []))
    const rewrite = new Set(continuing)
    result = result.map((row) => {
      const boundFor = rewrite.has(row)
        ? onwardNumbers(row.tripNumber!).map(number => onwardBoundFor.get(number)).find(Boolean)
        : undefined
      return boundFor ? { ...row, boundFor } : row
    })
  }
  return result
}
