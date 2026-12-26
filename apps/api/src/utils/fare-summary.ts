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
  promoLabel?: string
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

/**
 * Price the MRTJ/LRTJ/TJ part by distance when it spans two operators or more. Never above the
 * separate fares. Rounding the km up is a guess; the operators don't publish theirs.
 */
function applyJakLingkoFare(segments: FareSegment[], rawTotal: number, context: FareContext): number {
  if (context.paymentMethod !== 'JAKLINGKO') return rawTotal

  const participating = segments.filter(s => JAKLINGKO_OPERATORS.has(s.operator as Operator))
  const distinctParticipating = new Set(participating.map(s => s.operator)).size
  if (distinctParticipating < 2) return rawTotal // not a multimodal integrated journey

  const participatingTotal = participating.reduce((sum, s) => sum + (s.fare ?? 0), 0)
  const km = Math.ceil(participating.reduce((sum, s) => sum + s.distanceM, 0) / 1000)
  const integrated = Math.min(JAKLINGKO_BASE_FARE + JAKLINGKO_FARE_PER_KM * km, JAKLINGKO_JOURNEY_CAP)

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

  const segments = applyFreeTransfers(runs.map((run): FareSegment => {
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
      promoLabel: farePromoFor(first.operator, context)?.label
    }
  }), context)

  const transfersTotal = surchargedTransfers.reduce((sum, t) => sum + t.fare, 0)
  /** One unknown fare makes the total unknown. */
  const rawTotal = segments.some(s => s.fare === null)
    ? null
    : segments.reduce((sum, s) => sum + (s.fare ?? 0), 0) + transfersTotal
  const totalFare = rawTotal === null ? null : applyJakLingkoFare(segments, rawTotal, context)
  return {
    segments,
    legSegments,
    surchargedTransfers,
    totalFare,
    totalDistanceM: legs.reduce((sum, leg) => sum + leg.distanceM, 0),
    transferCount
  }
}
