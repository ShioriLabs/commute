package id.shiorilabs.commute.feature.journey.domain

import java.time.Instant

/*
 * Reading a journey for display: the web's `fare-sheet/journeys.ts`.
 */

/**
 * Badge order. The engine assigns labels in its own order, which puts price last, and price is
 * what riders scan for first. A fixed order also means two cards never disagree about which shared
 * label leads.
 */
private val LABEL_ORDER = listOf(
    JourneyLabel.CHEAPEST,
    JourneyLabel.FEWEST_CHANGES,
    JourneyLabel.LEAST_WALKING,
    JourneyLabel.SHORTEST_WAIT,
)

fun sortJourneyLabels(labels: Collection<JourneyLabel>): List<JourneyLabel> = LABEL_ORDER.filter { it in labels }

/** How many labels a card wears: a row with four reasons is making none of them. */
const val JOURNEY_LABELS_SHOWN = 2

/** Later trains named under a route's own: enough to see whether missing it costs five minutes or twenty. */
const val NEXT_DEPARTURES_SHOWN = 2

val Journey.rides: List<JourneyLeg.Ride> get() = legs.filterIsInstance<JourneyLeg.Ride>()

/** The first timed ride's departure: when the rider actually boards. */
val Journey.boardsAt: Instant? get() = rides.firstNotNullOfOrNull { it.departureAt }

/** Whether a train or a time to set out is behind the rider, past the grace a late one still gets. */
fun hasLeft(at: Instant, now: Instant): Boolean = at.isBefore(now.minusSeconds(DEPARTED_GRACE_S))

/** What to say above an answer to a deadline nothing can meet: it is too late to go, or no train is early enough. */
sealed interface ArriveByNotice {
    data class Missed(val departureAt: Instant) : ArriveByNotice

    data class MissedBus(val leaveBy: Instant) : ArriveByNotice

    data class Late(val arriveBy: Instant) : ArriveByNotice
}

/** The notice for [journeys] under [arriveBy], or `null` while one of them can still be made. */
fun arriveByNoticeOf(journeys: List<Journey>, arriveBy: Instant?, now: Instant): ArriveByNotice? {
    if (arriveBy == null) return null
    val timed = journeys.filter { it.boardsAt != null }
    val trains = timed.filter { !it.late }.mapNotNull { it.boardsAt }
    val buses = journeys.mapNotNull { it.leaveBy }
    if ((trains + buses).any { !hasLeft(it, now) }) return null
    return when {
        trains.isNotEmpty() -> ArriveByNotice.Missed(trains.max())
        buses.isNotEmpty() -> ArriveByNotice.MissedBus(buses.max())
        timed.isNotEmpty() -> ArriveByNotice.Late(arriveBy)
        else -> null
    }
}

/** Nothing to ride: the whole journey is a walk. */
val Journey.isOnFoot: Boolean get() = legs.isNotEmpty() && legs.all { it is JourneyLeg.Transfer }

/** How far a journey with nothing to ride is (`90 m`), or how long where it isn't all measured; `null` when it has a ride. */
fun walkOnlyLength(journey: Journey): String? {
    if (!journey.isOnFoot) return null
    if (journey.legs.all { it.distanceM > 0 }) return "${journey.legs.sumOf { it.distanceM }} m"
    val walks = journey.legs.flatMap { (it as JourneyLeg.Transfer).steps }.filterIsInstance<ChangeStep.Walk>()
    return if (walks.isEmpty()) null else formatEstimate(walks.sumOf { it.durationS })
}

/** Whether any ride is the day's last service. */
val Journey.isLastTrain: Boolean get() = rides.any { it.lastService }

/** Paid corridor transfers, which the fare breakdown lists beside the operators' segments. */
val Journey.surchargedTransfers: List<JourneyLeg.Transfer>
    get() = legs.filterIsInstance<JourneyLeg.Transfer>().filter { it.fare != null && it.corridorLabel != null }
