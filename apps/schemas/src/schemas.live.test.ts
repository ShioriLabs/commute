import { describe, expect, it } from 'vitest'
import * as v from 'valibot'
import { Envelope } from './common'
import {
  CompactGroupedTimetableSchema,
  GroupedTimetableSchema,
  ScheduleRowSchema,
  StationSchema,
  TransferSchema
} from './station'
import { HubSchema } from './hub'
import { LineDetailSchema, OperatorWithLinesSchema } from './line'
import { FareResultSchema } from './fare'
import { SearchableIndexSchema } from './searchable'

// Validate schemas against live responses. Set LIVE=1 to run.

/** Set SCHEMAS_BASE to check a local API. */
const BASE = process.env.SCHEMAS_BASE ?? 'https://api.commute.shiorilabs.id'
const live = process.env.LIVE === '1'

async function fetchJson(path: string): Promise<unknown> {
  const res = await fetch(`${BASE}${path}`)
  expect(res.status, `${path} returned ${res.status}`).toBe(200)
  return res.json()
}

function check(path: string, schema: v.GenericSchema, payload: unknown) {
  const result = v.safeParse(Envelope(schema), payload)
  if (!result.success) {
    const detail = result.issues
      .map(issue => `  ${v.getDotPath(issue) ?? '(root)'}: ${issue.message}`)
      .join('\n')
    throw new Error(`${path} does not match its schema:\n${detail}`)
  }
}

const CASES: [string, v.GenericSchema][] = [
  ['/operators', v.array(OperatorWithLinesSchema)],
  ['/stations', v.array(StationSchema)],
  ['/stations/MRTJ', v.array(StationSchema)],
  ['/stations/KCI/SUD', StationSchema],
  ['/stations/KCI/SUD/timetable', v.array(ScheduleRowSchema)],
  ['/stations/KCI/SUD/timetable/C', v.array(ScheduleRowSchema)],
  ['/stations/KCI/SUD/timetable/grouped', v.array(GroupedTimetableSchema)],
  ['/stations/KCI/SUD/timetable/grouped?compact=1', v.array(CompactGroupedTimetableSchema)],
  ['/stations/KCI/SUD/transfers', v.array(TransferSchema)],
  ['/stations/MRTJ/DKA/transfers', v.array(TransferSchema)],
  ['/hubs', v.array(HubSchema)],
  ['/hubs/dukuh-atas', HubSchema],
  ['/lines/KCI/C', LineDetailSchema],
  ['/lines/LRTJBDB/BK', LineDetailSchema],
  ['/fares/KCI-SUD/MRTJ-LBB', FareResultSchema],
  ['/fares/KCI-BOO/MRTJ-LBB', FareResultSchema],
  // Interlined trunk: exercises `serviceLines`.
  ['/fares/LRTJBDB-DKA/LRTJBDB-CWG', FareResultSchema],
  ['/_internal/searchables', SearchableIndexSchema]
]

describe.skipIf(!live)('schemas match production', () => {
  it.each(CASES)('%s', async (path, schema) => {
    check(path, schema, await fetchJson(path))
  }, 30_000)
})

// Check every row; nulls are too rare to sample.
describe.skipIf(!live)('every station parses', () => {
  it('validates all rows from /stations', async () => {
    const payload = await fetchJson('/stations') as { data: unknown[] }
    const failures: string[] = []

    for (const station of payload.data) {
      const result = v.safeParse(StationSchema, station)
      if (!result.success) {
        const id = (station as { id?: string }).id ?? '(unknown)'
        failures.push(`${id}: ${result.issues.map(i => `${v.getDotPath(i)} ${i.message}`).join('; ')}`)
      }
    }

    expect(failures, `${failures.length} station(s) failed:\n${failures.slice(0, 10).join('\n')}`).toEqual([])
  }, 30_000)
})
