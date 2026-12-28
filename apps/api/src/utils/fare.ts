import { CUTI_BERSAMA, CUTI_BERSAMA_WEEKEND_OPERATORS, DEPARTURE_SLOT_MINUTES, FARE_PROMOS, FareContext, FarePromo, HOLIDAYS, Operator, OPERATORS, SURCHARGED_CORRIDORS, SurchargedCorridor } from '@commute/constants'
import { getAirportFare } from 'operators/kci/airportFares'
import { APT_CGK_LINE } from 'operators/kci/lines'
import { getLRTJBDBFare } from 'operators/lrtjbdb/fares'
import { getMRTJFare } from 'operators/mrtj/fares'
import { tjTariffOn, type TJTariff } from 'operators/tj/fares'
import type { RouteLeg } from '@commute/tsundere'

/** Tariffs per operator, in rupiah and metres. Checked 2026-07-06; LRT Jabodebek 2026-10-09. */
export const KCI_BASE_FARE = 3000
export const LRTJBDB_FARE_CAP_PEAK = 20000
export const LRTJBDB_FARE_CAP_OFFPEAK = 10000
/** JakLingko integrated fare: a base plus a rate per km, capped (Kepgub 733/2022). Applied in summarizeFares. */
export const JAKLINGKO_BASE_FARE = 2500
export const JAKLINGKO_FARE_PER_KM = 250
export const JAKLINGKO_JOURNEY_CAP = 10000

export interface FareSegmentInput {
  operator: Operator
  lineCode: string
  distanceM: number
  fromStationCode: string
  toStationCode: string
}

/** Peak is weekdays 06:00–08:59 and 16:00–19:59 WIB, holidays excepted. */
export type FareTimeBucket = 'peak' | 'offpeak'

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000

/** Shift a date so its UTC getters read Jakarta time. Use this rather than redo the shift. */
export function wib(date: Date): Date {
  return new Date(date.getTime() + WIB_OFFSET_MS)
}

export function fareTimeBucket(date: Date): FareTimeBucket {
  // serviceDay counts holidays as SUN.
  if (serviceDay(date, OPERATORS.LRTJBDB.code) !== 'WD') return 'offpeak'
  const hour = wib(date).getUTCHours()
  const isPeak = (hour >= 6 && hour < 9) || (hour >= 16 && hour < 20)
  return isPeak ? 'peak' : 'offpeak'
}

const wibDate = (date: Date) => wib(date).toISOString().slice(0, 10)

/** The TransJakarta tariff at a moment. */
export function tjTariffAt(date: Date): TJTariff {
  return tjTariffOn(wibDate(date))
}

/** The promo a rider gets on this ride, if any. KCI's promos leave out the airport train. */
export function farePromoFor({ operator, lineCode }: Pick<FareSegmentInput, 'operator' | 'lineCode'>, context: FareContext): FarePromo | undefined {
  if (operator === OPERATORS.KCI.code && lineCode === APT_CGK_LINE.lineCode) return undefined
  const date = wibDate(context.departureAt)
  return FARE_PROMOS.find(promo => promo.dates.includes(date)
    && promo.operators.has(operator)
    && (promo.qrisTap || context.paymentMethod !== 'QRIS_TAP'))
}

/** What prices depend on beyond the day type, for cache keys. Null on the oldest tariff. */
export function fareRulesKey(date: Date): string | null {
  const day = wibDate(date)
  return FARE_PROMOS.some(promo => promo.dates.includes(day)) ? `promo-${day}` : tjTariffOn(day).from
}

/** Departure time floored to a 20-minute slot, e.g. `0840`, for cache keys. Fares use `fareTimeBucket`. */
export function departureSlot(date: Date): string {
  const local = wib(date)
  const minuteOfDay = local.getUTCHours() * 60 + local.getUTCMinutes()
  const slotStart = Math.floor(minuteOfDay / DEPARTURE_SLOT_MINUTES) * DEPARTURE_SLOT_MINUTES
  const hours = Math.floor(slotStart / 60)
  const minutes = slotStart % 60
  return `${String(hours).padStart(2, '0')}${String(minutes).padStart(2, '0')}`
}

/** Day type in Jakarta time, holidays as SUN. Pass `operator` when known: cuti bersama differs. */
export function serviceDay(date: Date, operator?: Operator): 'WD' | 'SAT' | 'SUN' {
  const local = wib(date)
  const iso = local.toISOString().slice(0, 10)
  if (HOLIDAYS.has(iso)) return 'SUN'
  if (operator && CUTI_BERSAMA_WEEKEND_OPERATORS.has(operator) && CUTI_BERSAMA.has(iso)) return 'SUN'
  const day = local.getUTCDay()
  if (day === 0) return 'SUN'
  if (day === 6) return 'SAT'
  return 'WD'
}

/** A weekday when operators disagree on the timetable. */
export function isCutiBersama(date: Date): boolean {
  return serviceDay(date) === 'WD' && CUTI_BERSAMA.has(wib(date).toISOString().slice(0, 10))
}

/** A moment as Jakarta ISO time, e.g. `2026-09-06T05:00:00+07:00`. */
export function wibIsoString(date: Date): string {
  // Exact: the shifted UTC fields are Jakarta's clock.
  return `${wib(date).toISOString().slice(0, 19)}+07:00`
}

/** Seconds since Jakarta midnight. */
export function secondsSinceLocalMidnight(date: Date): number {
  const local = wib(date)
  return local.getUTCHours() * 3600 + local.getUTCMinutes() * 60 + local.getUTCSeconds()
}

/**
 * The instant `secondsS` after `on`'s Jakarta midnight. Never take a modulus first; past 86400
 * means the next day.
 */
export function atSecondsOfDay(on: Date, secondsS: number): Date {
  const local = wib(on)
  const midnightUTC = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())
  // Undo the WIB shift.
  return new Date(midnightUTC + secondsS * 1000 - WIB_OFFSET_MS)
}

export function calculateSegmentFare(segment: FareSegmentInput, context: FareContext): number | null {
  const fare = normalSegmentFare(segment, context)
  return fare === null ? null : farePromoFor(segment, context)?.fare ?? fare
}

function normalSegmentFare(segment: FareSegmentInput, context: FareContext): number | null {
  const { operator, distanceM } = segment
  switch (operator) {
    case OPERATORS.KCI.code:
      if (segment.lineCode === APT_CGK_LINE.lineCode) {
        return getAirportFare(segment.fromStationCode, segment.toStationCode)
      }
      return KCI_BASE_FARE + Math.max(0, Math.ceil((distanceM - 25000) / 10000)) * 1000
    case OPERATORS.LRTJ.code:
      return 5000
    case OPERATORS.LRTJBDB.code: {
      const cap = fareTimeBucket(context.departureAt) === 'peak'
        ? LRTJBDB_FARE_CAP_PEAK
        : LRTJBDB_FARE_CAP_OFFPEAK
      const fare = getLRTJBDBFare(segment.fromStationCode, segment.toStationCode)
      return fare == null ? null : Math.min(cap, fare)
    }
    case OPERATORS.MRTJ.code:
      return getMRTJFare(segment.fromStationCode, segment.toStationCode)
    case OPERATORS.TJ.code:
      return tjTariffAt(context.departureAt).fare
    // Free, so 0. The null default would leave the whole journey unpriced.
    case OPERATORS.APCGK.code:
      return 0
    default:
      return null
  }
}

/** Sort the pair; transfers work both ways. */
const corridorKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`)
const CORRIDOR_BY_KEY = new Map<string, SurchargedCorridor>(
  SURCHARGED_CORRIDORS.map(c => [corridorKey(c.stationIds[0], c.stationIds[1]), c])
)

/** The legs next to a transfer, to tell a passerby from a train rider. */
export interface TransferNeighbors {
  prev?: RouteLeg | null
  next?: RouteLeg | null
}

/**
 * Fare of a transfer: null, or a surcharge for walking through paid gates. Riders arriving or
 * leaving by `throughOperator` don't pay it.
 */
export function calculateTransferFare(
  fromStationId: string,
  toStationId: string,
  context: FareContext,
  neighbors?: TransferNeighbors
): { fare: number, corridor: SurchargedCorridor } | null {
  const corridor = CORRIDOR_BY_KEY.get(corridorKey(fromStationId, toStationId))
  if (!corridor) return null

  // The neighbour on the gated side.
  const atGate = fromStationId === corridor.gatedStationId
    ? neighbors?.prev
    : toStationId === corridor.gatedStationId
      ? neighbors?.next
      : null
  if (atGate && atGate.type === 'RIDE' && atGate.operator === corridor.throughOperator) {
    return null // already inside the gates
  }

  const fare = context.paymentMethod === 'QRIS_TAP' ? corridor.fullFare : corridor.discountedFare
  return { fare, corridor }
}

/**
 * How to show a paid corridor and its free walk: one MERGE_ANCHOR row, the other ABSORBED.
 * Undefined for ordinary legs.
 */
export type CorridorMerge =
  | { kind: 'MERGE_ANCHOR', fromStationId: string, toStationId: string, distanceM: number, fare: number, corridor: SurchargedCorridor }
  | { kind: 'ABSORBED' }

export function resolveCorridorMerges(legs: RouteLeg[], context: FareContext): Map<number, CorridorMerge> {
  const merges = new Map<number, CorridorMerge>()
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i]
    if (!leg || leg.type !== 'TRANSFER') continue
    const surcharge = calculateTransferFare(leg.fromStationId, leg.toStationId, context, {
      prev: legs[i - 1],
      next: legs[i + 1]
    })
    if (!surcharge) continue // no fee, no merge

    const corridor = surcharge.corridor
    // The free walk is on the other side of the gated station.
    const gatedIsTo = leg.toStationId === corridor.gatedStationId
    const neighborIdx = gatedIsTo ? i + 1 : i - 1
    const neighbor = legs[neighborIdx]
    const chained = neighbor
      && neighbor.type === 'TRANSFER'
      && !calculateTransferFare(neighbor.fromStationId, neighbor.toStationId, context)
      && (gatedIsTo
        ? neighbor.fromStationId === corridor.gatedStationId
        : neighbor.toStationId === corridor.gatedStationId)

    if (chained) {
      // Span the outer ends, in journey order.
      const corridorOuter = gatedIsTo ? leg.fromStationId : leg.toStationId
      const walkOuter = gatedIsTo ? neighbor.toStationId : neighbor.fromStationId
      const [fromStationId, toStationId] = gatedIsTo
        ? [corridorOuter, walkOuter] // corridor, then walk
        : [walkOuter, corridorOuter] // walk, then corridor
      merges.set(i, {
        kind: 'MERGE_ANCHOR',
        fromStationId,
        toStationId,
        distanceM: leg.distanceM + neighbor.distanceM + (corridor.internalWalkM ?? 0),
        fare: surcharge.fare,
        corridor
      })
      merges.set(neighborIdx, { kind: 'ABSORBED' })
    }
  }
  return merges
}
