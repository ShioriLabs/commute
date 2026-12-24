package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.time.JAKARTA
import id.shiorilabs.commute.core.time.ServiceDayName
import id.shiorilabs.commute.core.time.serviceDayOf
import java.time.Instant
import java.time.LocalTime

/*
 * Where on the train to board: the web's `fare-sheet/car-position.ts`. Sources and doubts are in
 * docs/best-car-position.md.
 */

/** The bits of a car position: thirds of the train, front being the end that leads. */
object CarThird {
    const val FRONT = 1
    const val MIDDLE = 2
    const val BACK = 4
}

/**
 * The doors whose best car changes with the hour: those with windows in `CAR_POSITIONS`
 * (apps/constants), by hand because `/trips` leaves the windows out of a timed answer. Goes once the
 * app reads `/_internal/otw`, which sends them.
 */
internal val HOURLY_CAR_POSITIONS = setOf("LRTJBDB-SET:A")

private class WomenOnlyRule(
    val ends: Int,
    /** How much of its third of the train one car is. */
    val share: Float,
    /** Not on weekends and public holidays. */
    val weekdays: Boolean = false,
    /** Narrows it further, from (included) to (not). */
    val hours: List<Pair<LocalTime, LocalTime>> = emptyList(),
)

// LRT Jakarta has none.
private val WOMEN_ONLY = mapOf(
    "KCI" to WomenOnlyRule(CarThird.FRONT or CarThird.BACK, share = 0.27f),
    "MRTJ" to WomenOnlyRule(
        ends = CarThird.FRONT or CarThird.BACK,
        share = 0.5f,
        weekdays = true,
        hours = listOf(LocalTime.of(7, 0) to LocalTime.of(9, 0), LocalTime.of(17, 0) to LocalTime.of(19, 0)),
    ),
    "LRTJBDB" to WomenOnlyRule(CarThird.BACK, share = 0.5f, weekdays = true),
)

private fun WomenOnlyRule.applies(at: Instant): Boolean {
    val local = at.atZone(JAKARTA).toLocalDateTime()
    if (weekdays && serviceDayOf(local) != ServiceDayName.WD) return false
    val clock = local.toLocalTime()
    return hours.isEmpty() || hours.any { (from, to) -> clock >= from && clock < to }
}

/** The women-only cars among the ones advised. */
data class WomenOnlyCars(
    /** [CarThird] bits. */
    val ends: Int,
    val share: Float,
    /** The rule is for the last car alone, not both ends. */
    val lastOnly: Boolean,
)

/** The women-only cars [ride]'s advice includes while the rider is on board; `null` when none, or when there is no time to tell. */
fun womenOnlyCars(ride: JourneyLeg.Ride): WomenOnlyCars? {
    val rule = WOMEN_ONLY[ride.operator] ?: return null
    val ends = (ride.carPosition ?: 0) and rule.ends
    if (ends == 0) return null
    if (rule.weekdays && listOfNotNull(ride.departureAt, ride.arrivalAt).none { rule.applies(it) }) return null
    return WomenOnlyCars(ends, rule.share, lastOnly = rule.ends == CarThird.BACK)
}

/** What a car position is good for. */
sealed interface CarPositionReason {

    /** Close to the door signed [ref]. */
    data class Exit(val ref: String) : CarPositionReason

    /** Close to the next train. */
    data object Change : CarPositionReason
}

fun carPositionReason(target: String?): CarPositionReason? = when {
    target.isNullOrEmpty() -> null
    target.startsWith("transfer:") -> CarPositionReason.Change
    else -> CarPositionReason.Exit(target.substringAfter(':'))
}
