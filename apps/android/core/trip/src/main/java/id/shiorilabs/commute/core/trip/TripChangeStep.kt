package id.shiorilabs.commute.core.trip

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * One thing done on a walk between rides, as the trip details list it (the journey's `ChangeStep`):
 * only for drawing, trip mode never follows them. Crossing to the platform is the ride's
 * ([TripLeg.Ride.crossingVia]), as it depends on the train.
 */
@Serializable
sealed interface TripChangeStep {

    /** A station's gates, [out] of it or in. [tap] false is a way through that takes none; [door] is the signed exit, where it is on record. */
    @Serializable
    @SerialName("GATE")
    data class Gate(
        val out: Boolean,
        val tap: Boolean,
        val door: String? = null,
        /** The street or landmark [door] opens onto. */
        val doorName: String? = null,
        /** What passing through costs on top of the rides, in rupiah, and what for. */
        val fee: Int? = null,
        val feeLabel: String? = null,
    ) : TripChangeStep

    /** On foot to [toName], or [inside] it for a paid corridor. [distanceM] is 0 where nobody has measured. */
    @Serializable
    @SerialName("WALK")
    data class Walk(
        val toName: String,
        val distanceM: Int,
        val durationS: Int,
        val inside: Boolean = false,
    ) : TripChangeStep
}

/** How a platform is reached across a station's tracks: over the level crossing, or round by the concourse while it is shut. */
@Serializable
enum class TripCrossing { TRACKS, CONCOURSE }

/** The walk between platforms to change inside one station. */
@Serializable
data class TripSpotWalk(val via: TripCrossing, val durationS: Int)

/** Why a same-line change is made: the next train starts there, or comes in where the rider stands. */
@Serializable
enum class TripChangeHint { ORIGIN_SEAT, SAME_PLATFORM }

/**
 * The plan without what only held for the trains it had, now that ride [from] is on another one: the
 * level crossing's state on the way to the rides after it, as the rider gets there at another time,
 * and a best car that changes with the hour. Ride [from]'s own crossing is behind the rider.
 */
fun TripPlan.withoutTrainBoundSteps(from: Int): TripPlan = TripPlan(
    legs.mapIndexed { index, leg ->
        if (leg !is TripLeg.Ride || index < from) return@mapIndexed leg
        val car = if (leg.carPositionVaries) leg.copy(carPosition = null, carPositionFor = null, carPositionVaries = false) else leg
        if (index == from) car else car.copy(crossingVia = null, spotWalk = car.spotWalk?.takeIf { it.via != TripCrossing.TRACKS })
    },
)

/**
 * This way on, asked for from [ride]'s station because [ride] was missed: how that station is changed
 * in is kept from [ride], as an answer starting there can't know the rider came in by train. Only for
 * a train of the same line; another may leave from elsewhere.
 */
fun TripPlan.boardedAfter(ride: TripLeg.Ride): TripPlan {
    val first = legs.firstOrNull() as? TripLeg.Ride ?: return this
    if (first.line != ride.line || first.stops.first().id != ride.stops.first().id) return this
    val kept = first.copy(regates = ride.regates, spotWalk = ride.spotWalk?.takeIf { it.via != TripCrossing.TRACKS })
    return TripPlan(listOf(kept) + legs.drop(1))
}
