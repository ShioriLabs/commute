package id.shiorilabs.commute.feature.journey.data.impl

import id.shiorilabs.commute.core.model.models.FareLegDeparture
import id.shiorilabs.commute.core.model.models.OtwAlightStep
import id.shiorilabs.commute.core.model.models.OtwBoardStep
import id.shiorilabs.commute.core.model.models.OtwDeparturesByBoard
import id.shiorilabs.commute.core.model.models.OtwEnterStep
import id.shiorilabs.commute.core.model.models.OtwExitStep
import id.shiorilabs.commute.core.model.models.OtwJourney
import id.shiorilabs.commute.core.model.models.OtwResult
import id.shiorilabs.commute.core.model.models.OtwRideStep
import id.shiorilabs.commute.core.model.models.OtwStayStep
import id.shiorilabs.commute.core.model.models.OtwStep
import id.shiorilabs.commute.core.model.models.OtwTap
import id.shiorilabs.commute.core.model.models.OtwTapStep
import id.shiorilabs.commute.core.model.models.OtwWalkStep
import id.shiorilabs.commute.feature.journey.domain.ChangeHint
import id.shiorilabs.commute.feature.journey.domain.ChangeStep
import id.shiorilabs.commute.feature.journey.domain.CrossingVia
import id.shiorilabs.commute.feature.journey.domain.ExitDoor
import id.shiorilabs.commute.feature.journey.domain.ExitSignLine
import id.shiorilabs.commute.feature.journey.domain.FareSegment
import id.shiorilabs.commute.feature.journey.domain.Fee
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyDeparture
import id.shiorilabs.commute.feature.journey.domain.JourneyEstimate
import id.shiorilabs.commute.feature.journey.domain.JourneyLabel
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.LegDeparture
import id.shiorilabs.commute.feature.journey.domain.ServiceLine
import id.shiorilabs.commute.feature.journey.domain.SpotWalk
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import java.time.Instant
import java.time.OffsetDateTime
import kotlin.math.roundToInt
import id.shiorilabs.commute.core.model.models.ExitRef as ExitRefDto
import id.shiorilabs.commute.core.model.models.FareSegment as FareSegmentDto
import id.shiorilabs.commute.core.model.models.FareStation as FareStationDto

internal fun OtwResult.toTripAnswer(): TripAnswer = TripAnswer(
    from = from.toStop(),
    to = to.toStop(),
    journeys = journeys.map { it.toJourney() },
    arriveBy = arriveBy?.toInstantOrNull(),
)

/*
 * The API answers with what the rider does in order (docs/trip-events.md). This is the only place
 * that walks that list: each time on board becomes a ride leg, and everything between two rides one
 * transfer leg that keeps its steps.
 */

private fun OtwJourney.toJourney(): Journey {
    val legs = LegBuilder(departures?.byBoard.orEmpty().associateBy { it.step }).build(steps)
    return Journey(
        legs = legs.map { it.leg },
        segments = segments.map { it.toSegment() },
        totalFare = totalFare?.roundToInt(),
        totalDistanceM = totalDistanceM.roundToInt(),
        transferCount = transferCount.roundToInt(),
        // The API only ever adds labels; one this version does not know is dropped, not shown raw.
        labels = labels.mapNotNull { label -> JourneyLabel.entries.firstOrNull { it.name == label } },
        boardings = boardings.roundToInt(),
        // The API merges back-to-back walks into one rounded-up leg but keeps `walkDistanceM` raw for
        // comparing routes; summing the legs is what makes the recap read like the rows under it.
        walkDistanceM = legs.sumOf { (it.leg as? JourneyLeg.Transfer)?.distanceM ?: 0 },
        arrivalAt = arrivalAt?.toInstantOrNull(),
        resumesAt = departures?.resumesAt?.toInstantOrNull(),
        moreDepartures = departures?.more.orEmpty().mapNotNull { d ->
            d.departureAt.toInstantOrNull()?.let { JourneyDeparture(it, d.arrivalAt?.toInstantOrNull()) }
        },
        estimate = estimate?.let { JourneyEstimate(it.durationS.roundToInt(), it.fromS.roundToInt(), legs.map { leg -> leg.estimatedS }) },
        key = key,
        late = late == true,
        leaveBy = leaveBy?.toInstantOrNull(),
    )
}

/** A leg, and how long a ride with no timetable probably takes. */
private class BuiltLeg(val leg: JourneyLeg, val estimatedS: Int? = null)

private class LegBuilder(private val choices: Map<String, OtwDeparturesByBoard>) {

    private val legs = mutableListOf<BuiltLeg>()

    /** What the rider has done since getting off, or since setting out. */
    private val pending = mutableListOf<OtwStep>()

    fun build(steps: List<OtwStep>): List<BuiltLeg> {
        var board: OtwBoardStep? = null
        val runs = mutableListOf<OtwRideStep>()
        var stay: OtwStayStep? = null
        for (step in steps) {
            when (step) {
                is OtwBoardStep -> {
                    board = step
                    runs.clear()
                    stay = null
                }
                is OtwRideStep -> runs += step
                is OtwStayStep -> stay = step
                is OtwAlightStep -> {
                    board?.takeIf { runs.isNotEmpty() }?.let { addRide(it, runs, stay, step) }
                    board = null
                }
                is OtwEnterStep, is OtwExitStep, is OtwTapStep, is OtwWalkStep -> pending += step
            }
        }
        addTransfer(ends = true)
        return legs
    }

    /** The walk to another station, when there is one, with all that is done on the way. */
    private fun addTransfer(ends: Boolean) {
        val starts = legs.isEmpty()
        val between = pending.filterIsInstance<OtwWalkStep>().filter { it.from.id != it.to.id }
        if (between.isNotEmpty()) {
            val doorOut = pending.firstNotNullOfOrNull { it as? OtwExitStep }?.exit
            val steps = pending.mapIndexedNotNull { index, step ->
                // Tapping in to start and out to finish goes without saying; a door is worth naming.
                step.toChangeStep(implied = (starts && index == 0) || (ends && index == pending.lastIndex))
            }
            val fee = steps.firstNotNullOfOrNull { (it as? ChangeStep.Gate)?.fee }
            legs += BuiltLeg(
                JourneyLeg.Transfer(
                    from = between.first().from.toStop(),
                    to = between.last().to.toStop(),
                    distanceM = steps.sumOf { (it as? ChangeStep.Walk)?.distanceM ?: 0 },
                    fare = fee?.fare,
                    corridorLabel = fee?.label,
                    fromExit = doorOut?.ref,
                    fromExitSigns = doorOut?.signs.orEmpty().map { ExitSignLine(it.text, it.stationId) },
                    steps = steps,
                ),
            )
        }
        pending.clear()
    }

    private fun addRide(board: OtwBoardStep, runs: List<OtwRideStep>, stay: OtwStayStep?, alight: OtwAlightStep) {
        // Across the platforms: after a walk here from another station it belongs to that change,
        // else it is the change.
        val across = pending.firstNotNullOfOrNull { step -> (step as? OtwWalkStep)?.takeIf { it.via != null } }
        // The API may add ways round; one this version does not know is said nothing about.
        val via = CrossingVia.entries.firstOrNull { it.name == across?.via }
        val regates = pending.any { it is OtwTapStep }
        val onTheSpot = legs.isNotEmpty() && pending.none { it is OtwWalkStep && it.from.id != it.to.id }
        addTransfer(ends = false)

        val first = runs.first()
        // A run starts at the stop the one before it ended on.
        val stops = runs.flatMapIndexed { i, run -> if (i == 0) run.stops else run.stops.drop(1) }
        val times = runs.flatMapIndexed { i, run -> run.stopTimes.orEmpty().drop(if (i == 0) 0 else 1) }
        val choice = choices[board.id]
        val ride = JourneyLeg.Ride(
            line = first.line,
            operator = first.operator,
            from = board.station.toStop(),
            to = alight.station.toStop(),
            stationCount = stops.size,
            stops = stops.map { it.toStop() },
            headsign = first.headsign,
            distanceM = runs.sumOf { it.distanceM }.roundToInt(),
            serviceLines = first.serviceLines?.map { ServiceLine(it.line, it.headsign) } ?: listOf(ServiceLine(first.line, first.headsign)),
            departureAt = board.at?.toInstantOrNull(),
            arrivalAt = alight.at?.toInstantOrNull(),
            lastService = board.lastService == true,
            platformCode = board.platform,
            // Index-aligned with the stops or no use at all: a list that doesn't line up is dropped.
            stopTimes = times.takeIf { it.size == stops.size }?.map { it?.toInstantOrNull() }.orEmpty(),
            tripId = board.tripId,
            upcomingDepartures = choice?.upcoming.orEmpty().mapNotNull { it.toDeparture() },
            earlierDepartures = choice?.earlier.orEmpty().mapNotNull { it.toDeparture() },
            minChangeS = choice?.minChangeS?.roundToInt(),
            crossingVia = via.takeUnless { onTheSpot },
            continuesAs = stay?.station?.toStop(),
            changeHint = ChangeHint.entries.firstOrNull { it.name == board.hint },
            carPosition = board.carPosition,
            carPositionFor = board.carPositionFor,
            carPositionVaries = !board.carPositionWindows.isNullOrEmpty(),
            regates = onTheSpot && regates,
            spotWalk = if (onTheSpot && via != null && across != null) SpotWalk(via, across.durationS.roundToInt()) else null,
        )
        val estimatedS = if (board.at == null && runs.all { it.durationS != null }) runs.sumOf { it.durationS ?: 0.0 }.roundToInt() else null
        legs += BuiltLeg(ride, estimatedS)
    }
}

/** `null` for what isn't worth saying: a gate with neither tap nor door, or one that is [implied]. */
private fun OtwStep.toChangeStep(implied: Boolean): ChangeStep? = when (this) {
    is OtwExitStep -> gate(out = true, tap, exit, implied)
    is OtwEnterStep -> gate(out = false, tap, exit, implied)
    // A walk across the tracks is the next ride's: it depends on the train picked.
    is OtwWalkStep -> if (via != null) null else ChangeStep.Walk(from.toStop(), to.toStop(), (distanceM ?: 0.0).roundToInt(), durationS.roundToInt())
    else -> null
}

private fun gate(out: Boolean, tap: OtwTap?, exit: ExitRefDto?, implied: Boolean): ChangeStep.Gate? {
    val fee = tap?.surcharge?.let { Fee(it.fare.roundToInt(), it.label) }
    if (fee == null && exit == null && (implied || tap == null)) return null
    return ChangeStep.Gate(out = out, tap = tap != null, door = exit?.let { ExitDoor(it.ref, it.name) }, fee = fee)
}

private fun FareLegDeparture.toDeparture(): LegDeparture? {
    val departure = departureAt.toInstantOrNull() ?: return null
    val arrival = arrivalAt.toInstantOrNull() ?: return null
    return LegDeparture(departure, arrival, tripId, line, headsign, connectBy = connectBy?.toInstantOrNull())
}

private fun FareSegmentDto.toSegment(): FareSegment = FareSegment(
    operator = `operator`,
    from = from.toStop(),
    to = to.toStop(),
    fare = fare?.roundToInt(),
    fareLabel = fareLabel,
)

private fun FareStationDto.toStop(): JourneyStop = JourneyStop(id = id, name = name, latitude = latitude, longitude = longitude)

/** The API stamps `+07:00`; a malformed time is dropped, as an untimed leg would be. */
private fun String.toInstantOrNull(): Instant? = runCatching { OffsetDateTime.parse(this).toInstant() }.getOrNull()
