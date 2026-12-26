import { ColumnType, Insertable, Selectable, Updateable } from 'kysely'
import type { Line } from 'models/line'

/** Days a board runs: WD 4, SAT 2, SUN 1. */
export const DAY_MASK = { WD: 0b100, SAT: 0b010, SUN: 0b001 } as const
export const DAY_MASK_ALL = DAY_MASK.WD | DAY_MASK.SAT | DAY_MASK.SUN
export const DAY_MASK_WEEKEND = DAY_MASK.SAT | DAY_MASK.SUN
/** Router only, never stored: trips running on cuti bersama. */
export const DAY_MASK_CUTI_BERSAMA = 0b1000

export interface ScheduleSchema {
  id: string
  stationId: string
  tripNumber: string | null
  estimatedDeparture: ColumnType<Date, string | Date, string | Date>
  estimatedArrival: ColumnType<Date, string | Date, string | Date>
  boundFor: string
  lineCode: string
  /** See DAY_MASK. */
  dayMask: ColumnType<number, number | undefined, number>
  createdAt: ColumnType<Date, string | undefined, never>
  updatedAt: ColumnType<Date, string | undefined, string | undefined>
}

export type Schedule = Selectable<ScheduleSchema>
export type NewSchedule = Insertable<ScheduleSchema>
export type UpdatingSchedule = Updateable<ScheduleSchema>

/** The fields grouped timetables read. */
export type GroupingSchedule = Pick<
  Schedule,
  'id' | 'lineCode' | 'boundFor' | 'estimatedDeparture' | 'tripNumber'
>

/** A departure as the API returns it. */
export interface PublicSchedule {
  tripNumber: string | null
  estimatedDeparture: string
  boundFor: string
  lineCode: string
}

export interface ScheduleWithLineInfo extends Schedule {
  line: Line | null
}

/** One terminus within a direction group. */
export interface TimetableDestination {
  boundFor: string
  via: string | null
  schedules: PublicSchedule[]
}

/** Departures leaving one way, farthest terminus first. */
export interface TimetableDirectionGroup {
  key: string
  label: string[]
  platformCode: string | null
  destinations: TimetableDestination[]
}

export interface LineTimetable {
  /** E.g. `KCI:C`. */
  line: string
  timetable: TimetableDirectionGroup[]
}

export type LineGroupedTimetable = LineTimetable[]

/** [tripNumber, minutes since Jakarta midnight]. Trip numbers are KCI only. */
export type CompactSchedule = [tripNumber: string | null, minute: number]

export type CompactTimetableDestination = Omit<TimetableDestination, 'schedules'> & {
  schedules: CompactSchedule[]
}

export type CompactTimetableDirectionGroup = Omit<TimetableDirectionGroup, 'destinations'> & {
  destinations: CompactTimetableDestination[]
}

export type CompactLineTimetable = Omit<LineTimetable, 'timetable'> & {
  timetable: CompactTimetableDirectionGroup[]
}

export type CompactLineGroupedTimetable = CompactLineTimetable[]
