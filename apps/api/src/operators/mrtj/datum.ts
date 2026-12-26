import { MRTJ_STATIONS_BY_SLUG } from '@commute/constants'
import { DAY_MASK, DAY_MASK_WEEKEND, NewSchedule } from 'db/schemas/schedules'

// Parse the MRT Jakarta "datum" feed. "Start" fields run south to Lebak Bulus, "End" fields north
// to Bundaran HI.

export interface MRTJDatumSchedule {
  start?: string
  end?: string
  weekdaysStart?: string
  weekdaysEnd?: string
  weekendsStart?: string
  weekendsEnd?: string
}

export interface MRTJDatumRow {
  id: number
  name: string
  slug: string
  object?: {
    schedule?: MRTJDatumSchedule | unknown
  } | null
}

export interface TerminusNames {
  southbound: string
  northbound: string
}

export function isStationRow(row: MRTJDatumRow): boolean {
  const schedule = row.object?.schedule
  return typeof schedule === 'object' && schedule !== null && !Array.isArray(schedule)
}

/** Trim whitespace and the "Stasiun (MRT)" prefix. Keep the sponsor. */
export function cleanDisplayName(raw: string): string {
  return raw
    .trim()
    .replace(/^Stasiun\s+(MRT\s+)?/i, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parseDepartureTimes(raw: string | undefined): string[] {
  if (!raw) return []

  const times: string[] = []
  for (const token of raw.split(/;\s*/)) {
    const time = token.trim()
    const match = time.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (!match?.[1] || !match[2]) continue
    times.push(`${match[1].padStart(2, '0')}:${match[2]}:${match[3] ?? '00'}`)
  }

  return times
}

/** The termini's sponsored names. After a sponsor change, sync stations before timetables. */
export function resolveTerminusNames(stationRows: MRTJDatumRow[]): TerminusNames {
  const nameForCode = (code: string) => {
    const row = stationRows.find(row => MRTJ_STATIONS_BY_SLUG[row.slug]?.code === code)
    return row ? cleanDisplayName(row.name) : undefined
  }

  return {
    southbound: nameForCode('LBB') ?? 'Lebak Bulus',
    northbound: nameForCode('BHI') ?? 'Bundaran HI'
  }
}

/** South to north. Arrivals at a terminus aren't listed. */
const MRTJ_STATION_ORDER = ['LBB', 'FTM', 'CPR', 'HJN', 'BLA', 'BLM', 'SSM', 'SNY', 'IST', 'BNH', 'STB', 'DKA', 'BHI']

/** Wide enough to match a train at the next station, too narrow to reach the next train. */
const HOP_MIN_SECONDS = 60
const HOP_MAX_SECONDS = 420
const HOP_FALLBACK_SECONDS = 180
const MATCH_TOLERANCE_SECONDS = 75

interface SynthesizedTrip {
  originIndex: number
  stops: { code: string, time: string, seconds: number }[]
}

function toSeconds(time: string): number {
  const [hour, minute, second] = time.split(':').map(unit => Number.parseInt(unit))
  return (hour ?? 0) * 3600 + (minute ?? 0) * 60 + (second ?? 0)
}

/**
 * Join one direction's boards into trips by the usual hop time. Unmatched departures start a trip;
 * expired ones end it.
 */
function alignTrips(boards: { code: string, times: string[] }[]): SynthesizedTrip[] {
  const trips: SynthesizedTrip[] = []
  let active: SynthesizedTrip[] = []

  for (const [stationIndex, board] of boards.entries()) {
    const stops = board.times.map(time => ({ code: board.code, time, seconds: toSeconds(time) }))

    if (stationIndex === 0) {
      for (const stop of stops) {
        const trip: SynthesizedTrip = { originIndex: stationIndex, stops: [stop] }
        trips.push(trip)
        active.push(trip)
      }
      continue
    }

    const hopCandidates: number[] = []
    for (const trip of active) {
      const lastSeconds = trip.stops[trip.stops.length - 1]!.seconds
      const hop = stops
        .map(stop => stop.seconds - lastSeconds)
        .find(diff => diff >= HOP_MIN_SECONDS && diff <= HOP_MAX_SECONDS)
      if (hop !== undefined) hopCandidates.push(hop)
    }
    const sortedHops = hopCandidates.sort((a, b) => a - b)
    const nominalHop = sortedHops[Math.floor(sortedHops.length / 2)] ?? HOP_FALLBACK_SECONDS

    const nextActive: SynthesizedTrip[] = []
    let activeIndex = 0
    for (const stop of stops) {
      while (
        activeIndex < active.length
        && stop.seconds - active[activeIndex]!.stops[active[activeIndex]!.stops.length - 1]!.seconds > nominalHop + MATCH_TOLERANCE_SECONDS
      ) {
        activeIndex++
      }
      const candidate = active[activeIndex]
      const gap = candidate ? stop.seconds - candidate.stops[candidate.stops.length - 1]!.seconds : Number.NEGATIVE_INFINITY
      if (candidate && gap >= nominalHop - MATCH_TOLERANCE_SECONDS && gap <= nominalHop + MATCH_TOLERANCE_SECONDS) {
        candidate.stops.push(stop)
        nextActive.push(candidate)
        activeIndex++
      } else {
        const trip: SynthesizedTrip = { originIndex: stationIndex, stops: [stop] }
        trips.push(trip)
        nextActive.push(trip)
      }
    }
    active = nextActive
  }

  return trips
}

// Number trips across the network: north even from MRTJ-1000, south odd from MRTJ-1001. Keyed
// `${stationCode}:${direction}:${HH:MM:SS}`. Stable only for the same feed.
/** The only day types the feed has. */
export type MRTJDay = 'WEEKDAYS' | 'WEEKENDS'
type MRTJDepartureField = 'weekdaysStart' | 'weekdaysEnd' | 'weekendsStart' | 'weekendsEnd'

const DEPARTURE_FIELDS: Record<MRTJDay, { start: MRTJDepartureField, end: MRTJDepartureField }> = {
  WEEKDAYS: { start: 'weekdaysStart', end: 'weekdaysEnd' },
  WEEKENDS: { start: 'weekendsStart', end: 'weekendsEnd' }
}

export function synthesizeTripNumbers(
  stationRows: MRTJDatumRow[],
  day: MRTJDay = 'WEEKDAYS'
): Map<string, string> {
  const scheduleByCode = new Map<string, MRTJDatumSchedule>()
  for (const row of stationRows) {
    const entry = MRTJ_STATIONS_BY_SLUG[row.slug]
    if (entry && isStationRow(row)) {
      scheduleByCode.set(entry.code, row.object?.schedule as MRTJDatumSchedule)
    }
  }

  const fields = DEPARTURE_FIELDS[day]
  const boardsFor = (order: string[], field: MRTJDepartureField) => order
    .map(code => ({ code, times: parseDepartureTimes(scheduleByCode.get(code)?.[field]) }))
    .filter(board => board.times.length > 0)

  const directions = [
    { suffix: 'NORTHBOUND', firstNumber: 1000, boards: boardsFor(MRTJ_STATION_ORDER, fields.end) },
    { suffix: 'SOUTHBOUND', firstNumber: 1001, boards: boardsFor([...MRTJ_STATION_ORDER].reverse(), fields.start) }
  ]

  const tripNumbers = new Map<string, string>()
  for (const direction of directions) {
    const trips = alignTrips(direction.boards)
    trips.sort((a, b) => a.stops[0]!.seconds - b.stops[0]!.seconds || a.originIndex - b.originIndex)
    for (const [tripIndex, trip] of trips.entries()) {
      const tripNumber = `MRTJ-${direction.firstNumber + tripIndex * 2}`
      for (const stop of trip.stops) {
        tripNumbers.set(`${stop.code}:${direction.suffix}:${stop.time}`, tripNumber)
      }
    }
  }

  return tripNumbers
}

/** One station's board for one day type. Keep the day in the row id, or the boards overwrite each other. */
export function buildStationTimetable(
  row: MRTJDatumRow,
  stationId: string,
  terminusNames: TerminusNames,
  tripNumbers: Map<string, string>,
  day: MRTJDay = 'WEEKDAYS'
): NewSchedule[] {
  const schedule = isStationRow(row) ? row.object?.schedule as MRTJDatumSchedule : undefined
  if (!schedule) return []

  const stationCode = MRTJ_STATIONS_BY_SLUG[row.slug]?.code
  const timetable: NewSchedule[] = []
  const fields = DEPARTURE_FIELDS[day]

  const directions = [
    { times: parseDepartureTimes(schedule[fields.start]), suffix: 'SOUTHBOUND', boundFor: terminusNames.southbound },
    { times: parseDepartureTimes(schedule[fields.end]), suffix: 'NORTHBOUND', boundFor: terminusNames.northbound }
  ]

  for (const direction of directions) {
    for (const time of direction.times) {
      // Leave weekday ids unchanged, so existing rows match.
      const id = day === 'WEEKDAYS'
        ? `${stationId}-${time}-${direction.suffix}`
        : `${stationId}-WE-${time}-${direction.suffix}`
      timetable.push({
        id,
        stationId,
        tripNumber: tripNumbers.get(`${stationCode}:${direction.suffix}:${time}`) ?? id,
        estimatedDeparture: time,
        estimatedArrival: time,
        boundFor: direction.boundFor,
        lineCode: 'M',
        dayMask: day === 'WEEKDAYS' ? DAY_MASK.WD : DAY_MASK_WEEKEND
      })
    }
  }

  return timetable
}
