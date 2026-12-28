package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.trip.TripChangeHint
import id.shiorilabs.commute.core.trip.TripCrossing
import id.shiorilabs.commute.core.trip.TripDeparture
import id.shiorilabs.commute.core.trip.TripExitSign
import id.shiorilabs.commute.core.trip.TripLeg
import id.shiorilabs.commute.core.trip.TripPlan
import id.shiorilabs.commute.core.trip.TripServiceLine
import id.shiorilabs.commute.core.trip.TripSpotWalk
import id.shiorilabs.commute.core.trip.TripChangeStep
import id.shiorilabs.commute.core.trip.TripStop
import java.time.Duration
import java.time.Instant

/**
 * The journey as trip mode follows it, copied whole so it runs with no network: each stop with its
 * coordinates and its scheduled time where the API gave them. Trip mode fills in missing
 * coordinates from the station directory when it starts.
 */
fun Journey.toTripPlan(): TripPlan = TripPlan(
    legs.map { leg ->
        when (leg) {
            is JourneyLeg.Ride -> TripLeg.Ride(
                line = leg.line,
                operator = leg.operator,
                headsign = leg.headsign,
                platformCode = leg.platformCode,
                stops = leg.stops.mapIndexed { i, stop -> stop.toTripStop(scheduledAt = leg.stopTimes.getOrNull(i)) },
                departureAt = leg.departureAt,
                arrivalAt = leg.arrivalAt,
                tripId = leg.tripId,
                // What the rider would board instead, to say so before a miss; the followed train is not in it.
                nextDepartures = leg.upcomingDepartures
                    .filter { it.tripId != leg.tripId && (leg.departureAt == null || it.departureAt.isAfter(leg.departureAt)) }
                    .map { it.departureAt }
                    .take(NEXT_DEPARTURES_KEPT),
                earlierDepartures = earlierOf(leg),
                minChangeS = leg.minChangeS,
                serviceLines = leg.serviceLines
                    .takeIf { services -> services.any { it.line != leg.line } }
                    ?.map { TripServiceLine(it.line, it.headsign) }
                    .orEmpty(),
                crossingVia = leg.crossingVia?.toTrip(),
                regates = leg.regates,
                spotWalk = leg.spotWalk?.let { TripSpotWalk(it.via.toTrip(), it.durationS) },
                changeHint = when (leg.changeHint) {
                    ChangeHint.ORIGIN_SEAT -> TripChangeHint.ORIGIN_SEAT
                    ChangeHint.SAME_PLATFORM -> TripChangeHint.SAME_PLATFORM
                    null -> null
                },
                carPosition = leg.carPosition,
                carPositionFor = leg.carPositionFor,
                carPositionVaries = leg.carPositionVaries,
            )
            is JourneyLeg.Transfer -> TripLeg.Transfer(
                from = leg.from.toTripStop(),
                to = leg.to.toTripStop(),
                distanceM = leg.distanceM,
                corridorLabel = leg.corridorLabel,
                fromExit = leg.fromExit,
                fromExitSigns = leg.fromExitSigns.map { TripExitSign(it.text, it.stationId) },
                steps = leg.steps.mapNotNull { it.toTrip() },
            )
        }
    },
)

/**
 * The trains due before the followed one, soonest first, the nearest [EARLIER_DEPARTURES_KEPT]: the
 * API's own earlier ones, and with a later train picked in the planner, the one it caught and those
 * between too, for the rider may yet board any of them running late.
 */
private fun earlierOf(leg: JourneyLeg.Ride): List<TripDeparture> {
    val departs = leg.departureAt ?: return emptyList()
    return (leg.earlierDepartures + leg.upcomingDepartures)
        .filter { it.tripId != leg.tripId && it.departureAt.isBefore(departs) }
        .distinctBy { it.tripId }
        .sortedBy { it.departureAt }
        .takeLast(EARLIER_DEPARTURES_KEPT)
        .map { TripDeparture(it.departureAt, it.arrivalAt, it.tripId, it.headsign, it.connectBy) }
}

private fun CrossingVia.toTrip() = when (this) {
    CrossingVia.CROSSING -> TripCrossing.TRACKS
    CrossingVia.CONCOURSE -> TripCrossing.CONCOURSE
}

private fun ChangeStep.toTrip(): TripChangeStep? = when (this) {
    is ChangeStep.Gate -> TripChangeStep.Gate(out, tap, door?.ref, door?.name, fee?.fare, fee?.label)
    is ChangeStep.Walk -> TripChangeStep.Walk(to.name, distanceM, durationS, inside = from.id == to.id)
    // The next ride's, not the walk's (`changeStepsOf`).
    is ChangeStep.Cross -> null
}

private fun JourneyStop.toTripStop(scheduledAt: Instant? = null) =
    TripStop(id = id, name = name, latitude = latitude, longitude = longitude, scheduledAt = scheduledAt)

/** How long before boarding a trip can be started: time to get to the station. */
val TRIP_START_LEAD: Duration = Duration.ofMinutes(30)

/** Where "Mulai perjalanan" stands for a journey. */
sealed interface TripStart {

    data object Ready : TripStart

    /** Boards later than [TRIP_START_LEAD] from now: a trip that early would only wait. */
    data class TooEarly(val boardsAt: Instant) : TripStart

    /** A trip of this very journey is running: the button opens it instead. */
    data object Running : TripStart
}

/**
 * Whether [journey], opened as [route], can start now. Untimed journeys can start whenever; a
 * running trip counts as this journey when it was started from the same pair, route and boarding.
 */
fun tripStartFor(journey: Journey, route: Route.Trip, running: Route.Trip?, now: Instant, force: Boolean = false): TripStart {
    if (running != null && running.fromId == route.fromId && running.toId == route.toId &&
        running.journeyKey == route.journeyKey && running.boardingClock == route.boardingClock
    ) {
        return TripStart.Running
    }
    // "Paksa OTW" (Pengaturan → Developer): try a journey out without waiting for its train.
    if (force) return TripStart.Ready
    val boardsAt = boardsAtOf(journey) ?: return TripStart.Ready
    return if (Duration.between(now, boardsAt) > TRIP_START_LEAD) TripStart.TooEarly(boardsAt) else TripStart.Ready
}

/**
 * The fare a card touched to the trip page is held against, `null` when none should be: a journey
 * with nothing to start, a fare not known, one not paid by card, or a trip already running, where the
 * phone must not be reading anything at the gate.
 */
fun cardFareFor(journey: Journey, start: TripStart?, payment: PaymentMethod?): Int? {
    if (start == null || start == TripStart.Running || payment != PaymentMethod.STORED_VALUE) return null
    return journey.totalFare
}

/** How many later trains a trip keeps: the live screen lists four, the compact surfaces name two. */
private const val NEXT_DEPARTURES_KEPT = 4

/** How many earlier trains a ride keeps: the API lists a few minutes' worth, a planner pick a few more. */
private const val EARLIER_DEPARTURES_KEPT = 6
