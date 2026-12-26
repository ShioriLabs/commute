import { CAR_POSITIONS, DEFAULT_EXITS, PLATFORM_CODES, type Operator, type FareContext, type SurchargedCorridor } from '@commute/constants'
import type { Criteria, JourneyLabel, RouteLeg } from '@commute/tsundere'
import type { FareJourney, FareJourneyLabel, FareResultLeg, FareResultLineRef, FareResultStation, OperatorCode } from '@commute/schemas'
import { calculateTransferFare, resolveCorridorMerges, serviceDay, type CorridorMerge } from 'utils/fare'
import { summarizeFares, type FareSummary } from 'utils/fare-summary'
import { computeHeadsignCode } from 'utils/headsign'
import { findInterliningLineCodes, mergeInterlinedLegs } from 'utils/interlining'
import { lineKey, stationCodeOf } from 'utils/ids'
import { mergeConsecutiveWalks } from 'utils/merge-walks'
import { isUsefulMask } from 'utils/car-position'
import { runsOn } from 'utils/service-days'
import type { CorridorWalk, RideNotes, WalkNotes } from 'utils/journey-notes'
import type { TransferExitResolver } from 'utils/transfer-exits'

// Turn a routed journey into the API's shape. Pure, and split around the station lookup so journeys
// can share one query.

/** Strip the operator prefix; the headsign walk uses topology codes. */
interface HeadsignRef {
  terminusId: string
  viaId: string | null
}

interface LegLineMeta {
  interlined: boolean
  lines: { lineCode: string, headsign: HeadsignRef | null }[]
}

export interface JourneyPlan {
  /** Merged, as priced. */
  legs: RouteLeg[]
  summary: FareSummary
  corridorMerges: Map<number, CorridorMerge>
  legLines: (LegLineMeta | null)[]
  /** The planner's own numbers. Null for a findRoute result. */
  criteria: Criteria | null
  labels: JourneyLabel[]
  /** Every station id to name. Missing ones leak as raw ids. */
  stationIds: string[]
}

/** Everything the legs alone can tell. No I/O. */
export function planJourney(
  rawLegs: RouteLeg[],
  criteria: Criteria | null,
  labels: JourneyLabel[],
  context: FareContext
): JourneyPlan {
  // Merge line changes on a shared trunk into one seat.
  const runs = runsOn(serviceDay(context.departureAt))
  const legs = mergeInterlinedLegs(rawLegs, runs)
  const summary = summarizeFares(legs, context)
  // Fold a paid corridor and its free walk into one row. Fares don't change.
  const corridorMerges = resolveCorridorMerges(legs, context)

  const headsignRef = (operator: string, headsign: { code: string, viaCode: string | null } | null): HeadsignRef | null =>
    headsign
      ? { terminusId: `${operator}-${headsign.code}`, viaId: headsign.viaCode ? `${operator}-${headsign.viaCode}` : null }
      : null

  /** Lines that run each ride leg, with their headsigns. */
  const legLines = legs.map((leg): LegLineMeta | null => {
    if (leg.type !== 'RIDE') return null
    const operator = leg.operator as Operator
    const codes = leg.stationIds.map(id => stationCodeOf(operator, id))
    const interlining = findInterliningLineCodes(operator, codes, runs)
    // Name a line that runs when the leg's own is off that day.
    const only = runs(leg.lineCode) ? leg.lineCode : interlining[0] ?? leg.lineCode
    const lineCodes = interlining.length >= 2 ? interlining : [only]
    return {
      interlined: interlining.length >= 2,
      lines: lineCodes.map(lineCode => ({
        lineCode,
        headsign: headsignRef(operator, computeHeadsignCode(operator, lineCode, codes))
      }))
    }
  })

  const stationIds = [...new Set([
    ...legs.flatMap(leg => leg.type === 'RIDE' ? leg.stationIds : [leg.fromStationId, leg.toStationId]),
    ...legLines.flatMap(meta => meta
      ? meta.lines.flatMap(l => l.headsign ? [l.headsign.terminusId, ...(l.headsign.viaId ? [l.headsign.viaId] : [])] : [])
      : [])
  ])]

  return { legs, summary, corridorMerges, legLines, criteria, labels, stationIds }
}

/** Resolve station ids for display. */
export interface StationNamer {
  ref: (id: string) => FareResultStation
  known: (id: string | null) => id is string
}

export interface StationNamerOptions {
  coordinates?: boolean
}

/** Build the resolver from a station list. Use a Map; it gets thousands of lookups. */
export function stationNamer(
  stations: { id: string, name: string, latitude?: number | null, longitude?: number | null }[],
  // For /_internal/trips only; /fares must keep its shape.
  { coordinates = false }: StationNamerOptions = {}
): StationNamer {
  const byId = new Map(stations.map(s => [s.id, s]))
  /** About 1 m. */
  const round = (degrees: number) => Math.round(degrees * 1e5) / 1e5
  const ref = (id: string): FareResultStation => {
    const station = byId.get(id)
    const base = { id, name: station?.name ?? id }
    if (!coordinates || station?.latitude == null || station.longitude == null) return base
    return { ...base, latitude: round(station.latitude), longitude: round(station.longitude) }
  }
  const known = (id: string | null): id is string => id !== null && byId.has(id)
  return { ref, known }
}

const LABELS: Record<JourneyLabel, FareJourneyLabel> = {
  FEWEST_CHANGES: 'FEWEST_CHANGES',
  LEAST_WALKING: 'LEAST_WALKING',
  CHEAPEST: 'CHEAPEST',
  SHORTEST_WAIT: 'SHORTEST_WAIT'
}

/** Combine a plan and names into the wire shape. No I/O. */
export function assembleJourney(
  plan: JourneyPlan,
  namer: StationNamer,
  context: FareContext,
  // For /_internal/trips only; /fares must keep its shape.
  exitsOf?: TransferExitResolver,
  // Keep what /_internal/otw needs. See journey-notes.ts.
  { notes = false }: { notes?: boolean } = {}
): FareJourney {
  const { legs, summary, corridorMerges, legLines } = plan
  const { ref: stationRef, known } = namer

  /** Omit an unknown terminus rather than show its id. */
  const headsignName = (h: HeadsignRef | null): string | null =>
    h && known(h.terminusId)
      ? (known(h.viaId) ? `${stationRef(h.terminusId).name} via ${stationRef(h.viaId).name}` : stationRef(h.terminusId).name)
      : null

  /**
   * Boarding platform, where verified. The key mixes a full station id with a bare next-hop code; a
   * wrong one misses silently.
   */
  const platformCodeOf = (leg: RouteLeg & { type: 'RIDE' }): string | undefined => {
    const nextHopId = leg.stationIds[1]
    if (!nextHopId) return undefined
    const nextHopCode = stationCodeOf(leg.operator, nextHopId)
    return PLATFORM_CODES[`${leg.fromStationId}:${leg.lineCode}:${nextHopCode}`]
  }

  /** Where to board. Keep windows raw, since this body is cached. */
  const carPositionOf = (leg: RouteLeg & { type: 'RIDE' }, index: number) => {
    const prevHopId = leg.stationIds[leg.stationIds.length - 2]
    if (!prevHopId) return {}
    const next = legs[index + 1]
    /** Most specific first: a walk's door beats the station it leads to. */
    const targets = (!next
      ? [DEFAULT_EXITS[leg.toStationId]]
      : next.type === 'RIDE'
        ? [`transfer:${next.lineCode}`]
        : [exitsOf?.(next.fromStationId, next.toStationId).fromExit?.id, `transfer:${next.toStationId}`]
    ).filter((t): t is string => t !== undefined)
    const prefix = `${leg.toStationId}:${leg.lineCode}:${stationCodeOf(leg.operator, prevHopId)}`
    const target = targets.find(t => CAR_POSITIONS[`${prefix}:${t}`] !== undefined) ?? targets[0]
    const value = (target === undefined ? undefined : CAR_POSITIONS[`${prefix}:${target}`]) ?? CAR_POSITIONS[`${prefix}:*`]
    if (value === undefined) return {}
    const forTarget = target === undefined ? {} : { carPositionFor: target }
    if (typeof value === 'number') return isUsefulMask(value) ? { carPosition: value, ...forTarget } : {}
    return { carPositionWindows: value, ...forTarget }
  }

  const corridorWalk = (leg: RouteLeg & { type: 'TRANSFER' }): CorridorWalk => ({
    from: stationRef(leg.fromStationId),
    to: stationRef(leg.toStationId),
    distanceM: leg.distanceM,
    ...exitsOf?.(leg.fromStationId, leg.toStationId)
  })

  /** The walks of a paid corridor, with the free one folded in. */
  const corridorNotes = (leg: RouteLeg & { type: 'TRANSFER' }, index: number, corridor: SurchargedCorridor): WalkNotes => {
    if (!notes) return {}
    const { gatedStationId, internalWalkM } = corridor
    const walks = [corridorWalk(leg)]
    if (corridorMerges.get(index)?.kind === 'MERGE_ANCHOR') {
      const gated = stationRef(gatedStationId)
      const inside = internalWalkM ? [{ from: gated, to: gated, distanceM: internalWalkM }] : []
      const gatedIsTo = leg.toStationId === gatedStationId
      const chained = corridorWalk(legs[gatedIsTo ? index + 1 : index - 1] as RouteLeg & { type: 'TRANSFER' })
      if (gatedIsTo) walks.push(...inside, chained)
      else walks.unshift(chained, ...inside)
    }
    return { corridor: { gatedStationId, walks } }
  }

  const rideNotes = (index: number): RideNotes => {
    const segment = summary.legSegments[index]
    return notes && segment != null ? { segment } : {}
  }

  const builtLegs: FareResultLeg[] = legs.flatMap((leg, index): FareResultLeg[] => {
    if (leg.type === 'TRANSFER') {
      const merge = corridorMerges.get(index)
      if (merge?.kind === 'ABSORBED') return [] // folded into the anchor leg
      if (merge?.kind === 'MERGE_ANCHOR') {
        return [{
          type: 'TRANSFER',
          from: stationRef(merge.fromStationId),
          to: stationRef(merge.toStationId),
          distanceM: merge.distanceM,
          fare: merge.fare,
          corridorLabel: merge.corridor.label,
          ...corridorNotes(leg, index, merge.corridor)
        }]
      }
      const surcharge = calculateTransferFare(leg.fromStationId, leg.toStationId, context, {
        prev: legs[index - 1],
        next: legs[index + 1]
      })
      return [{
        type: 'TRANSFER',
        from: stationRef(leg.fromStationId),
        to: stationRef(leg.toStationId),
        distanceM: leg.distanceM,
        ...(surcharge ? { fare: surcharge.fare, corridorLabel: surcharge.corridor.label, ...corridorNotes(leg, index, surcharge.corridor) } : {}),
        ...(notes && leg.noTap ? { noTap: true as const } : {}),
        // A surcharged corridor doesn't name its doors.
        ...(surcharge ? {} : exitsOf?.(leg.fromStationId, leg.toStationId))
      }]
    }
    const meta = legLines[index]!
    /** Line keys, resolved against /operators. */
    const serviceLines: FareResultLineRef[] = meta.lines.map(l => ({
      line: lineKey(leg.operator, l.lineCode),
      headsign: headsignName(l.headsign)
    }))
    // The router's pick on shared track is arbitrary; show the first line.
    const primary = serviceLines[0]!
    const platform = platformCodeOf(leg)
    return [{
      type: 'RIDE',
      line: primary.line,
      // tsundere returns a string; these ids come from our own graph.
      operator: leg.operator as OperatorCode,
      from: stationRef(leg.fromStationId),
      to: stationRef(leg.toStationId),
      stationCount: leg.stationIds.length,
      stops: leg.stationIds.map(stationRef),
      headsign: primary.headsign,
      distanceM: leg.distanceM,
      ...(meta.interlined ? { serviceLines } : {}),
      ...(platform ? { platformCode: platform } : {}),
      ...carPositionOf(leg, index),
      ...rideNotes(index)
    }]
  })

  // See merge-walks.ts.
  const walks = mergeConsecutiveWalks(builtLegs)
  const resultLegs = walks.legs

  /** The summary counts both legs; only the inner walk is missing. */
  const internalWalkExtra = [...corridorMerges.values()].reduce(
    (sum, m) => sum + (m.kind === 'MERGE_ANCHOR' ? (m.corridor.internalWalkM ?? 0) : 0),
    0
  )
  /** Each merge removes one transfer from the count. */
  const absorbedCount = [...corridorMerges.values()].filter(m => m.kind === 'ABSORBED').length

  return {
    legs: resultLegs,
    segments: summary.segments.map(s => ({
      // From our own graph, so safe to narrow.
      operator: s.operator as OperatorCode,
      from: stationRef(s.fromStationId),
      to: stationRef(s.toStationId),
      fare: s.fare,
      ...(s.fareLabel ? { fareLabel: s.fareLabel } : {})
    })),
    totalFare: summary.totalFare,
    totalDistanceM: summary.totalDistanceM + internalWalkExtra,
    transferCount: summary.transferCount - absorbedCount - walks.absorbed,
    labels: plan.labels.map(l => LABELS[l]),
    // From the planner, else counted from the legs.
    boardings: plan.criteria?.boardings ?? legs.filter(l => l.type === 'RIDE').length,
    // Keep raw: rounding could hand LEAST_WALKING to a longer walk.
    walkDistanceM: plan.criteria?.walkDistanceM
      ?? legs.reduce((sum, l) => sum + (l.type === 'TRANSFER' ? l.distanceM : 0), 0)
  }
}
