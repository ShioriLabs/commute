import { isSeparatelyGated, JAKLINGKO_OPERATORS, OPERATORS, type FareContext, type Operator } from '@commute/constants'
import { calculateSegmentFare, calculateTransferFare, farePromoFor, JAKLINGKO_BASE_FARE, JAKLINGKO_FARE_PER_KM, JAKLINGKO_JOURNEY_CAP, tjTariffAt } from 'utils/fare'
import type { RideLeg, RouteLeg } from '@commute/tsundere'

/**
 * One paid ride. A transfer is a tap-out unless `noTap`; a change to a separately gated line is one
 * even without a walk. Corridor surcharges go in `surchargedTransfers`.
 */
export interface FareSegment {
  operator: string
  fromStationId: string
  toStationId: string
  distanceM: number
  fare: number | null
  /** Why the fare isn't the normal one. */
  fareLabel?: string
}

export interface SurchargedTransfer {
  fromStationId: string
  toStationId: string
  fare: number
  label: string
}

export interface FareSummary {
  segments: FareSegment[]
  /** The segment each ride is paid in, null on walks. */
  legSegments: (number | null)[]
  surchargedTransfers: SurchargedTransfer[]
  totalFare: number | null
  totalDistanceM: number
  transferCount: number
}

const stationCode = (stationId: string) => stationId.split('-').slice(1).join('-')

/** Make TransJakarta taps after the first free, where the tariff does. */
function applyFreeTransfers(segments: FareSegment[], context: FareContext): FareSegment[] {
  if (!tjTariffAt(context.departureAt).freeTransfers) return segments
  const first = segments.findIndex(s => s.operator === OPERATORS.TJ.code)
  return segments.map((s, i) => s.operator === OPERATORS.TJ.code && i !== first ? { ...s, fare: 0 } : s)
}

/** The integrated fare over a distance. Rounding the km up is a guess; theirs isn't published. */
function integratedFare(distanceM: number): number {
  return Math.min(JAKLINGKO_BASE_FARE + JAKLINGKO_FARE_PER_KM * Math.ceil(distanceM / 1000), JAKLINGKO_JOURNEY_CAP)
}

const INTEGRATED_LABEL = 'Tarif integrasi'

/**
 * Charge each MRTJ/LRTJ/TJ tap-out the integrated fare so far, less what is already paid. A gate
 * can't refund, so a dear first ride stays paid. Never above the separate fares.
 */
function applyIntegratedAtGate(segments: FareSegment[], context: FareContext): FareSegment[] {
  if (!tjTariffAt(context.departureAt).integratedAtGate || context.paymentMethod === 'QRIS_TAP') return segments
  if (segments.some(s => s.fare === null)) return segments

  const operators = new Set<string>()
  let distanceM = 0
  let separate = 0
  let paid = 0
  return segments.map((s) => {
    if (!JAKLINGKO_OPERATORS.has(s.operator as Operator)) return s
    operators.add(s.operator)
    distanceM += s.distanceM
    separate += s.fare!
    const due = operators.size < 2 ? separate : Math.min(separate, integratedFare(distanceM))
    const fare = Math.max(0, due - paid)
    paid += fare
    return fare === s.fare ? s : { ...s, fare, fareLabel: INTEGRATED_LABEL }
  })
}

/** Before gates did it: the integrated fare as cashback, so only the total changes. */
function applyJakLingkoCashback(segments: FareSegment[], rawTotal: number, context: FareContext): number {
  if (context.paymentMethod !== 'JAKLINGKO' || tjTariffAt(context.departureAt).integratedAtGate) return rawTotal

  const participating = segments.filter(s => JAKLINGKO_OPERATORS.has(s.operator as Operator))
  const distinctParticipating = new Set(participating.map(s => s.operator)).size
  if (distinctParticipating < 2) return rawTotal // not a multimodal integrated journey

  const participatingTotal = participating.reduce((sum, s) => sum + (s.fare ?? 0), 0)
  const integrated = integratedFare(participating.reduce((sum, s) => sum + s.distanceM, 0))

  // Replace the integrated part only.
  return rawTotal - participatingTotal + Math.min(participatingTotal, integrated)
}

export function summarizeFares(legs: RouteLeg[], context: FareContext): FareSummary {
  const runs: RideLeg[][] = []
  const legSegments: (number | null)[] = []
  const surchargedTransfers: SurchargedTransfer[] = []
  let transferCount = 0
  let previousWasRide = false
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i]!
    if (leg.type === 'TRANSFER') {
      transferCount++
      legSegments.push(null)
      if (!leg.noTap) previousWasRide = false
      const surcharge = calculateTransferFare(leg.fromStationId, leg.toStationId, context, {
        prev: legs[i - 1],
        next: legs[i + 1]
      })
      if (surcharge) {
        surchargedTransfers.push({
          fromStationId: leg.fromStationId,
          toStationId: leg.toStationId,
          fare: surcharge.fare,
          label: surcharge.corridor.label
        })
      }
      continue
    }
    const previousRun = runs[runs.length - 1]
    const previousLeg = previousRun?.[previousRun.length - 1]
    const crossesGate = previousLeg !== undefined
      && isSeparatelyGated(previousLeg.operator, previousLeg.lineCode) !== isSeparatelyGated(leg.operator, leg.lineCode)
    if (previousWasRide && !crossesGate) {
      previousRun!.push(leg)
    } else {
      runs.push([leg])
    }
    legSegments.push(runs.length - 1)
    previousWasRide = true
  }

  const segments = applyIntegratedAtGate(applyFreeTransfers(runs.map((run): FareSegment => {
    const first = run[0]!
    const fromStationId = first.fromStationId
    const toStationId = run[run.length - 1]!.toStationId
    const distanceM = run.reduce((sum, leg) => sum + leg.distanceM, 0)
    return {
      operator: first.operator,
      fromStationId,
      toStationId,
      distanceM,
      fare: calculateSegmentFare({
        operator: first.operator as Operator,
        lineCode: first.lineCode,
        distanceM,
        fromStationCode: stationCode(fromStationId),
        toStationCode: stationCode(toStationId)
      }, context),
      fareLabel: farePromoFor({ operator: first.operator as Operator, lineCode: first.lineCode }, context)?.label
    }
  }), context), context)

  const transfersTotal = surchargedTransfers.reduce((sum, t) => sum + t.fare, 0)
  /** One unknown fare makes the total unknown. */
  const rawTotal = segments.some(s => s.fare === null)
    ? null
    : segments.reduce((sum, s) => sum + (s.fare ?? 0), 0) + transfersTotal
  const totalFare = rawTotal === null ? null : applyJakLingkoCashback(segments, rawTotal, context)
  return {
    segments,
    legSegments,
    surchargedTransfers,
    totalFare,
    totalDistanceM: legs.reduce((sum, leg) => sum + leg.distanceM, 0),
    transferCount
  }
}
