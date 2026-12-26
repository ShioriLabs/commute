import { Hono } from 'hono'
import type { Context } from 'hono'
import { StationRepository } from 'db/repositories/stations'
import { StationExitRepository } from 'db/repositories/station-exits'
import { InvalidTimeRange, Internal, NotFound, Ok, TimetableNotAvailable, UnknownOperator, UnknownStation } from 'utils/response'
import { Bindings } from 'app'
import { KVRepository } from 'db/repositories/kv'
import { readThrough } from 'utils/read-through'
import { getOperatorByCode } from 'utils/operator'
import { Line } from 'models/line'
import { CompactLineGroupedTimetable, DAY_MASK, GroupingSchedule, LineGroupedTimetable, Schedule } from 'db/schemas/schedules'
import { DAY_S } from '@commute/tsundere'
import { getLineByOperator } from 'utils/line'
import { CIKARANG_LOOP_LINE_INTERLINING_STATION_CODES, OPERATORS, Operator, PLATFORM_CODES } from '@commute/constants'
import { filterByWindow, mapSchedule, parseTimeWindow, windowCacheKey } from 'utils/schedules'
import { findTopology } from 'utils/topology'
import { applyThroughRunning } from 'utils/through-running'
import {
  BoundForEntry,
  buildLineMembershipCount,
  buildStationNameIndex,
  groupDirections,
  syntheticGroup,
  StationNameIndex
} from 'utils/directions'
import * as v from 'valibot'
import { doc, operatorParam, pathParam, queryParam, stationCodeParam, timeWindowParams } from 'schemas/describe'
import { CompactGroupedTimetableSchema, GroupedTimetableSchema, HeadwayRowSchema, ScheduleSchema, StationDensitySchema, StationExitSchema, StationSchema, TransferSchema } from '@commute/schemas'
import type { DensityRange, HeadwayRow, StationDensity } from '@commute/schemas'
import { DAY_HEADWAYS_S, DIRECTIONAL_HEADWAYS_S, HEADWAYS_S, LINE_DAY_MASK, LINE_TERMINI, STOP_HEADWAYS_S } from 'db/data/headways'
import { type Direction, resolveHeadway, type RowKind } from 'utils/observedHeadways'
import { observedHeadwaysEnabledFor } from 'utils/observedFlag'
import { serviceDay } from 'utils/fare'
import { DAY_ORDER, parseDay, type ServiceDayName } from 'utils/service-days'
import { SERVICE_HOURS } from 'db/data/service-hours'
import { memoize } from 'utils/memo'
import { lineCodeOf, lineKey } from 'utils/ids'
import { DENSITY_LEVELS } from 'db/data/density'

/** The requested day, else today in Jakarta. Never the caller's clock. */
function requestedDay(raw: string | undefined, operator: Operator): ServiceDayName {
  return parseDay(raw) ?? serviceDay(new Date(), operator)
}

/** The requested hour, else now in Jakarta. */
function requestedHour(raw: string | undefined): number {
  const parsed = raw === undefined || raw === '' ? Number.NaN : Number(raw)
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 23) return parsed
  return new Date(Date.now() + 7 * 3_600_000).getUTCHours()
}

const hourParam = queryParam(
  'hour',
  'Jam yang mau dilihat, 0-23 waktu Jakarta. Default-nya jam sekarang. Dipakai buat `headwayS`: frekuensi TransJakarta beda-beda tiap jam.',
  '8'
)

/** A cached headway row. The hour is resolved per request, so it isn't in the key. */
interface CachedHeadwayRow {
  row: HeadwayRow
  kind: RowKind
  lineCode: string
  dir?: Direction
}

const dayParam = queryParam(
  'day',
  'Hari yang mau dilihat: `WD` (Senin-Jumat), `SAT`, atau `SUN`. Hari libur nasional ikut jadwal `SUN`, dan LRT Jabodebek juga begitu pas cuti bersama. Default-nya hari ini waktu Jakarta.',
  'SAT'
)

const app = new Hono<{ Bindings: Bindings }>()

/** Cached per isolate. */
const membershipCountCache = new Map<Operator, Map<string, number>>()
const nameIndexCache = new Map<Operator, StationNameIndex>()

function getMembershipCount(operator: Operator) {
  return memoize(membershipCountCache, operator, () => buildLineMembershipCount(operator))
}

async function getNameIndex(operator: Operator, stationRepository: StationRepository) {
  let index = nameIndexCache.get(operator)
  if (!index) {
    index = buildStationNameIndex(await stationRepository.getNameIndexRowsByOperator(operator))
    nameIndexCache.set(operator, index)
  }
  return index
}

/** Departures as a flat list, optionally for one line. */
async function flatTimetable(c: Context<{ Bindings: Bindings }>, lineCode?: string): Promise<Response> {
  const operatorCode = c.req.param('operator') as string
  const stationCode = c.req.param('stationCode') as string
  const operator = getOperatorByCode(operatorCode)
  if (!operator) {
    return c.json(UnknownOperator(operatorCode), 404)
  }

  const window = parseTimeWindow(c.req.query('from'), c.req.query('to'))
  if (window === 'invalid') {
    return c.json(InvalidTimeRange(), 400)
  }

  const day = requestedDay(c.req.query('day'), operator.code)

  const stationRepository = new StationRepository(c.env.DB)
  const stationID = `${operator.code}-${stationCode}`

  // Key on window and day, or a filtered board gets served as a full one.
  const kvKey = `timetable:${stationID}:${day}:${lineCode === undefined ? '' : `${lineCode}:`}${windowCacheKey(window)}:${c.env.API_VERSION}`

  return readThrough(
    c,
    kvKey,
    async () => {
      let departures: Schedule[]

      if (lineCode === undefined) {
        const checkStationResult = await stationRepository.checkIfExists(stationID)
        if (!checkStationResult.exists || checkStationResult.station === null) return c.json(UnknownStation(stationCode, operator.code), 404)

        if (checkStationResult.station.timetableSynced === 0) {
          return c.json(TimetableNotAvailable(stationCode, operator.code), 404)
        }

        departures = await stationRepository.getTimetableFromStationId(checkStationResult.station.id, DAY_MASK[day])
      } else {
        const checkIfLineExists = await stationRepository.checkIfLineExists(stationID, lineCode)
        if (!checkIfLineExists.exists || checkIfLineExists.line === null) return c.json(NotFound('UNKNOWN_LINE', `Unknown Line Code ${lineCode} in Station ID ${stationID}`), 404)

        departures = await stationRepository.getTimetableFromStationId(
          checkIfLineExists.line.stationId,
          DAY_MASK[day],
          checkIfLineExists.line.lineCode
        )
      }

      return window ? filterByWindow(departures, window) : departures
    },
    timetable => timetable.length > 0
  )
}

app.get(
  '/',
  doc({
    summary: 'Daftar semua stasiun',
    description: 'Semua stasiun dari seluruh operator yang bisa dicari. Stasiun yang cuma dipakai buat routing tidak termasuk di sini. Isinya jarang berubah, jadi bisa di-cache di sisi kamu.',
    tag: 'Stasiun',
    data: v.array(StationSchema)
  }),
  async (c) => {
    const stationRepository = new StationRepository(c.env.DB)

    return readThrough(
      c,
      `stations:${c.env.API_VERSION}`,
      () => stationRepository.getAll(),
      stations => stations.length > 0
    )
  }
)

app.get(
  '/:operator',
  doc({
    summary: 'Daftar stasiun satu operator',
    tag: 'Stasiun',
    data: v.array(StationSchema),
    parameters: [operatorParam],
    errors: { 404: 'Kode operator tidak ditemukan.' }
  }),
  async (c) => {
    const operatorCode = c.req.param('operator')
    const operator = getOperatorByCode(operatorCode)
    if (!operator) {
      return c.json(UnknownOperator(operatorCode), 404)
    }

    const stationRepository = new StationRepository(c.env.DB)

    return readThrough(
      c,
      `stations:${operator.code}:${c.env.API_VERSION}`,
      () => stationRepository.getAllByOperator(operator.code),
      stations => stations.length > 0
    )
  }
)

app.get(
  '/:operator/:stationCode',
  doc({
    summary: 'Detail stasiun',
    description: 'Detail lengkap satu stasiun, termasuk fasilitas dan koordinatnya. Beda dengan endpoint daftar, di sini stasiun yang cuma dipakai buat routing juga ikut dikembalikan.',
    tag: 'Stasiun',
    data: StationSchema,
    parameters: [operatorParam, stationCodeParam],
    errors: { 404: 'Kode operator atau stasiun tidak ditemukan.' }
  }),
  async (c) => {
    const operatorCode = c.req.param('operator')
    const stationCode = c.req.param('stationCode')
    const operator = getOperatorByCode(operatorCode)
    if (!operator) {
      return c.json(UnknownOperator(operatorCode), 404)
    }

    const stationRepository = new StationRepository(c.env.DB)

    return readThrough(c, `stations:${operator.code}-${stationCode}:${c.env.API_VERSION}`, async () => {
      const station = await stationRepository.getById(`${operator.code}-${stationCode}`)

      return station ?? c.json(UnknownStation(stationCode, operator.code), 404)
    })
  }
)

app.get(
  '/:operator/:stationCode/timetable',
  doc({
    summary: 'Jadwal stasiun',
    description: 'Semua jadwal keberangkatan dalam satu daftar, tanpa dipisah per lin. Kalau butuh yang sudah dikelompokkan per arah seperti papan keberangkatan, pakai `/timetable/grouped`.\n\nBisa dipersempit ke rentang jam pakai `from` dan `to` (format `HH:MM`, waktu lokal Asia/Jakarta). Rentangnya dibulatkan ke jam bulat: `from=12:13&to=15:18` jadi jam 12 sampai 15, mencakup keberangkatan sampai `15:59`. Rentang yang melewati tengah malam ditulis biasa saja, misalnya `from=22:00&to=02:00` buat kereta terakhir. Kalau `from` dan `to` persis sama, yang keluar sehari penuh.',
    tag: 'Stasiun',
    data: v.array(ScheduleSchema),
    parameters: [operatorParam, stationCodeParam, dayParam, ...timeWindowParams],
    errors: {
      400: 'Format `from` atau `to` salah (`INVALID_TIME_RANGE`). Pakai `HH:MM` 24 jam.',
      404: 'Kode operator atau stasiun tidak ditemukan.'
    }
  }),
  c => flatTimetable(c)
)

app.get(
  '/:operator/:stationCode/timetable/grouped',
  doc({
    summary: 'Jadwal stasiun, dikelompokkan',
    description: 'Jadwal keberangkatan yang sudah dikelompokkan per lin, arah, dan tujuan, sesuai bentuk yang ditampilkan papan keberangkatan. Arahnya ditentukan dari stasiun terakhir tiap perjalanan.\n\nKalau butuh response yang lebih ringan, pakai `compact=1`. Tiap keberangkatan jadi tuple `[tripNumber, minutesSinceMidnight]`, bukan object penuh. Menitnya pakai waktu lokal Asia/Jakarta, dari 0 sampai 1439.\n\nBisa dipersempit ke rentang jam pakai `from` dan `to` (format `HH:MM`, dibulatkan ke jam bulat). Pengelompokannya tetap dihitung dari jadwal sehari penuh, jadi arah dan tujuan yang muncul tidak berubah cuma karena rentangnya dipersempit; yang tersaring keberangkatannya.',
    tag: 'Stasiun',
    data: v.union([v.array(GroupedTimetableSchema), v.array(CompactGroupedTimetableSchema)]),
    parameters: [
      operatorParam,
      stationCodeParam,
      queryParam('compact', 'Isi `1` kalau mau keberangkatannya dalam bentuk tuple. Nilai lain akan mengembalikan bentuk penuh.', '1'),
      dayParam,
      ...timeWindowParams
    ],
    errors: {
      400: 'Format `from` atau `to` salah (`INVALID_TIME_RANGE`). Pakai `HH:MM` 24 jam.',
      404: 'Kode operator atau stasiun tidak ditemukan.'
    }
  }),
  async (c) => {
    const operatorCode = c.req.param('operator')
    const stationCode = c.req.param('stationCode')
    const compactMode = c.req.query('compact') === '1'
    const operator = getOperatorByCode(operatorCode)
    if (!operator) {
      return c.json(UnknownOperator(operatorCode), 404)
    }

    const window = parseTimeWindow(c.req.query('from'), c.req.query('to'))
    if (window === 'invalid') {
      return c.json(InvalidTimeRange(), 400)
    }

    const stationRepository = new StationRepository(c.env.DB)

    const day = requestedDay(c.req.query('day'), operator.code)

    const kvKey = `timetable:${operator.code}-${stationCode}:${day}:grouped:${compactMode ? 'compact' : 'full'}:${windowCacheKey(window)}:${c.env.API_VERSION}`

    return readThrough(c, kvKey, async () => {
      // Try the happy path first.
      const stationID = `${operator.code}-${stationCode}`
      const [
        checkStationResult,
        schedules
      ] = await Promise.allSettled([
        stationRepository.checkIfExists(stationID),
        // Compact mode needs fewer columns.
        compactMode
          ? stationRepository.getGroupingTimetableFromStationId(stationID, DAY_MASK[day])
          : stationRepository.getTimetableFromStationId(stationID, DAY_MASK[day])
      ])

      if (checkStationResult.status === 'rejected' || schedules.status === 'rejected') return c.json(Internal('DATABASE_ERROR', 'Can\'t connect to database, please try again later.'), 500)

      if (!checkStationResult.value.exists || checkStationResult.value.station === null) return c.json(UnknownStation(stationCode, operator.code), 404)

      if (checkStationResult.value.station.timetableSynced === 0) {
        return c.json(TimetableNotAvailable(stationCode, operator.code), 404)
      }

      if (schedules.value.length === 0) {
        return c.json(
          Ok([]),
          200
        )
      }

      // Directions are KCI-only; others group by boundFor.
      const isKCI = operator.code === OPERATORS.KCI.code
      const nameIndex = isKCI ? await getNameIndex(operator.code, stationRepository) : null
      const membershipCount = isKCI ? getMembershipCount(operator.code) : new Map<string, number>()

      const rows: GroupingSchedule[] = nameIndex
        ? await applyThroughRunning<GroupingSchedule>(schedules.value, {
          operator: operator.code,
          stationCode,
          nameIndex,
          onward: (id, lineCode, trips) => stationRepository.getBoundForByTripNumbers(id, DAY_MASK[day], lineCode, trips)
        })
        : schedules.value

      const isBekasiInterliningStation = operator.code === OPERATORS.KCI.code && CIKARANG_LOOP_LINE_INTERLINING_STATION_CODES.has(stationCode)
      const lineGroups: Map<string, { line: Line, boundForGroups: Map<string, GroupingSchedule[]> }> = new Map()

      for (const schedule of rows) {
        const line = getLineByOperator(operator.code, schedule.lineCode)
        if (!line) continue

        let lineGroup = lineGroups.get(line.lineCode)
        if (!lineGroup) {
          lineGroup = {
            line,
            boundForGroups: new Map()
          }
          lineGroups.set(line.lineCode, lineGroup)
        }

        let via: string | null = null

        if (isBekasiInterliningStation && schedule.boundFor === 'Kampung Bandan') {
          const trainNo = schedule.tripNumber ?? ''
          if (trainNo !== '') {
            if (trainNo.startsWith('6')) via = 'Pasar Senen'
            else via = 'Manggarai'
          }
        }

        const boundForKey = via ? `${schedule.boundFor}:${via}` : schedule.boundFor
        const boundForSchedules = lineGroup.boundForGroups.get(boundForKey)
        if (boundForSchedules) {
          boundForSchedules.push(schedule)
        } else {
          lineGroup.boundForGroups.set(boundForKey, [schedule])
        }
      }

      // Type the element as the union; a ternary narrows to an impossible type.
      const timetable: (LineGroupedTimetable[number] | CompactLineGroupedTimetable[number])[] = []

      /** Filter after grouping, or directions disappear with the window. */
      const inWindow = <T extends { estimatedDeparture: unknown }>(rows: T[]): T[] =>
        window ? filterByWindow(rows, window) : rows

      for (const { line, boundForGroups } of lineGroups.values()) {
        const entries: BoundForEntry[] = Array.from(boundForGroups.entries()).map(([key, schedules]) => {
          const [boundFor, via] = key.split(':')
          return { boundFor: boundFor!, via: via || null, schedules }
        })

        const groups = isKCI
          ? groupDirections({
              operator: operator.code,
              lineCode: line.lineCode,
              stationCode,
              topology: findTopology(operator.code, line.lineCode),
              entries,
              nameIndex,
              lineMembershipCount: membershipCount
            })
          : entries.map(syntheticGroup)

        /** Fields both wire formats share. */
        const groupShell = (group: typeof groups[number]) => ({
          key: group.key,
          label: group.label,
          platformCode: group.nextHopCode
            ? PLATFORM_CODES[`${stationID}:${line.lineCode}:${group.nextHopCode}`] ?? null
            : null
        })
        // Send a line key; /operators resolves it.
        const groupLine = lineKey(operator.code, line.lineCode)

        if (compactMode) {
          timetable.push({
            line: groupLine,
            timetable: groups.map(group => ({
              ...groupShell(group),
              destinations: group.destinations.map(destination => ({
                boundFor: destination.boundFor,
                via: destination.via,
                schedules: mapSchedule(inWindow(destination.schedules), true)
              }))
            }))
          })
        } else {
          timetable.push({
            line: groupLine,
            timetable: groups.map(group => ({
              ...groupShell(group),
              destinations: group.destinations.map(destination => ({
                boundFor: destination.boundFor,
                via: destination.via,
                schedules: mapSchedule(inWindow(destination.schedules) as Schedule[], false)
              }))
            }))
          })
        }
      }

      return timetable
    })
  }
)

app.get(
  '/:operator/:stationCode/timetable/:line',
  doc({
    summary: 'Jadwal stasiun untuk satu lin',
    description: 'Jadwal satu lin di satu stasiun. Sama seperti `/timetable`, bisa dipersempit pakai `from` dan `to`.',
    tag: 'Stasiun',
    data: v.array(ScheduleSchema),
    parameters: [operatorParam, stationCodeParam, pathParam('line', 'Kode lin yang mau difilter.', 'C'), dayParam, ...timeWindowParams],
    errors: {
      400: 'Format `from` atau `to` salah (`INVALID_TIME_RANGE`). Pakai `HH:MM` 24 jam.',
      404: 'Kode operator, stasiun, atau lin tidak ditemukan.'
    }
  }),
  c => flatTimetable(c, c.req.param('line'))
)

app.get(
  '/:operator/:stationCode/transfers',
  doc({
    summary: 'Transfer dari satu stasiun',
    description: 'Sambungan ke stasiun terdekat, termasuk yang beda operator, lengkap dengan jarak jalan kakinya. Transfer `INTERNAL` masih di dalam area berbayar, sedangkan `EXTERNAL` berarti kamu harus tap keluar dulu lalu tap masuk lagi.',
    tag: 'Stasiun',
    data: v.array(TransferSchema),
    parameters: [operatorParam, stationCodeParam],
    errors: { 404: 'Kode operator atau stasiun tidak ditemukan.' }
  }),
  async (c) => {
    const operatorCode = c.req.param('operator')
    const stationCode = c.req.param('stationCode')
    const operator = getOperatorByCode(operatorCode)
    if (!operator) {
      return c.json(UnknownOperator(operatorCode), 404)
    }

    const stationRepository = new StationRepository(c.env.DB)

    const kvKey = `transfers:${operator.code}-${stationCode}:${c.env.API_VERSION}`

    // Cache empty results too; most stations have none.
    return readThrough(c, kvKey, async () => {
      // Try the happy path first.
      const stationID = `${operator.code}-${stationCode}`
      const [
        checkStationResult,
        transfers
      ] = await Promise.allSettled([
        stationRepository.checkIfExists(stationID),
        stationRepository.getTransfersFromStationId(stationID)
      ])

      if (checkStationResult.status === 'rejected' || transfers.status === 'rejected') return c.json(Internal('DATABASE_ERROR', 'Can\'t connect to database, please try again later.'), 500)

      if (!checkStationResult.value.exists || checkStationResult.value.station === null) return c.json(UnknownStation(stationCode, operator.code), 404)

      return transfers.value
    })
  }
)

app.get(
  '/:operator/:stationCode/exits',
  doc({
    summary: 'Pintu keluar satu stasiun',
    description: 'Daftar pintu keluar atau gerbang stasiun, urut berdasarkan nama pintu. Datanya diisi bertahap per stasiun, jadi array kosong artinya belum dicatat, bukan berarti stasiunnya nggak punya pintu.',
    tag: 'Stasiun',
    data: v.array(StationExitSchema),
    parameters: [operatorParam, stationCodeParam],
    errors: { 404: 'Kode operator atau stasiun tidak ditemukan.' }
  }),
  async (c) => {
    const operatorCode = c.req.param('operator')
    const stationCode = c.req.param('stationCode')
    const operator = getOperatorByCode(operatorCode)
    if (!operator) {
      return c.json(UnknownOperator(operatorCode), 404)
    }

    const stationRepository = new StationRepository(c.env.DB)
    const exitRepository = new StationExitRepository(c.env.DB)

    const kvKey = `exits:${operator.code}-${stationCode}:${c.env.API_VERSION}`

    // Cache empty results too. Exits change only with a seed and an API_VERSION bump.
    return readThrough(c, kvKey, async () => {
      const stationID = `${operator.code}-${stationCode}`
      const [checkStationResult, exits] = await Promise.allSettled([
        stationRepository.checkIfExists(stationID),
        exitRepository.getByStationId(stationID)
      ])

      if (checkStationResult.status === 'rejected' || exits.status === 'rejected') return c.json(Internal('DATABASE_ERROR', 'Can\'t connect to database, please try again later.'), 500)

      if (!checkStationResult.value.exists || checkStationResult.value.station === null) return c.json(UnknownStation(stationCode, operator.code), 404)

      return exits.value
    })
  }
)

// How often each line passes. Prefer the stop's value over the line's.
app.get(
  '/:operator/:stationCode/headway',
  doc({
    summary: 'Frekuensi kendaraan di satu stasiun',
    description: 'Rata-rata berapa lama sekali kendaraan tiap lin lewat stasiun ini. Ini BUKAN jadwal: nggak bisa dipakai buat tahu keberangkatan berikutnya jam berapa, cuma buat tahu kira-kira nunggunya berapa lama.\n\nAngkanya ikut hari: sebagian koridor lebih jarang atau malah nggak jalan pas akhir pekan. Defaultnya hari ini di Jakarta, atau tentukan sendiri lewat `day`. Lin yang nggak jalan di hari yang diminta `headwayS`-nya `null` dan `days`-nya berisi hari-hari lin itu jalan.',
    tag: 'Stasiun',
    data: v.array(HeadwayRowSchema),
    parameters: [
      operatorParam,
      stationCodeParam,
      dayParam,
      hourParam
    ],
    errors: { 404: 'Kode operator atau stasiun tidak ditemukan.' }
  }),
  async (c) => {
    const operatorCode = c.req.param('operator')
    const stationCode = c.req.param('stationCode')
    const operator = getOperatorByCode(operatorCode)
    if (!operator) {
      return c.json(UnknownOperator(operatorCode), 404)
    }

    // The requested day, else today.
    const day = requestedDay(c.req.query('day'), operator.code)
    const hour = requestedHour(c.req.query('hour'))
    const stationID = `${operator.code}-${stationCode}`

    const kvRepository = new KVRepository(c.env.KV)
    const stationRepository = new StationRepository(c.env.DB)

    // Resolve a cached row for the hour. Keep only schedule numbers in the cache.
    const enabled = observedHeadwaysEnabledFor(c.req.raw)
    const resolve = (entries: CachedHeadwayRow[]): HeadwayRow[] => entries.map(({ row, kind, lineCode, dir }) => {
      const { headwayS, basis } = resolveHeadway({
        nominalS: row.headwayS, kind, lineCode, stationId: stationID, dir, day, hour, enabled,
        // Tells TJ lines without topology from rail lines.
        tj: row.line.startsWith('TJ:')
      })
      // No `basis` means the schedule as is.
      if (basis === 'SCHEDULE') return row
      return { ...row, headwayS, basis, scheduledS: row.headwayS }
    })

    // Key on the day, not the hour.
    const kvKey = `headway2:${operator.code}-${stationCode}:${day}:${c.env.API_VERSION}`
    const cached = await kvRepository.get<CachedHeadwayRow[]>(kvKey)
    if (cached) return c.json(Ok(resolve(cached)), 200)

    const station = await stationRepository.getById(stationID)
    if (station === null) {
      return c.json(UnknownStation(stationCode, operator.code), 404)
    }

    /**
     * The day's figure, else the weekday's. An override never stands in for a stop without a
     * weekday value.
     */
    const headwayOn = (
      table: Record<string, number>,
      key: string,
      days: readonly ServiceDayName[]
    ): number | undefined => {
      const override = DAY_HEADWAYS_S[`${day}:${key}`]
      const base = table[key]
      // Weekend-only lines have no weekday value, so the override is the measurement.
      if (base === undefined) return days.includes('WD') ? undefined : override
      return override ?? base
    }

    /** Absent from the mask means every day. */
    const daysOf = (lineCode: string): readonly ServiceDayName[] => {
      const mask = LINE_DAY_MASK[lineCode]
      if (mask === undefined) return DAY_ORDER
      return DAY_ORDER.filter((_, i) => (mask & (1 << (DAY_ORDER.length - 1 - i))) !== 0)
    }
    /** Terminus names, looked up only when a split applies. */
    const splitLines = station.lines.filter((key) => {
      const lineCode = lineCodeOf(key)
      return DIRECTIONAL_HEADWAYS_S[`${lineCode}@${station.id}@F`] !== undefined
        || DIRECTIONAL_HEADWAYS_S[`${lineCode}@${station.id}@R`] !== undefined
    })
    const terminusName = new Map<string, string>()
    if (splitLines.length > 0) {
      const ids = new Set<string>()
      for (const key of splitLines) {
        const t = LINE_TERMINI[lineCodeOf(key)]
        if (t) {
          ids.add(t.F)
          ids.add(t.R)
        }
      }
      for (const s of await stationRepository.getByIds([...ids])) terminusName.set(s.id, s.name)
    }

    /** Operating hours, TJ only; rail windows are inferred. No entry means unknown, so send nothing. */
    const hhmm = (s: number) =>
      `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`
    const serviceHoursOf = (key: string, lineCode: string): Pick<HeadwayRow, 'serviceHours'> => {
      if (!key.startsWith('TJ:')) return {}
      const byDay = SERVICE_HOURS[lineCode]
      const window = byDay?.[day] ?? byDay?.ALL
      if (!window) return {}
      const [startS, endS] = window
      if (startS === 0 && endS >= DAY_S - 60) return { serviceHours: { allDay: true } }
      return { serviceHours: { start: hhmm(startS), end: hhmm(endS) } }
    }

    const entries: CachedHeadwayRow[] = []
    for (const key of station.lines) {
      const lineCode = lineCodeOf(key)
      const days = daysOf(lineCode)

      // Omit `days` for lines that run all week. `weekendOnly` is the old form, kept for older callers.
      const dayFields = {
        ...(days.length === DAY_ORDER.length
          ? {}
          : { days: [...days], ...(days.includes('WD') ? {} : { weekendOnly: true as const }) }),
        ...serviceHoursOf(key, lineCode)
      }

      /** Two entries when directions differ, one when the line passes one way. */
      const directional = (['F', 'R'] as const)
        .map(dir => ({ dir, headwayS: headwayOn(DIRECTIONAL_HEADWAYS_S, `${lineCode}@${station.id}@${dir}`, days) }))
        .filter((entry): entry is { dir: 'F' | 'R', headwayS: number } => entry.headwayS !== undefined)
      if (directional.length > 0) {
        const termini = LINE_TERMINI[lineCode]
        for (const { dir, headwayS } of directional) {
          const boundFor = termini ? terminusName.get(termini[dir]) : undefined
          entries.push({
            kind: 'dir',
            dir,
            lineCode,
            row: { line: key, headwayS, source: 'STOP', ...dayFields, ...(boundFor ? { boundFor } : {}) }
          })
        }
        continue
      }

      const perStop = headwayOn(STOP_HEADWAYS_S, `${lineCode}@${station.id}`, days)
      if (perStop !== undefined) {
        entries.push({ kind: 'stop', lineCode, row: { line: key, headwayS: perStop, source: 'STOP', ...dayFields } })
        continue
      }
      const perLine = headwayOn(HEADWAYS_S, lineCode, days)
      // Send `null` for a line not running that day. Omit lines without any headway.
      if (perLine !== undefined) entries.push({ kind: 'line', lineCode, row: { line: key, headwayS: perLine, source: 'LINE', ...dayFields } })
      else if (!days.includes(day)) entries.push({ kind: 'line', lineCode, row: { line: key, headwayS: null, source: 'LINE', ...dayFields } })
    }

    // Cache empty results too.
    c.executionCtx.waitUntil(kvRepository.set(kvKey, entries))

    return c.json(Ok(resolve(entries)), 200)
  }
)

// Forecast crowding by hour. Unknown stations are 404; stations without an estimate get 24 nulls.
app.get(
  '/:operator/:stationCode/density',
  doc({
    summary: 'Perkiraan kepadatan stasiun per jam',
    description: 'Seberapa padat stasiun ini BIASANYA di tiap jam, buat hari yang diminta. Ini perkiraan dari jadwal kereta, data penumpang yang dipublikasikan operator, dan pola jam sibuk. BUKAN pantauan live, jadi bisa meleset pas ada kejadian khusus.\n\nSkalanya 0 lengang, 1 ramai, 2 padat, 3 sangat padat. Tiap jam dikasih rentang `min` sampai `max` karena modelnya nggak bisa yakin persis: stasiun yang data penumpangnya dipublikasikan rentangnya lebih sempit daripada yang cuma diperkirakan.\n\nSementara cuma stasiun kereta (KCI, MRT, LRT Jakarta, LRT Jabodebek). Halte TransJakarta dapat `null` semua.',
    tag: 'Stasiun',
    data: StationDensitySchema,
    parameters: [
      operatorParam,
      stationCodeParam,
      dayParam
    ],
    errors: { 404: 'Kode operator atau stasiun tidak ditemukan.' }
  }),
  async (c) => {
    const operatorCode = c.req.param('operator')
    const stationCode = c.req.param('stationCode')
    const operator = getOperatorByCode(operatorCode)
    if (!operator) {
      return c.json(NotFound('UNKNOWN_OPERATOR', `Unknown Operator Code: ${operatorCode}`), 404)
    }

    const day = requestedDay(c.req.query('day'), operator.code)
    const stationID = `${operator.code}-${stationCode}`
    const station = await new StationRepository(c.env.DB).getById(stationID)
    if (station === null) {
      return c.json(NotFound('UNKNOWN_STATION', `Unknown Station Code ${stationCode} in Operator ${operator.code}`), 404)
    }

    // 24 digits each, '-' for no estimate.
    const levels = DENSITY_LEVELS[stationID]?.[day]
    const rangeAt = (hour: number): DensityRange | null => {
      const min = levels?.min[hour]
      const max = levels?.max[hour]
      if (min === undefined || max === undefined || min === '-' || max === '-') return null
      return { min: Number(min), max: Number(max) }
    }
    const body: StationDensity = {
      day,
      hours: Array.from({ length: 24 }, (_, hour) => ({ hour, level: rangeAt(hour) }))
    }
    return c.json(Ok(body), 200)
  }
)

export default app
