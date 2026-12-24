package id.shiorilabs.commute.feature.journey.domain

/** One thing the rider does on a walk between rides. */
sealed interface ChangeStep {

    /** A station's signed door, [out] of it or in. */
    data class Door(val out: Boolean, val ref: String, val name: String?) : ChangeStep

    /** [durationS] stands in for a distance nobody has measured (0). */
    data class Walk(val to: JourneyStop, val distanceM: Int, val durationS: Int?) : ChangeStep

    /** Across the station's tracks to the platform. */
    data class Cross(val via: CrossingVia, val platformCode: String?) : ChangeStep
}

/**
 * A plain walk as its steps in order, as the web lists them (`rowsOf` in `fare-sheet/steps.ts`). The
 * way out comes first, which the ride before it shows on its own card.
 *
 * Built from `/_internal/trips`, which names doors but not taps: a gate without a door on record is
 * left unsaid. `/_internal/otw` says both; see docs/trip-events.md.
 */
fun changeStepsOf(walk: JourneyLeg.Transfer, next: JourneyLeg.Ride?): List<ChangeStep> = buildList {
    walk.fromExit?.let { add(ChangeStep.Door(out = true, it, walk.fromExitName)) }
    add(ChangeStep.Walk(walk.to, walk.distanceM, next?.minChangeS))
    // The trip ends when the last walk arrives, so there is no going in.
    if (next == null) return@buildList
    walk.toExit?.let { add(ChangeStep.Door(out = false, it, walk.toExitName)) }
    next.crossingVia?.let { add(ChangeStep.Cross(it, next.platformCode)) }
}
