import { journeyKey } from '@commute/constants'
import { transferSeconds, untimedStationWalk, type WalkingPreference } from '@commute/tsundere'
import type { FareJourney, FareResultStation, OperatorCode, OtwDepartures, OtwJourney, OtwResult, OtwStep, OtwTap, TripResult } from '@commute/schemas'
import { lineCodeOf } from 'utils/ids'
import { toRouteLegs } from 'utils/journey-times'
import { notedLegs, type CorridorWalk, type NotedRideLeg, type NotedWalkLeg } from 'utils/journey-notes'

/*
 * A timed journey as the ordered steps a rider takes. See docs/trip-events.md.
 *
 * Runs after retimeTrips, because that can split a ride, change its line and
 * reorder the answer. Needs legs assembled with `notes` (journey-notes.ts).
 */

export interface OtwOptions {
  /** The station whose gates the rider is already past, or null when they still have to tap in. */
  insideOf: FareResultStation | null
  walking?: WalkingPreference
}

type WithoutId<T> = T extends unknown ? Omit<T, 'id'> : never

const operatorOf = (station: FareResultStation) => station.id.slice(0, station.id.indexOf('-')) as OperatorCode

const secondsBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 1000)

/** `total` seconds shared out by distance; the parts always add up to it exactly. */
function shareByDistance(total: number, distances: readonly number[]): number[] {
  const sum = distances.reduce((a, b) => a + b, 0)
  let walked = 0
  let given = 0
  return distances.map((distance, i) => {
    walked += distance
    const upTo = i === distances.length - 1 ? total : Math.round(sum === 0 ? 0 : total * walked / sum)
    const share = upTo - given
    given = upTo
    return share
  })
}

export function toOtwJourney(journey: FareJourney, { insideOf, walking }: OtwOptions): OtwJourney {
  const legs = notedLegs(journey.legs)
  const route = toRouteLegs(journey.legs)
  const steps: OtwStep[] = []
  const byBoard: OtwDepartures['byBoard'] = []
  const hasRide = legs.some(leg => leg.type === 'RIDE')

  // `name` differs from the type where a step can come and go with `inside`, so the others keep their ids.
  const push = (legIndex: number, step: WithoutId<OtwStep>, name: string = step.type.toLowerCase()): string => {
    const base = `l${legIndex}.${name}`
    let id = base
    for (let n = 2; steps.some(s => s.id === id); n++) id = `${base}${n}`
    steps.push({ id, ...step } as OtwStep)
    return id
  }

  // The gates the rider is behind, when they are behind any. A replan's rider tapped in before this answer.
  let paidAt: OtwTap | null = null
  const tapIn = (station: FareResultStation, segment?: number): OtwTap =>
    (paidAt = { direction: 'IN', operator: operatorOf(station), ...(segment === undefined ? {} : { segment }) })
  const tapOut = (extra: Partial<OtwTap> = {}): { tap: OtwTap } | Record<string, never> => {
    if (!paidAt) return {}
    const tap: OtwTap = { ...paidAt, direction: 'OUT', ...extra }
    paidAt = null
    return { tap }
  }

  if (insideOf && legs[0]) {
    tapIn(insideOf)
    // The journey may start at another operator's stop in the same place (TJ at LRT Rasuna Said), behind other gates.
    if (operatorOf(insideOf) !== operatorOf(legs[0].from)) {
      push(0, { type: 'EXIT', station: insideOf, ...tapOut() }, 'leave')
    }
  }

  const walkSecondsOf = (index: number) => route.legs
    .slice(route.engineIndexOf[index], route.engineIndexOf[index + 1])
    .reduce((sum, leg) => sum + (leg.type === 'TRANSFER' ? transferSeconds(leg, walking) : 0), 0)

  const addWalk = (leg: NotedWalkLeg, index: number) => {
    const next = legs[index + 1]
    const isLast = next === undefined
    // A bridge inside the paid area only stays free of taps between rides, or at an end the rider taps at.
    const bridge = hasRide && leg.noTap === true && legs[index - 1]?.type !== 'TRANSFER' && next?.type !== 'TRANSFER'
    const nextSegment = next?.type === 'RIDE' ? next.segment : undefined
    const gatedId = leg.corridor?.gatedStationId
    const surcharge = { fare: leg.fare ?? 0, label: leg.corridorLabel ?? '' }

    const walks: CorridorWalk[] = leg.corridor?.walks ?? [leg]
    const durations = shareByDistance(walkSecondsOf(index), walks.map(walk => walk.distanceM))

    // Nothing was ridden into the origin, so its way in is only a step when the rider taps there.
    if (index === 0 && !paidAt && (bridge || walks[0]!.from.id === gatedId)) {
      push(index, { type: 'ENTER', station: leg.from, tap: tapIn(leg.from, bridge ? nextSegment : undefined) }, 'origin')
    }

    walks.forEach((walk, i) => {
      const leaves = walk.from.id !== walk.to.id
      if (leaves) {
        push(index, {
          type: 'EXIT',
          station: walk.from,
          ...(walk.fromExit && { exit: walk.fromExit }),
          ...(bridge ? {} : tapOut(walk.from.id === gatedId ? { surcharge } : {}))
        })
      }
      push(index, { type: 'WALK', from: walk.from, to: walk.to, distanceM: walk.distanceM, durationS: durations[i]! })
      if (!leaves) return

      const enter = { type: 'ENTER' as const, station: walk.to, ...(walk.toExit && { exit: walk.toExit }) }
      if (walk.to.id === gatedId) push(index, { ...enter, tap: tapIn(walk.to) })
      else if (i === walks.length - 1 && bridge) push(index, enter)
      else if (i === walks.length - 1 && next?.type === 'RIDE') push(index, { ...enter, tap: tapIn(walk.to, nextSegment) })
    })

    // The walk itself ends the trip, unless it ended behind gates.
    if (isLast && paidAt) {
      push(index, { type: 'EXIT', station: leg.to, ...tapOut(leg.to.id === gatedId ? { surcharge } : {}) })
    }
  }

  const addRide = (leg: NotedRideLeg, index: number) => {
    const previous = legs[index - 1]
    if (previous?.type === 'RIDE' && previous.segment !== leg.segment) {
      const out = tapOut()
      if (out.tap) push(index, { type: 'TAP', station: leg.from, tap: out.tap }, 'tap-out')
      push(index, { type: 'TAP', station: leg.from, tap: tapIn(leg.from, leg.segment) }, 'tap-in')
    } else if (index === 0 && !paidAt) {
      push(index, { type: 'ENTER', station: leg.from, tap: tapIn(leg.from, leg.segment) })
    } else if (paidAt) {
      // Tapped in before this answer (`inside`): the first ride names the segment.
      paidAt = { ...paidAt, ...(leg.segment === undefined ? {} : { segment: leg.segment }) }
    }

    if (leg.crossingVia && leg.crossingWalkS !== undefined) {
      push(index, { type: 'WALK', from: leg.from, to: leg.from, durationS: leg.crossingWalkS, via: leg.crossingVia })
    }

    // Untimed rides have no train to tell the platform by, so only the lines can say it.
    const stationWalk = leg.departureAt === undefined && previous?.type === 'RIDE'
      ? untimedStationWalk(leg.from.id, lineCodeOf(previous.line), lineCodeOf(leg.line), walking)
      : leg.stationWalk
    if (stationWalk) {
      push(index, { type: 'WALK', from: leg.from, to: leg.from, durationS: stationWalk.walkS, via: stationWalk.via })
    }

    const board = push(index, {
      type: 'BOARD',
      station: leg.from,
      line: leg.line,
      headsign: leg.headsign,
      ...(leg.departureAt && { at: leg.departureAt }),
      ...(leg.tripId && { tripId: leg.tripId }),
      ...(leg.platformCode && { platform: leg.platformCode }),
      ...(leg.changeHint && { hint: leg.changeHint }),
      ...(leg.lastService && { lastService: leg.lastService }),
      ...(leg.carPosition && { carPosition: leg.carPosition }),
      ...(leg.carPositionFor && { carPositionFor: leg.carPositionFor }),
      ...(leg.carPositionWindows && { carPositionWindows: leg.carPositionWindows })
    })
    if (leg.upcomingDepartures) {
      byBoard.push({
        step: board,
        ...(leg.minChangeS === undefined ? {} : { minChangeS: leg.minChangeS }),
        upcoming: leg.upcomingDepartures,
        ...(leg.earlierDepartures && { earlier: leg.earlierDepartures })
      })
    }

    const lastStop = leg.stops.length - 1
    const addRun = (from: number, to: number, distanceM: number) => {
      const stopTimes = leg.stopTimes?.slice(from, to + 1)
      const [starts, ends] = [stopTimes?.[0], stopTimes?.at(-1)]
      const durationS = starts && ends ? secondsBetween(starts, ends) : journey.estimate?.rideS[index]
      push(index, {
        type: 'RIDE',
        line: leg.line,
        operator: leg.operator,
        ...(leg.serviceLines && { serviceLines: leg.serviceLines }),
        headsign: leg.headsign,
        stops: leg.stops.slice(from, to + 1),
        ...(stopTimes && { stopTimes }),
        distanceM,
        ...(durationS == null ? {} : { durationS })
      })
    }

    const { continuesAs } = leg
    const stayAt = continuesAs ? leg.stops.findIndex(stop => stop.id === continuesAs.station.id) : -1
    if (continuesAs && stayAt > 0 && stayAt < lastStop) {
      // No per-hop distances here, so shared out by stops, as splitWireLegs does.
      const firstM = Math.round(leg.distanceM * stayAt / lastStop)
      addRun(0, stayAt, firstM)
      push(index, { type: 'STAY', station: continuesAs.station, continuesAs: { tripId: continuesAs.tripId, headsign: leg.headsign } })
      addRun(stayAt, lastStop, leg.distanceM - firstM)
    } else {
      addRun(0, lastStop, leg.distanceM)
    }

    push(index, { type: 'ALIGHT', station: leg.to, ...(leg.arrivalAt && { at: leg.arrivalAt }) })
    if (index === legs.length - 1) push(index, { type: 'EXIT', station: leg.to, ...tapOut() })
  }

  legs.forEach((leg, index) => (leg.type === 'RIDE' ? addRide(leg, index) : addWalk(leg, index)))

  const { segments, totalFare, totalDistanceM, transferCount, boardings, walkDistanceM, labels, arrivalAt, estimate, moreDepartures, resumesAt } = journey
  return {
    key: journeyKey(journey),
    steps,
    segments,
    totalFare,
    totalDistanceM,
    transferCount,
    boardings,
    walkDistanceM,
    labels,
    ...(arrivalAt && { arrivalAt }),
    ...(estimate && { estimate: { durationS: estimate.durationS, fromS: estimate.fromS } }),
    ...(byBoard.length > 0 || moreDepartures || resumesAt
      ? { departures: { byBoard, ...(moreDepartures && { more: moreDepartures }), ...(resumesAt && { resumesAt }) } }
      : {})
  }
}

export const toOtwResult = (result: TripResult, { inside, walking }: { inside: boolean, walking?: WalkingPreference }): OtwResult => ({
  from: result.from,
  to: result.to,
  journeys: result.journeys.map(journey => toOtwJourney(journey, { insideOf: inside ? result.from : null, walking }))
})
