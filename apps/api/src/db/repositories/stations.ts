import { Operator } from '@commute/constants'
import { db } from 'db'
import { NewSchedule } from 'db/schemas/schedules'
import { Amenity, NewStation, UpdatingStation } from 'db/schemas/stations'
import { sql } from 'kysely'
import { Repository } from 'models/repository'
import { chunkArray } from 'utils/chunk'
import { getLineByOperator } from 'utils/line'
import { mapify } from 'utils/mapify'
import { getOperatorByCode } from 'utils/operator'
import { lineKey } from 'utils/ids'
import { ownedExit, StationExitRepository } from './station-exits'

/**
 * The public Station shape. `officialName` is the operator's spelling, `name` the display one;
 * search needs both.
 */
export interface PublicStation {
  id: string
  name: string
  officialName: string
  code: string
  regionCode: string
  operator: Operator
  lines: string[]
  amenities: Amenity[]
  latitude: number | null
  longitude: number | null
  score: number
  searchable: boolean
}

/** A station as referenced elsewhere. Keep `officialName`: search uses it as an alias. */
export interface StationRef {
  id: string
  name: string
  officialName: string
  code: string
  operator: Operator
  lines: string[]
}

export function toStationRef(station: PublicStation): StationRef {
  return {
    id: station.id,
    name: station.name,
    officialName: station.officialName,
    code: station.code,
    operator: station.operator,
    lines: station.lines
  }
}

function mapStationRow<T extends {
  id: string
  name: string
  formattedName: string | null
  code: string
  regionCode: string
  operator: Operator
  latitude: number | null
  longitude: number | null
  score: number
  lines: unknown
  amenities: unknown
  searchable: number
}>(station: T): PublicStation | null {
  const operator = getOperatorByCode(station.operator)
  if (operator === null) return null

  const lines: string[] = []
  const seen = new Set<string>()
  for (const lineCode of ((station.lines as string | null) ?? '').split(',')) {
    if (lineCode === '' || lineCode === 'NUL') continue
    const line = getLineByOperator(station.operator, lineCode)
    if (!line) continue
    const key = lineKey(station.operator, line.lineCode)
    if (seen.has(key)) continue
    seen.add(key)
    lines.push(key)
  }

  const amenities = station.amenities ? JSON.parse(station.amenities as unknown as string) as Amenity[] : []

  return {
    id: station.id,
    // Prefer the display name.
    name: station.formattedName || station.name,
    officialName: station.name,
    code: station.code,
    regionCode: station.regionCode,
    operator: operator.code,
    lines,
    amenities,
    latitude: station.latitude,
    longitude: station.longitude,
    score: station.score,
    searchable: !!station.searchable
  }
}

type StationRow = Parameters<typeof mapStationRow>[0]

/** Drop rows whose operator no longer resolves. */
function toPublicStations(rows: StationRow[]): PublicStation[] {
  return rows
    .map(row => mapStationRow(row))
    .filter((station): station is PublicStation => station !== null)
}

export class StationRepository extends Repository {
  private d1: D1Database

  constructor(d1: D1Database) {
    super()
    this.d1 = d1
  }

  private stationsQuery(stationFilter?: string | string[]) {
    let linesSubquery = db(this.d1)
      .selectFrom('stationLines')
      .select(({ fn }) => [
        fn('group_concat', [sql`DISTINCT stationLines.lineCode`]).as('lines'),
        'stationLines.stationId'
      ])
      .where('stationLines.lineCode', 'is not', 'NUL')

    if (stationFilter) {
      const ids = Array.isArray(stationFilter) ? stationFilter : [stationFilter]
      linesSubquery = linesSubquery.where('stationLines.stationId', 'in', ids)
    }

    // List columns explicitly, so new ones don't leak into the response.
    return db(this.d1)
      .selectFrom('stations')
      .leftJoin(linesSubquery.groupBy('stationLines.stationId').as('linesSubquery'), 'linesSubquery.stationId', 'stations.id')
      .select([
        'stations.id',
        'stations.name',
        'stations.formattedName',
        'stations.code',
        'stations.regionCode',
        'stations.operator',
        'stations.latitude',
        'stations.longitude',
        'stations.score',
        'stations.amenities',
        'stations.searchable'
      ])
      .select(['linesSubquery.lines'])
  }

  /** Skip unsearchable stops; they stay reachable by id. */
  private async listSearchable(operator?: Operator) {
    let query = this.stationsQuery().where('stations.searchable', '=', 1)
    if (operator) {
      query = query.where('operator', '=', operator)
    }

    return toPublicStations(await query.execute())
  }

  getAll() {
    return this.listSearchable()
  }

  getAllByOperator(operator: Operator) {
    return this.listSearchable(operator)
  }

  async getById(id: string) {
    const station = await this.stationsQuery(id).where('id', '=', id).executeTakeFirst()
    return station ? mapStationRow(station) : null
  }

  /** Chunk the ids: each is bound twice, and D1 caps bound parameters. */
  async getByIds(ids: string[]) {
    const results = await Promise.all(
      chunkArray(ids, 40).map(chunk => this.stationsQuery(chunk).where('id', 'in', chunk).execute())
    )
    return toPublicStations(results.flat())
  }

  /** Every station, names and coordinates only. For utils/station-index.ts. */
  async getIndexed() {
    const rows = await db(this.d1)
      .selectFrom('stations')
      .select(['id', 'name', 'formattedName', 'operator', 'latitude', 'longitude'])
      .execute()
    return rows
      .filter(row => getOperatorByCode(row.operator) !== null)
      .map(row => ({ id: row.id, name: row.formattedName || row.name, latitude: row.latitude, longitude: row.longitude }))
  }

  async checkIfExists(id: string, operator?: Operator) {
    let query = db(this.d1)
      .selectFrom('stations')
      .select(['id', 'timetableSynced'])
      .where('id', '=', id)

    if (operator) {
      query = query.where('operator', '=', operator)
    }

    const station = await query.executeTakeFirst()
    return {
      exists: !!station,
      station: station ? station : null
    }
  }

  async checkIfLineExists(id: string, lineCode: string, operator?: Operator) {
    let query = db(this.d1)
      .selectFrom('stationLines')
      .leftJoin('stations', 'stations.id', 'stationLines.stationId')
      .select(['stationLines.id', 'lineCode', 'stationId', 'stations.operator'])
      .where('lineCode', '=', lineCode)
      .where('stationId', '=', id)

    if (operator) {
      query = query.where('stations.operator', '=', operator)
    }

    const line = await query.executeTakeFirst()
    return {
      exists: !!line,
      line: line ? line : null
    }
  }

  async insert(data: NewStation) {
    await db(this.d1)
      .insertInto('stations').values(data)
      .onConflict((oc) => {
        return oc.column('id').doUpdateSet({
          name: data.name,
          formattedName: data.formattedName,
          region: data.region,
          operator: data.operator,
          updatedAt: sql`CURRENT_TIMESTAMP`
        })
      })
      .executeTakeFirstOrThrow()

    return data
  }

  /** Chunk to stay under D1's parameter limit. */
  async insertMany(data: NewStation[]) {
    for (const chunk of chunkArray(data, 10)) {
      await db(this.d1)
        .insertInto('stations').values(chunk)
        .onConflict((oc) => {
          return oc.column('id').doUpdateSet(eb => ({
            name: eb.ref('excluded.name'),
            formattedName: eb.ref('excluded.formattedName'),
            region: eb.ref('excluded.region'),
            operator: eb.ref('excluded.operator'),
            updatedAt: sql`CURRENT_TIMESTAMP`
          }))
        })
        .executeTakeFirstOrThrow()
    }

    return data
  }

  async update(id: string, data: UpdatingStation) {
    await db(this.d1)
      .updateTable('stations')
      .set(data)
      .where('id', '=', id)
      .execute()

    return data
  }

  async del(id: string) {
    return await db(this.d1)
      .deleteFrom('stations')
      .where('id', '=', id)
      .executeTakeFirst()
  }

  /** Lean rows for matching boundFor names to station codes. */
  async getNameIndexRowsByOperator(operator: Operator) {
    return await db(this.d1)
      .selectFrom('stations')
      .select(['code', 'name', 'formattedName'])
      .where('operator', '=', operator)
      .execute()
  }

  /**
   * Filter `dayMask` by bits, so an every-day board answers any day. Keep only lines the station
   * serves; the feed also lists trains passing through.
   */
  private timetableQuery(id: string, dayMask: number) {
    return db(this.d1)
      .selectFrom('schedules')
      .where('stationId', '=', id)
      .where(sql<boolean>`("dayMask" & ${sql.lit(dayMask)}) != 0`)
      .where('lineCode', 'in', eb =>
        eb.selectFrom('stationLines').select('stationLines.lineCode').where('stationLines.stationId', '=', id))
      .orderBy('estimatedDeparture asc')
  }

  async getTimetableFromStationId(id: string, dayMask: number, line?: string) {
    let query = this.timetableQuery(id, dayMask).selectAll()
    if (line) {
      query = query.where('lineCode', '=', line)
    }

    return await query.execute()
  }

  /** Select only the columns grouping needs. */
  async getGroupingTimetableFromStationId(id: string, dayMask: number) {
    return await this.timetableQuery(id, dayMask)
      .select(['id', 'lineCode', 'boundFor', 'estimatedDeparture', 'tripNumber'])
      .execute()
  }

  /** Where given trips head from a station, for trips that change number there. */
  async getBoundForByTripNumbers(stationId: string, dayMask: number, lineCode: string, tripNumbers: string[]) {
    const results = await Promise.all(
      chunkArray(tripNumbers, 40).map(chunk => db(this.d1)
        .selectFrom('schedules')
        .select(['tripNumber', 'boundFor'])
        .where('stationId', '=', stationId)
        .where('lineCode', '=', lineCode)
        .where(sql<boolean>`("dayMask" & ${sql.lit(dayMask)}) != 0`)
        .where('tripNumber', 'in', chunk)
        .execute())
    )
    return results.flat()
  }

  /** Internal transfer endpoints for many stations. */
  async getTransferTargetsFromStationIds(ids: string[]) {
    const results = await Promise.all(
      chunkArray(ids, 40).map(chunk => db(this.d1)
        .selectFrom('transfers')
        .select(['fromStationId', 'toStationId'])
        .where('dataType', '=', 'INTERNAL')
        .where('fromStationId', 'in', chunk)
        .execute())
    )
    return results.flat().flatMap(t => t.toStationId ? [{ fromStationId: t.fromStationId, toStationId: t.toStationId }] : [])
  }

  async getTransfersFromStationId(id: string) {
    const query = db(this.d1)
      .selectFrom('transfers')
      .selectAll()
      .where('fromStationId', '=', id)

    const transfers = await query.execute()

    /** Fetch INTERNAL stations. */
    const internalToStationIDs = transfers.filter(transfer => transfer.dataType === 'INTERNAL').map(transfer => transfer.toStationId!)
    const internalToStations = mapify((await this.getByIds(internalToStationIDs)), item => item.id)

    const exitRefs = await new StationExitRepository(this.d1).getRefsByIds(
      transfers.flatMap(transfer => [transfer.fromExitId, transfer.toExitId]).filter((exitId): exitId is string => !!exitId)
    )

    const returningTransfers = []
    for (const transfer of transfers) {
      let toStation
      if (transfer.dataType === 'INTERNAL') {
        if (!transfer.toStationId) continue
        const toStationData = internalToStations.get(transfer.toStationId)
        if (!toStationData) continue

        toStation = toStationRef(toStationData)
      } else if (transfer.dataType === 'EXTERNAL') {
        if (!transfer.toStationData) continue
        toStation = JSON.parse(transfer.toStationData as unknown as string)
      } else {
        continue
      }

      returningTransfers.push({
        id: transfer.id,
        dataType: transfer.dataType,
        toStation,
        distanceM: transfer.distance,
        notes: transfer.notes,
        // Leave out when no exit is pinned.
        ...(ownedExit(transfer.fromExitId, transfer.fromStationId) && exitRefs.has(transfer.fromExitId!) && { fromExit: exitRefs.get(transfer.fromExitId!) }),
        ...(transfer.dataType === 'INTERNAL' && ownedExit(transfer.toExitId, transfer.toStationId) && exitRefs.has(transfer.toExitId!) && { toExit: exitRefs.get(transfer.toExitId!) })
      })
    }

    return returningTransfers
  }

  // Replace the whole board. Never upsert: the feed's train ids change format.
  /** Replace a station's board for the days in `dayMask`. Always pass it, or a sync wipes other days. */
  async insertTimetable(id: string, timetable: NewSchedule[], dayMask: number) {
    const station = await this.getById(id)
    if (!station) return undefined

    // Keep the existing board when the feed returns nothing.
    if (timetable.length === 0) return timetable

    /** Dedupe by id, last wins, or one duplicate rolls back the batch. */
    const deduped = Array.from(new Map(timetable.map(schedule => [schedule.id, schedule])).values())

    const databaseInstance = db(this.d1)

    /** Clear, insert and flag in one D1 batch, which rolls back as a whole. */
    const queries = [
      databaseInstance.deleteFrom('schedules').where('stationId', '=', id).where('dayMask', '=', dayMask),
      ...chunkArray(deduped, 10).map(chunk => databaseInstance.insertInto('schedules').values(chunk)),
      databaseInstance.updateTable('stations').set('timetableSynced', 1).where('id', '=', id)
    ]

    const statements = queries.map((query) => {
      const compiled = query.compile()
      return this.d1.prepare(compiled.sql).bind(...compiled.parameters)
    })

    await this.d1.batch(statements)

    return deduped
  }
}
