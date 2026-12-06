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
import { SERVICE_HOURS } from 'db/data/service-hours'
import { memoize } from 'utils/memo'
import { lineCodeOf, lineKey } from 'utils/ids'
import { DENSITY_LEVELS } from 'db/data/density'

/*
 * The three day buckets, high bit first, matching how LINE_DAY_MASK is packed
 * in the generated headways file: WD (Mon-Fri), SAT, SUN.
 */
const DAY_ORDER = ['WD', 'SAT', 'SUN'] as const
type ServiceDayName = (typeof DAY_ORDER)[number]

/*
 * Which day a request is about: `?day=` when given, otherwise today in Jakarta.
 *
 * Resolved server-side on purpose. The caller's clock may be in any timezone,
 * and a departure board is a fact about Jakarta rather than about the reader.
 */
function requestedDay(raw: string | undefined): ServiceDayName {
  const upper = raw?.toUpperCase()
  return upper === 'WD' || upper === 'SAT' || upper === 'SUN' ? upper : serviceDay(new Date())
}

/*
 * Whole hours of the Jakarta clock. `?hour=` for an explicit one, otherwise the
 * hour it is now, the same default as `day`. Anything that is not an integer
 * 0-23 falls back to now rather than erroring, like every other query param here.
 */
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

/**
 * A headway row as it sits in KV: the schedule number plus what is needed to
 * resolve it for an hour at request time. Hour is deliberately NOT in the key,
 * so this stays one entry per (station, day) however many hours are asked for.
 */
interface CachedHeadwayRow {
  row: HeadwayRow
  kind: RowKind
  lineCode: string
  dir?: Direction
}

const dayParam = queryParam(
  'day',
  'Hari yang mau dilihat: `WD` (Senin-Jumat), `SAT`, atau `SUN`. Hari libur nasional ikut jadwal `SUN`. Default-nya hari ini waktu Jakarta.',
  'SAT'
)

const app = new Hono<{ Bindings: Bindings }>()

// Direction derivation inputs are stable per isolate (fares.ts cachedGraph
// pattern): membership counts are pure TOPOLOGY, the name index needs one D1
// query per operator per isolate.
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

/*
 * The flat departures list, optionally narrowed to one line. `/timetable` and
 * `/timetable/:line` are the same query; they differ in the key segment, in
 * which existence check runs, and in whether the station's `timetableSynced`
 * flag is consulted (a line-scoped request answers from its own station-line
 * row instead).
 */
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

  const day = requestedDay(c.req.query('day'))

  const stationRepository = new StationRepository(c.env.DB)
  const stationID = `${operator.code}-${stationCode}`

  /*
   * The window and the day are both part of the key. Caching a filtered body
   * under the plain key would serve a morning-only timetable to the next
   * caller who asked for the whole day, and a weekday board to a caller
   * asking about Saturday.
   */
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

    const day = requestedDay(c.req.query('day'))

    const kvKey = `timetable:${operator.code}-${stationCode}:${day}:grouped:${compactMode ? 'compact' : 'full'}:${windowCacheKey(window)}:${c.env.API_VERSION}`

    return readThrough(c, kvKey, async () => {
      // optimistic check, fails slower but faster happy path
      const stationID = `${operator.code}-${stationCode}`
      const [
        checkStationResult,
        schedules
      ] = await Promise.allSettled([
        stationRepository.checkIfExists(stationID),
        // Compact mode only needs the grouping/compact columns; full mode embeds
        // whole Schedule rows in the response, so keep selectAll there.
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

      // Direction derivation is KCI-only (per-line topology walks). Other
      // operators keep one group per boundFor — same shape, unchanged rendering.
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

      /*
       * One array typed as the union of both shapes. Declaring it via a ternary
       * gave `A[] | B[]`, which TypeScript narrows to `A[] & B[]` at the push —
       * an impossible intersection. The element union is what we actually mean:
       * every entry is one shape or the other, chosen by compactMode.
       */
      const timetable: (LineGroupedTimetable[number] | CompactLineGroupedTimetable[number])[] = []

      /*
       * Applied per destination, after grouping.
       *
       * Grouping runs over the full day on purpose: directions and platforms are
       * derived by walking topology across all of a line's departures, so
       * narrowing the input first would make a board's shape depend on the
       * window — a rider asking for 06:00–09:00 could lose a direction entirely
       * because its only trips fall outside. Filtering here keeps the board's
       * structure stable and empties the departure lists instead.
       */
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

        // Shared per-group fields; only `schedules` differs between the two
        // wire formats, so the split happens once at the destination level.
        const groupShell = (group: typeof groups[number]) => ({
          key: group.key,
          label: group.label,
          platformCode: group.nextHopCode
            ? PLATFORM_CODES[`${stationID}:${line.lineCode}:${group.nextHopCode}`] ?? null
            : null
        })
        // A line key rather than its denormalised name/colour: the same
        // dictionary from /operators resolves it, as everywhere else.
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

    // Caches the result even when it's empty (the default). A station having no
    // transfers is a stable topological fact, so re-running both D1 queries on
    // every request is wasted work; without caching, no-transfer stations never
    // get a KV hit.
    return readThrough(c, kvKey, async () => {
      // optimistic check, fails slower but faster happy path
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

    // Cached even when empty: most stations have no exits recorded yet, and the
    // set only changes with a seed, which ships alongside an API_VERSION bump.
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

/*
 * How often a vehicle passes, per line serving this station.
 *
 * Deliberately NOT a timetable. TransJakarta publishes none at all, and the rail
 * operators only publish per-station boards, so "when is the next one" stays
 * unanswerable — but "how long do you usually wait" is derivable for both, and
 * that is what a rider standing on a platform actually wants to know.
 *
 * Both maps are module constants (generated by generateHeadways.ts), so the only
 * round trip here is the station lookup that also gives us the 404 and the line
 * list. A per-stop value beats the line-level one wherever it exists: a TJ
 * corridor's short-turn variants serve only its inner haltes, and rail
 * departures thin out toward a terminus.
 */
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

    /*
     * Which day the rider is asking about. `?day=` for an explicit one,
     * otherwise today in Jakarta — so the halte page shows what is running now
     * without the caller having to say so.
     */
    const day = requestedDay(c.req.query('day'))
    const hour = requestedHour(c.req.query('hour'))
    const stationID = `${operator.code}-${stationCode}`

    const kvRepository = new KVRepository(c.env.KV)
    const stationRepository = new StationRepository(c.env.DB)

    /*
     * What a cached row becomes for the asked hour: the observed value where the
     * model has one for exactly this row, else the schedule value scaled to the
     * hour, else the schedule value as it was (utils/observedHeadways.ts). The
     * schedule number stays alongside as `scheduledS` so a client can show both.
     *
     * Applied on a cache hit and on a miss alike, and never before the write
     * below: the entry holds the schedule numbers, so one entry serves every
     * hour and the kill switch takes effect without a purge.
     */
    const enabled = observedHeadwaysEnabledFor(c.req.raw)
    const resolve = (entries: CachedHeadwayRow[]): HeadwayRow[] => entries.map(({ row, kind, lineCode, dir }) => {
      const { headwayS, basis } = resolveHeadway({
        nominalS: row.headwayS, kind, lineCode, stationId: stationID, dir, day, hour, enabled,
        // `OPERATOR:CODE`. Lets integration and feeder lines that never route
        // take the scale fallback, which the bare line code cannot tell apart
        // from a rail line.
        tj: row.line.startsWith('TJ:')
      })
      // Unchanged schedule number (rail, a line that does not run, the kill
      // switch off): the row is exactly what it was before observed values
      // existed, so `basis` absent always means "the schedule, as is".
      if (basis === 'SCHEDULE') return row
      return { ...row, headwayS, basis, scheduledS: row.headwayS }
    })

    // The day is part of the key: frequencies differ by day, and some corridors
    // do not run at all, so a Saturday body served from a Tuesday key would show
    // a weekday-only line as though it were running. The hour is not: see above.
    // `headway2` because the cached shape carries what resolve() needs.
    const kvKey = `headway2:${operator.code}-${stationCode}:${day}:${c.env.API_VERSION}`
    const cached = await kvRepository.get<CachedHeadwayRow[]>(kvKey)
    if (cached) return c.json(Ok(resolve(cached)), 200)

    const station = await stationRepository.getById(stationID)
    if (station === null) {
      return c.json(UnknownStation(stationCode, operator.code), 404)
    }

    /*
     * Headway for a (line, key) on this day: the day's own figure where one
     * exists, otherwise the weekday number.
     *
     * DAY_HEADWAYS_S is sparse — only the pairs that genuinely differ — so the
     * fallback is the common path rather than an error case.
     *
     * The base lookup gates the override deliberately. A day delta can exist at
     * a granularity the weekday table has no entry for — `SUN:4@TJ-H00181P` is
     * real while `4@TJ-H00181P` is not, because corridor 4 only reaches that
     * halte on Sundays — and returning it unguarded would report a per-stop
     * figure for a stop that was never measured on a weekday, breaking the
     * `source: 'STOP' | 'LINE'` distinction the whole table rests on. An
     * override refines a measurement; it does not create one.
     */
    const headwayOn = (
      table: Record<string, number>,
      key: string,
      days: readonly ServiceDayName[]
    ): number | undefined => {
      const override = DAY_HEADWAYS_S[`${day}:${key}`]
      const base = table[key]
      /*
       * A line that does not run on weekdays has no base value anywhere — the
       * weekday tables are simply empty for it — so its only real figure IS the
       * override. Accepting it there is not promotion, it is the measurement.
       */
      if (base === undefined) return days.includes('WD') ? undefined : override
      return override ?? base
    }

    // Days a line runs. Absent from the mask means every day.
    const daysOf = (lineCode: string): readonly ServiceDayName[] => {
      const mask = LINE_DAY_MASK[lineCode]
      if (mask === undefined) return DAY_ORDER
      return DAY_ORDER.filter((_, i) => (mask & (1 << (DAY_ORDER.length - 1 - i))) !== 0)
    }
    /*
     * Terminus names for any line whose two directions differ here. Resolved from
     * the stations table rather than baked into the generated data, so renaming a
     * station does not need a regeneration — one extra query, and only when a
     * split actually applies at this station.
     */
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

    /*
     * The corridor's operating hours on this day, as the planner reads them:
     * the day's own window, else the every-day one.
     *
     * TJ only. Its spans are exact, from GTFS frequencies.txt; rail windows are
     * inferred from the timetable, which the rail station page already shows in
     * full. Keyed by bare line code, which is safe while no TJ corridor shares a
     * code with a rail line. A line with no entry gets no field: that means
     * unknown, and saying "24 jam" for it would be a guess.
     */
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

      /*
       * What a row says about the days it runs.
       *
       * `days` is omitted for a line that runs all week, which is most of them.
       * `weekendOnly` is the old shape of this same fact and is still emitted
       * whenever the line skips weekdays, so existing callers keep working
       * until the web app has shipped against `days`.
       */
      const dayFields = {
        ...(days.length === DAY_ORDER.length
          ? {}
          : { days: [...days], ...(days.includes('WD') ? {} : { weekendOnly: true as const }) }),
        ...serviceHoursOf(key, lineCode)
      }

      /*
       * Directional rows, when the generated table has anything to say about this
       * (line, stop). Two entries mean the directions genuinely differ and the
       * rider — who has not chosen a destination yet — is shown both. ONE entry
       * means the corridor only passes here in that direction, so the single row
       * gets labelled rather than silently reporting a one-way frequency as if it
       * applied both ways.
       */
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
      /*
       * No value at either level. Two different cases, and only one of them is
       * a row: a line that does not run on the requested day at all still gets
       * a labelled row carrying `null`, so the page says "akhir pekan saja"
       * rather than dropping the corridor off the halte silently. A line we
       * simply derive no headway for (a feeder with no topology) is omitted.
       */
      if (perLine !== undefined) entries.push({ kind: 'line', lineCode, row: { line: key, headwayS: perLine, source: 'LINE', ...dayFields } })
      else if (!days.includes(day)) entries.push({ kind: 'line', lineCode, row: { line: key, headwayS: null, source: 'LINE', ...dayFields } })
    }

    // Cache an empty result too. A station with no headway data is a stable fact
    // about the operator, not a miss worth recomputing on every request — the
    // same reasoning the transfers handler above spells out.
    c.executionCtx.waitUntil(kvRepository.set(kvKey, entries))

    return c.json(Ok(resolve(entries)), 200)
  }
)

/*
 * Forecast crowding for one station, hour by hour, for one day type.
 *
 * Pure lookup into the generated DENSITY_LEVELS, so there is no KV entry: the
 * module is in memory and versioned with the deploy. The station lookup is only
 * there to tell an unknown code (404) from a known station we have no estimate
 * for (24 nulls). A TJ halte is the second case, not an error.
 */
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

    const day = requestedDay(c.req.query('day'))
    const stationID = `${operator.code}-${stationCode}`
    const station = await new StationRepository(c.env.DB).getById(stationID)
    if (station === null) {
      return c.json(NotFound('UNKNOWN_STATION', `Unknown Station Code ${stationCode} in Operator ${operator.code}`), 404)
    }

    // Two 24-character digit strings, '-' where there is no estimate.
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
