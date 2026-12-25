package id.shiorilabs.commute.feature.journey.domain

/**
 * What the rider does on [walk] and on to [next]'s platform, in order. The crossing is the ride's,
 * as which way round it is depends on the train picked.
 */
fun changeStepsOf(walk: JourneyLeg.Transfer, next: JourneyLeg.Ride?): List<ChangeStep> =
    walk.steps + listOfNotNull(next?.crossingVia?.let { ChangeStep.Cross(it, next.platformCode) })

/** The way out of the station a ride ends at, which its own card shows. A gate with a fee stays with the walk. */
fun exitAfterRide(walk: JourneyLeg.Transfer): ChangeStep.Gate? =
    (walk.steps.firstOrNull() as? ChangeStep.Gate)?.takeIf { it.out && it.fee == null }
