package id.shiorilabs.commute.feature.journey.data.impl

import id.shiorilabs.commute.core.model.models.FareJourney
import id.shiorilabs.commute.core.model.models.FareLegDeparture
import id.shiorilabs.commute.core.model.models.FareRideLeg
import id.shiorilabs.commute.core.model.models.FareTransferLeg
import id.shiorilabs.commute.core.model.models.TripResult
import id.shiorilabs.commute.feature.journey.domain.ChangeHint
import id.shiorilabs.commute.feature.journey.domain.CrossingVia
import id.shiorilabs.commute.feature.journey.domain.ExitSignLine
import id.shiorilabs.commute.feature.journey.domain.FareSegment
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyEstimate
import id.shiorilabs.commute.feature.journey.domain.JourneyLabel
import id.shiorilabs.commute.feature.journey.domain.JourneyDeparture
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.LegDeparture
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.ServiceLine
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import java.time.Instant
import java.time.OffsetDateTime
import kotlin.math.roundToInt
import id.shiorilabs.commute.core.model.models.FareSegment as FareSegmentDto
import id.shiorilabs.commute.core.model.models.FareStation as FareStationDto

internal fun TripResult.toTripAnswer(): TripAnswer = TripAnswer(
    from = from.toStop(),
    to = to.toStop(),
    journeys = journeys.map { it.toJourney() },
)

private fun FareJourney.toJourney(): Journey {
    val mapped = legs.map { leg ->
        when (leg) {
            is FareRideLeg -> leg.toRide()
            is FareTransferLeg -> leg.toTransfer()
        }
    }
    return toJourney(mapped, transferMeters = mapped.filterIsInstance<JourneyLeg.Transfer>().sumOf { it.distanceM })
}

private fun FareJourney.toJourney(mapped: List<JourneyLeg>, transferMeters: Int): Journey = Journey(
    legs = mapped,
    segments = segments.map { it.toSegment() },
    totalFare = totalFare?.roundToInt(),
    totalDistanceM = totalDistanceM.roundToInt(),
    transferCount = transferCount.roundToInt(),
    // The API only ever adds labels; one this version does not know is dropped, not shown raw.
    labels = labels.mapNotNull { label -> JourneyLabel.entries.firstOrNull { it.name == label } },
    boardings = boardings.roundToInt(),
    // The API merges back-to-back walks into one rounded-up leg but keeps `walkDistanceM` raw for
    // comparing routes; summing the legs is what makes the recap read like the rows under it.
    walkDistanceM = if (legs.isEmpty()) walkDistanceM.roundToInt() else transferMeters,
    arrivalAt = arrivalAt?.toInstantOrNull(),
    resumesAt = resumesAt?.toInstantOrNull(),
    moreDepartures = moreDepartures.orEmpty().mapNotNull { d ->
        d.departureAt.toInstantOrNull()?.let { JourneyDeparture(it, d.arrivalAt?.toInstantOrNull()) }
    },
    estimate = estimate?.let { JourneyEstimate(it.durationS.roundToInt(), it.fromS.roundToInt(), it.rideS.map { s -> s?.roundToInt() }) },
)

private fun FareRideLeg.toRide(): JourneyLeg.Ride = JourneyLeg.Ride(
    line = line,
    operator = `operator`,
    from = from.toStop(),
    to = to.toStop(),
    stationCount = stationCount.roundToInt(),
    stops = stops.map { it.toStop() },
    headsign = headsign,
    distanceM = distanceM.roundToInt(),
    serviceLines = serviceLines?.map { ServiceLine(it.line, it.headsign) } ?: listOf(ServiceLine(line, headsign)),
    departureAt = departureAt?.toInstantOrNull(),
    arrivalAt = arrivalAt?.toInstantOrNull(),
    lastService = lastService == true,
    platformCode = platformCode,
    // Index-aligned with the stops or no use at all: a list that doesn't line up is dropped.
    stopTimes = stopTimes?.takeIf { it.size == stops.size }?.map { it?.toInstantOrNull() }.orEmpty(),
    tripId = tripId,
    upcomingDepartures = upcomingDepartures.orEmpty().mapNotNull { it.toDeparture() },
    earlierDepartures = earlierDepartures.orEmpty().mapNotNull { it.toDeparture() },
    minChangeS = minChangeS?.roundToInt(),
    // The API may add ways round; one this version does not know is said nothing about.
    crossingVia = CrossingVia.entries.firstOrNull { it.name == crossingVia },
    continuesAs = continuesAs?.station?.toStop(),
    changeHint = ChangeHint.entries.firstOrNull { it.name == changeHint },
    carPosition = carPosition,
    carPositionFor = carPositionFor,
)

private fun FareLegDeparture.toDeparture(): LegDeparture? {
    val departure = departureAt.toInstantOrNull() ?: return null
    val arrival = arrivalAt.toInstantOrNull() ?: return null
    return LegDeparture(departure, arrival, tripId, line, headsign, connectBy = connectBy?.toInstantOrNull())
}

private fun FareTransferLeg.toTransfer(): JourneyLeg.Transfer = JourneyLeg.Transfer(
    from = from.toStop(),
    to = to.toStop(),
    distanceM = distanceM.roundToInt(),
    fare = fare?.roundToInt(),
    corridorLabel = corridorLabel,
    fromExit = fromExit?.ref,
    fromExitSigns = fromExit?.signs.orEmpty().map { ExitSignLine(it.text, it.stationId) },
    fromExitName = fromExit?.name,
    toExit = toExit?.ref,
    toExitName = toExit?.name,
)

private fun FareSegmentDto.toSegment(): FareSegment = FareSegment(
    operator = `operator`,
    from = from.toStop(),
    to = to.toStop(),
    fare = fare?.roundToInt(),
)

private fun FareStationDto.toStop(): JourneyStop = JourneyStop(id = id, name = name, latitude = latitude, longitude = longitude)

/** The API stamps `+07:00`; a malformed time is dropped, as an untimed leg would be. */
private fun String.toInstantOrNull(): Instant? = runCatching { OffsetDateTime.parse(this).toInstant() }.getOrNull()
