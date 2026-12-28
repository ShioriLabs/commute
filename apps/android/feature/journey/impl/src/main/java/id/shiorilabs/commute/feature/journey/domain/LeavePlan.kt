package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.core.type.isOffline
import java.time.Instant

/*
 * When to walk out of the door: a port of the web's `commute-card/leave-plan.ts` and
 * `use-leave-plan.ts`.
 */

/** When to walk out of the door, and for what. */
data class LeavePlan(
    val journey: Journey,
    /** Null when a bus comes first, which has no timetable. */
    val leaveAt: Instant?,
    val boardsAt: Instant? = null,
    val arrivalAt: Instant? = null,
    /** [leaveAt] is worked out for a bus, so say "sekitar". */
    val approx: Boolean = false,
    /** Other times to leave for the same route, in the order to show. */
    val others: List<Instant> = emptyList(),
)

private const val OTHERS_SHOWN = 2

/** The first ride's trains. Empty when a bus comes first, even with a timed train after it. */
private fun boardingsOf(journey: Journey): List<JourneyDeparture> {
    val first = journey.rides.firstOrNull()?.departureAt ?: return emptyList()
    return listOf(JourneyDeparture(first, journey.arrivalAt)) + journey.moreDepartures
}

/** From an arrive-by answer: the last chance to leave and still make it. Null when it has gone. */
fun planToArrive(journeys: List<Journey>, now: Instant, minutes: Int): LeavePlan? = journeys
    .filterNot { it.late }
    .mapNotNull { journey ->
        val boardings = boardingsOf(journey)
            .filter { it.departureAt.minusMinutes(minutes) >= now }
            .sortedByDescending { it.departureAt }
        val last = boardings.firstOrNull()
        val leaveBy = journey.leaveBy?.minusMinutes(minutes)
        when {
            last != null -> LeavePlan(
                journey = journey,
                leaveAt = last.departureAt.minusMinutes(minutes),
                boardsAt = last.departureAt,
                arrivalAt = last.arrivalAt,
                others = boardings.drop(1).take(OTHERS_SHOWN).map { it.departureAt.minusMinutes(minutes) },
            )

            leaveBy != null && leaveBy >= now -> LeavePlan(journey, leaveAt = leaveBy, approx = true)

            else -> null
        }
    }
    .maxByOrNull { it.leaveAt!! }

/**
 * The trip that arrives first, leaving at [from] or later. Of two that arrive together, the later
 * one. Without any arrival, the first to leave, then a bus.
 */
fun planToLeave(journeys: List<Journey>, from: Instant, minutes: Int): LeavePlan? {
    val running = journeys.filter { it.resumesAt == null }
    val options = running
        .flatMap { journey -> boardingsOf(journey).map { journey to it } }
        .filter { (_, boarding) -> boarding.departureAt.minusMinutes(minutes) >= from }
    val (journey, best) = options.filter { it.second.arrivalAt != null }
        .minWithOrNull(compareBy<Pair<Journey, JourneyDeparture>> { it.second.arrivalAt }.thenByDescending { it.second.departureAt })
        ?: options.minByOrNull { it.second.departureAt }
        ?: return running.firstOrNull { boardingsOf(it).isEmpty() }?.let { LeavePlan(it, leaveAt = null) }
    return LeavePlan(
        journey = journey,
        leaveAt = best.departureAt.minusMinutes(minutes),
        boardsAt = best.departureAt,
        arrivalAt = best.arrivalAt,
        others = options
            .filter { it.first === journey && it.second.departureAt > best.departureAt }
            .map { it.second.departureAt.minusMinutes(minutes) }
            .sorted()
            .take(OTHERS_SHOWN),
    )
}

/**
 * When to ask again for, once an answer has nothing left: the restart, or when the rider gets to the
 * station if that is later. By slot, so the request holds still.
 */
fun nextAskAt(answered: Boolean, resumesAt: Instant?, reachAt: Instant): Instant? = when {
    resumesAt != null && resumesAt >= reachAt -> resumesAt
    answered || resumesAt != null -> quantiseToSlot(reachAt)
    else -> null
}

/** What the card shows for a commute, and what it has to ask to know it. */
data class LeaveTrip(
    val plan: LeavePlan? = null,
    /** What [plan] was asked with, to open the trip page on the same answer. */
    val departure: Departure? = null,
    /** The last trip that makes the deadline has gone. False when asking failed, since nobody knows. */
    val missed: Boolean = false,
    /** [plan] gets there after the deadline, however it was found. */
    val late: Boolean = false,
    val resumesAt: Instant? = null,
    /** Something was answered, so an empty [plan] means nothing is left rather than a failure. */
    val answered: Boolean = false,
    val isLoading: Boolean = false,
    val isOffline: Boolean = false,
    /** Every departure to keep asking for, in the order needed. */
    val asks: List<Departure> = emptyList(),
)

/**
 * When to leave for a commute: the last trip that makes [arriveBy], or once that is missed, or
 * without one, the trip that arrives first, not leaving before [leaveFrom]. [answerOf] is what each
 * ask has come to; one not asked yet reads as loading, and is in [LeaveTrip.asks].
 *
 * The [minutes] stay on the device; the asks only carry a time.
 */
fun leaveTripOf(
    now: Instant,
    minutes: Int,
    arriveBy: Instant?,
    leaveFrom: Instant?,
    answerOf: (Departure) -> UIState<TripAnswer>?,
): LeaveTrip {
    val asks = LinkedHashSet<Departure>()
    fun ask(departure: Departure?): UIState<TripAnswer>? = departure?.let {
        asks += it
        answerOf(it) ?: UIState.Loading
    }
    fun UIState<TripAnswer>?.journeys(): List<Journey>? = (this as? UIState.Success)?.data?.journeys
    fun UIState<TripAnswer>?.isLoading() = this is UIState.Loading || this is UIState.Idle

    val arriveAsk = arriveBy?.takeIf { it > now }?.let { Departure.ArriveBy(quantiseToSlot(it, ARRIVAL_SLOT_MINUTES)) }
    val arrive = ask(arriveAsk)
    val arrivePlan = arrive.journeys()?.let { planToArrive(it, now, minutes) }

    // No deadline, or no way to make it any more.
    val waiting = leaveFrom != null && leaveFrom > now
    val start = if (waiting) leaveFrom else now
    val reachAt = start.plusMinutes(minutes)
    val leaveAsk = when {
        arrive.isLoading() || arrivePlan != null -> null
        waiting -> Departure.At(quantiseToSlot(reachAt))
        else -> Departure.Now
    }
    val leave = ask(leaveAsk)
    val leavePlan = leave.journeys()?.let { planToLeave(it, start, minutes) }

    // Nothing left: ask for the restart, or for when the rider gets there.
    val resumesAt = if (leavePlan == null) leave.journeys()?.let(::resumeTimeOf) else null
    val nextAsk = if (leaveAsk != null && !leave.isLoading() && leavePlan == null) {
        nextAskAt(answered = leave.journeys() != null, resumesAt = resumesAt, reachAt = reachAt)?.let(Departure::At)
    } else {
        null
    }
    val next = ask(nextAsk)
    val nextPlan = next.journeys()?.let { planToLeave(it, start, minutes) }

    val plan = arrivePlan ?: leavePlan ?: nextPlan
    val answers = listOf(arrive, leave, next)
    return LeaveTrip(
        plan = plan,
        departure = when (plan) {
            null -> null
            arrivePlan -> arriveAsk
            leavePlan -> leaveAsk
            else -> nextAsk
        },
        missed = arriveBy != null && arrivePlan == null && (arriveAsk == null || arrive.journeys() != null),
        late = arriveBy != null && plan?.arrivalAt?.let { it > arriveBy } == true,
        resumesAt = resumesAt,
        answered = answers.any { it is UIState.Success },
        isLoading = plan == null && answers.any { it.isLoading() },
        isOffline = answers.any { it is UIState.Error && it.isOffline() },
        asks = asks.toList(),
    )
}
