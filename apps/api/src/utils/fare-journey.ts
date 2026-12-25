import { CAR_POSITIONS, DEFAULT_EXITS, PLATFORM_CODES, type Operator, type FareContext, type SurchargedCorridor } from '@commute/constants'
import type { Criteria, JourneyLabel, RouteLeg } from '@commute/tsundere'
import type { FareJourney, FareJourneyLabel, FareResultLeg, FareResultLineRef, FareResultStation, OperatorCode } from '@commute/schemas'
import { calculateTransferFare, resolveCorridorMerges, type CorridorMerge } from 'utils/fare'
import { summarizeFares, type FareSummary } from 'utils/fare-summary'
import { computeHeadsignCode } from 'utils/headsign'
import { findInterliningLineCodes, mergeInterlinedLegs } from 'utils/interlining'
import { lineKey, stationCodeOf } from 'utils/ids'
import { mergeConsecutiveWalks } from 'utils/merge-walks'
import { isUsefulMask } from 'utils/car-position'
import type { CorridorWalk, RideNotes, WalkNotes } from 'utils/journey-notes'
import type { TransferExitResolver } from 'utils/transfer-exits'

/*
 * Turning one routed journey into the shape the API returns.
 *
 * Lifted out of routes/fares.ts unchanged in behaviour, for one reason: the
 * route now answers with several journeys instead of one, and running this per
 * journey inline would either duplicate ~130 lines or issue one station query
 * per journey. Splitting it in two — everything before the DB, everything
 * after — lets the caller collect station ids across every journey and resolve
 * them in a single batched lookup.
 *
 * Both halves are pure. That is deliberate: this is where all the fiddly
 * display logic lives (corridor folding, interlining, headsigns) and none of it
 * was testable while it sat inside a request handler.
 */

// Station ids are `${operator}-${topologyCode}`; the headsign walk works in
// topology codes, so the operator prefix is stripped and re-added around it.
interface HeadsignRef {
  terminusId: string
  viaId: string | null
}

interface LegLineMeta {
  interlined: boolean
  lines: { lineCode: string, headsign: HeadsignRef | null }[]
}

export interface JourneyPlan {
  /** Post-mergeInterlinedLegs, which is also what the fare was priced on. */
  legs: RouteLeg[]
  summary: FareSummary
  corridorMerges: Map<number, CorridorMerge>
  legLines: (LegLineMeta | null)[]
  /*
   * The engine's own numbers, when a planner produced this journey. Absent for
   * a findRoute result, which has no criteria vector — `boardings` and
   * `walkDistanceM` are then derived from the legs instead.
   */
  criteria: Criteria | null
  labels: JourneyLabel[]
  /**
   * Every station id this journey needs a name for — stops, plus each service
   * line's headsign terminus and via. The caller unions these across journeys
   * and fetches once, so under-reporting here surfaces as raw ids leaking into
   * the response rather than as a crash.
   */
  stationIds: string[]
}

/** Everything derivable from the legs alone. No I/O. */
export function planJourney(
  rawLegs: RouteLeg[],
  criteria: Criteria | null,
  labels: JourneyLabel[],
  context: FareContext
): JourneyPlan {
  // Collapse phantom line changes at interlined trunk nodes into one-seat legs.
  const legs = mergeInterlinedLegs(rawLegs)
  const summary = summarizeFares(legs, context)
  // Fold a surcharged corridor crossing + its chained free walk into one
  // display leg (adds the uncounted internal-peron walk). Fares/segments are
  // untouched — this is display + reported distance only.
  const corridorMerges = resolveCorridorMerges(legs, context)

  const headsignRef = (operator: string, headsign: { code: string, viaCode: string | null } | null): HeadsignRef | null =>
    headsign
      ? { terminusId: `${operator}-${headsign.code}`, viaId: headsign.viaCode ? `${operator}-${headsign.viaCode}` : null }
      : null

  // Per RIDE leg, the service line(s) that run it, each with its own headsign.
  // A leg on interlined track (the LRT Jabodebek DKA..CWG trunk) is served by
  // several lines in topology order; an ordinary leg carries just its own line.
  const legLines = legs.map((leg): LegLineMeta | null => {
    if (leg.type !== 'RIDE') return null
    const operator = leg.operator as Operator
    const codes = leg.stationIds.map(id => stationCodeOf(operator, id))
    const interlining = findInterliningLineCodes(operator, codes)
    const lineCodes = interlining.length >= 2 ? interlining : [leg.lineCode]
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

/** Resolves station ids to display references. */
export interface StationNamer {
  ref: (id: string) => FareResultStation
  known: (id: string | null) => id is string
}

export interface StationNamerOptions {
  coordinates?: boolean
}

/**
 * Build the name resolver from a fetched station list.
 *
 * A Map rather than `stations.find`, which is what this replaced: one linear
 * scan per stop, per headsign, per segment endpoint was fine for a single
 * journey and is thousands of comparisons across five.
 */
export function stationNamer(
  stations: { id: string, name: string, latitude?: number | null, longitude?: number | null }[],
  /*
   * Coordinates on every ref, for /_internal/trips only. Off by default so
   * /fares, the public contract the OG card and the embed read, keeps its shape
   * byte for byte.
   */
  { coordinates = false }: StationNamerOptions = {}
): StationNamer {
  const byId = new Map(stations.map(s => [s.id, s]))
  // 5 decimals is ~1 m, far finer than the 80-250 m radius a stop is confirmed in.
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

/** A plan plus resolved names becomes the wire shape. No I/O. */
export function assembleJourney(
  plan: JourneyPlan,
  namer: StationNamer,
  context: FareContext,
  /*
   * The doors pinned on walks, for /_internal/trips only. Absent for /fares, the
   * public contract the OG card and the embed read, which keeps its shape.
   */
  exitsOf?: TransferExitResolver,
  /** Keep the facts /_internal/otw builds its steps from; see journey-notes.ts. */
  { notes = false }: { notes?: boolean } = {}
): FareJourney {
  const { legs, summary, corridorMerges, legLines } = plan
  const { ref: stationRef, known } = namer

  // A terminus missing from the DB would echo its raw id; omit instead.
  const headsignName = (h: HeadsignRef | null): string | null =>
    h && known(h.terminusId)
      ? (known(h.viaId) ? `${stationRef(h.terminusId).name} via ${stationRef(h.viaId).name}` : stationRef(h.terminusId).name)
      : null

  /*
   * The platform a rider boards from, where it has been verified.
   *
   * Keyed on where you get on, which line, and which way you leave — the next
   * hop is what distinguishes the two faces of a through station. Note the key
   * is asymmetric: the station is a full id (`KCI-CUK`) while the next hop is a
   * BARE topology code (`KRI`), so the operator prefix has to come off the
   * second stop. Passing `stationIds[1]` straight in yields `KCI-KRI`, misses
   * every key, and fails silently — a miss is indistinguishable from "no
   * platform known", which is also the correct answer almost everywhere.
   *
   * `lineCode` off the leg rather than `primary.line`: that one is the
   * composite `KCI:C`, and the table keys on the bare code.
   *
   * Interlined legs resolve to undefined today (no trunk station is in the
   * table), so the arbitrary line pick there costs nothing yet.
   */
  const platformCodeOf = (leg: RouteLeg & { type: 'RIDE' }): string | undefined => {
    const nextHopId = leg.stationIds[1]
    if (!nextHopId) return undefined
    const nextHopCode = stationCodeOf(leg.operator, nextHopId)
    return PLATFORM_CODES[`${leg.fromStationId}:${leg.lineCode}:${nextHopCode}`]
  }

  /*
   * Where to board so the alighting end is right. Windowed entries stay raw here
   * because this body is cached; retimeTrips picks the window per request.
   */
  const carPositionOf = (leg: RouteLeg & { type: 'RIDE' }, index: number) => {
    const prevHopId = leg.stationIds[leg.stationIds.length - 2]
    if (!prevHopId) return {}
    const next = legs[index + 1]
    // Most specific first: a walk's pinned door (trips only, fee or not) beats the station it leads to.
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

  /** The walks a paid corridor is made of, in order, with the free walk folded into it. */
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
        // Only a plain walk names its doors: a surcharged corridor row is not one.
        ...(surcharge ? {} : exitsOf?.(leg.fromStationId, leg.toStationId))
      }]
    }
    const meta = legLines[index]!
    // Line keys; name and colour resolve against /operators like everywhere
    // else, so the leg no longer carries three denormalised line fields.
    const serviceLines: FareResultLineRef[] = meta.lines.map(l => ({
      line: lineKey(leg.operator, l.lineCode),
      headsign: headsignName(l.headsign)
    }))
    // On interlined track the router's line pick is arbitrary; present the
    // first topology-ordered service line as the primary for a stable badge.
    const primary = serviceLines[0]!
    const platform = platformCodeOf(leg)
    return [{
      type: 'RIDE',
      line: primary.line,
      // tsundere types this `string` on purpose — it derives the operator by
      // splitting a station id and must not know Jakarta's operator codes. The
      // ids it split came from our own graph, so the narrowing is sound here.
      // OperatorCode rather than Operator: the public shape excludes the `NUL`
      // unknown sentinel, and a leg that reached here has a real operator.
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

  // Consecutive plain walks read as one to the rider; see merge-walks.ts.
  const walks = mergeConsecutiveWalks(builtLegs)
  const resultLegs = walks.legs

  // summary.totalDistanceM already counts both raw legs of each merge; the only
  // uncounted distance is the internal-peron walk baked into each anchor.
  const internalWalkExtra = [...corridorMerges.values()].reduce(
    (sum, m) => sum + (m.kind === 'MERGE_ANCHOR' ? (m.corridor.internalWalkM ?? 0) : 0),
    0
  )
  // Each merge folds two transfers into one visible interchange, so the
  // rider-facing count drops by one per absorbed leg.
  const absorbedCount = [...corridorMerges.values()].filter(m => m.kind === 'ABSORBED').length

  return {
    legs: resultLegs,
    // Nested from/to, matching every other station reference in the API,
    // instead of four flat fromStationId/fromName/toStationId/toName fields.
    // `distanceM` is dropped: only leg-level distance is ever rendered.
    segments: summary.segments.map(s => ({
      // Same narrowing as the ride legs above: summarizeFares carries the
      // operator through as a bare string.
      operator: s.operator as OperatorCode,
      from: stationRef(s.fromStationId),
      to: stationRef(s.toStationId),
      fare: s.fare
    })),
    totalFare: summary.totalFare,
    totalDistanceM: summary.totalDistanceM + internalWalkExtra,
    transferCount: summary.transferCount - absorbedCount - walks.absorbed,
    labels: plan.labels.map(l => LABELS[l]),
    /*
     * From the engine when a planner produced this journey, otherwise counted
     * off the legs. The two agree: the planner increments `boardings` exactly
     * when it boards a line, which is one per RIDE leg after interlined legs
     * have been merged, and walking is the sum of the transfer distances.
     */
    boardings: plan.criteria?.boardings ?? legs.filter(l => l.type === 'RIDE').length,
    // Raw, never the merged walks' rounded figure: this is what routes are
    // compared on (LEAST_WALKING, here and again in journey-times relabel), and
    // rounding only the merged ones could hand the badge to the route that
    // walks further. Clients show the sum of the walk legs instead.
    walkDistanceM: plan.criteria?.walkDistanceM
      ?? legs.reduce((sum, l) => sum + (l.type === 'TRANSFER' ? l.distanceM : 0), 0)
  }
}
