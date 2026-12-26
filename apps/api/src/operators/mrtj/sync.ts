import { MRTJ_STATIONS_BY_SLUG, OPERATORS, REGIONS } from '@commute/constants'
import { StationRepository } from 'db/repositories/stations'
import { DAY_MASK, DAY_MASK_WEEKEND } from 'db/schemas/schedules'
import { NewStation } from 'db/schemas/stations'
import { MRTJDatumRow, buildStationTimetable, cleanDisplayName, isStationRow, resolveTerminusNames, synthesizeTripNumbers } from 'operators/mrtj/datum'

/** Looks like a dev host, but the production site uses it. Expect it to move. Add paging past 100 rows. */
const DATUM_URL = 'https://beweb-dev.jakartamrt.co.id/middleware/api/datum?pagination[limit]=100'

async function fetchStationRows(): Promise<MRTJDatumRow[] | null> {
  const response = await fetch(DATUM_URL)
  if (!response.ok) {
    return null
  }

  const json = await response.json<{ data: MRTJDatumRow[] }>()
  return json.data.filter(isStationRow)
}

export async function syncStations(d1: D1Database) {
  const rows = await fetchStationRows()
  if (!rows) return []

  const stations: NewStation[] = []

  for (const row of rows) {
    // Skip unknown slugs; the feed mixes in other content. Update MRTJ_STATIONS_BY_SLUG when a
    // station drops out.
    const entry = MRTJ_STATIONS_BY_SLUG[row.slug]
    if (!entry) continue

    stations.push({
      id: `${OPERATORS.MRTJ.code}-${entry.code}`,
      code: entry.code,
      name: `Stasiun ${entry.name}`,
      formattedName: cleanDisplayName(row.name),
      region: REGIONS.CGK.name,
      regionCode: REGIONS.CGK.code,
      operator: OPERATORS.MRTJ.code,
      timetableSynced: 0
    })
  }

  await new StationRepository(d1).insertMany(stations)

  return stations
}

export async function syncTimetable(d1: D1Database, stationCode: string) {
  const rows = await fetchStationRows()
  if (!rows) return []

  const row = rows.find(row => MRTJ_STATIONS_BY_SLUG[row.slug]?.code === stationCode)
  if (!row) return []

  const stationId = `${OPERATORS.MRTJ.code}-${stationCode}`
  const terminusNames = resolveTerminusNames(rows)

  // Load each board on its own, so a missing one leaves the other alone.
  const weekdays = await new StationRepository(d1).insertTimetable(
    stationId,
    buildStationTimetable(row, stationId, terminusNames, synthesizeTripNumbers(rows, 'WEEKDAYS'), 'WEEKDAYS'),
    DAY_MASK.WD
  )
  await new StationRepository(d1).insertTimetable(
    stationId,
    buildStationTimetable(row, stationId, terminusNames, synthesizeTripNumbers(rows, 'WEEKENDS'), 'WEEKENDS'),
    DAY_MASK_WEEKEND
  )

  return weekdays
}
