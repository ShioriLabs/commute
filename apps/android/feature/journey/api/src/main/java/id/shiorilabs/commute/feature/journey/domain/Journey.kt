package id.shiorilabs.commute.feature.journey.domain

import java.time.Instant

/** A station as a trip answer names it. */
data class JourneyStop(
    /** `OPERATOR-CODE`. */
    val id: String,
    val name: String,
    /** Where it is, when the API knows: trip mode confirms a rider's stop from a fix near it. */
    val latitude: Double? = null,
    val longitude: Double? = null,
)

/** The answer for one station pair: every journey worth choosing between, best first. */
data class TripAnswer(
    val from: JourneyStop,
    val to: JourneyStop,
    val journeys: List<Journey>,
    /** The deadline asked for; `null` on an answer to when to leave. */
    val arriveBy: Instant? = null,
)

/**
 * One way of getting there, priced. `legs` is the trip as the rider makes it; `segments` is how the
 * fare is charged, which is not one to one with the legs.
 */
data class Journey(
    val legs: List<JourneyLeg>,
    val segments: List<FareSegment>,
    /** Rupiah; `null` when one of the fares is unknown. */
    val totalFare: Int?,
    val totalDistanceM: Int,
    /** Changes of vehicle, from the rider's side. */
    val transferCount: Int,
    val labels: List<JourneyLabel>,
    /** Times boarding; a same-platform change counts here but is not a transfer. */
    val boardings: Int,
    /** The sum of the [JourneyLeg.Transfer] legs, which the API rounds up and merges, so it matches the rows. */
    val walkDistanceM: Int,
    /** Only when every ride leg is timetabled, so never for a journey with TransJakarta in it. */
    val arrivalAt: Instant?,
    /**
     * When this route first runs again, set only when it is timetabled but tonight's service is
     * over: the one reason besides a missing timetable that a journey comes back untimed. Home's
     * saved pairs say "Udahan · mulai lagi" with it rather than offer a journey nobody can take.
     */
    val resumesAt: Instant? = null,
    /**
     * This route's other boardings in the next hour, soonest first, not counting the one the legs
     * show. With a deadline they are the earlier ones, nearest first. Empty when the route is untimed.
     */
    val moreDepartures: List<JourneyDeparture> = emptyList(),
    /** Only on a journey with TransJakarta in it, which has no published times to read a duration off. */
    val estimate: JourneyEstimate? = null,
    /** The route's share key, as the API and the web's `?j=` name it; `null` on a journey not from the API. */
    val key: String? = null,
    /** With a deadline: no train on this route gets there in time, and the times are the day's first. */
    val late: Boolean = false,
    /**
     * With a deadline, on a journey that opens with a bus: about when to set out, with some to
     * spare for a late one. Not a bus's time, so always said with "sekitar".
     */
    val leaveBy: Instant? = null,
)

/** How long a TransJakarta journey probably takes, from observed bus run times, not from a timetable. */
data class JourneyEstimate(
    /** Seconds from the asked-for time to arriving, walking and the average wait included. */
    val durationS: Int,
    /** Seconds from the asked-for time to the first boarding when a timed ride opens the journey, else 0. */
    val fromS: Int,
    /** Index-aligned with the legs: seconds on board a TransJakarta leg, `null` on any other. */
    val rideS: List<Int?>,
)

/** Another boarding of the same route; [arrivalAt] only when every ride leg is timetabled. */
data class JourneyDeparture(
    val departureAt: Instant,
    val arrivalAt: Instant? = null,
)

/** One vehicle that runs a whole ride leg, to choose between with its siblings. */
data class LegDeparture(
    val departureAt: Instant,
    val arrivalAt: Instant,
    /** Compare, never parse. */
    val tripId: String,
    /** `OPERATOR:CODE`; may differ from the leg's own line on a shared trunk. */
    val line: String,
    val headsign: String? = null,
    /**
     * The latest the ride before may arrive and still make this train. Only behind a level crossing
     * inside a station (Sudirman's), where whether it is open depends on the clock and the change
     * allowance can't say; when present it wins over [JourneyLeg.Ride.minChangeS].
     */
    val connectBy: Instant? = null,
)

/** How the rider reaches a ride's platform across a station's tracks: over the level crossing, or round by the concourse while it is shut. */
enum class CrossingVia { CROSSING, CONCOURSE }

/** A change of platform inside one station. */
data class SpotWalk(val via: CrossingVia, val durationS: Int)

/** `ORIGIN_SEAT`: the next train starts here, so a seat is likelier. `SAME_PLATFORM`: it comes in where the rider stands. */
enum class ChangeHint { ORIGIN_SEAT, SAME_PLATFORM }

sealed interface JourneyLeg {

    val from: JourneyStop
    val to: JourneyStop
    val distanceM: Int

    data class Ride(
        /** `OPERATOR:CODE`. */
        val line: String,
        val operator: String,
        override val from: JourneyStop,
        override val to: JourneyStop,
        /** Stations passed, both ends included. */
        val stationCount: Int,
        /** Every stop in order, boarding to alighting. */
        val stops: List<JourneyStop>,
        val headsign: String?,
        override val distanceM: Int,
        /**
         * The lines that run this stretch, primary first; any of them gets there. Just [line] with
         * its [headsign] when the track is not shared.
         */
        val serviceLines: List<ServiceLine>,
        val departureAt: Instant?,
        val arrivalAt: Instant?,
        /** The day's last service from [from] to [to]. */
        val lastService: Boolean,
        /** Field-verified boarding platform, stored bare (`3/4`). */
        val platformCode: String?,
        /**
         * The boarded trip's time at each of [stops], index-aligned; a `null` is a stop it passes
         * with no recorded time. Empty when the leg isn't timetabled.
         */
        val stopTimes: List<Instant?> = emptyList(),
        /** Which vehicle run this is, to compare and never to parse; only on a timetabled leg. */
        val tripId: String? = null,
        /** Trains that can be boarded for this leg, soonest first; the first is [tripId]'s. Empty when untimed. */
        val upcomingDepartures: List<LegDeparture> = emptyList(),
        /**
         * Trains due shortly before [tripId]'s, soonest first, that may still be at the platform
         * because trains run late. Kept apart so [upcomingDepartures] still leads with the caught one.
         */
        val earlierDepartures: List<LegDeparture> = emptyList(),
        /** The engine's shortest change into this leg in seconds, at the rider's pace; `null` on the first ride. */
        val minChangeS: Int? = null,
        /** Boarded across a level crossing: which way round, for the trains as timed. `null` everywhere else. */
        val crossingVia: CrossingVia? = null,
        /** Where the train changes number and runs on, the rider staying aboard. */
        val continuesAs: JourneyStop? = null,
        /** Why a same-line change is made here: the second ride only. */
        val changeHint: ChangeHint? = null,
        /** The thirds of the train to board for a short way at [to]: 1 front, 2 middle, 4 back, added up. */
        val carPosition: Int? = null,
        /** What [carPosition] is close to: a door (`LRTJBDB-SET:A`) or a change (`transfer:B`). */
        val carPositionFor: String? = null,
        /** [carPosition] is for this train alone: the best car here changes with the hour. */
        val carPositionVaries: Boolean = false,
        /** Out of one set of gates and into the next to change here, without leaving the station (KRL to KA Bandara). */
        val regates: Boolean = false,
        /** The walk between platforms to change here, where it is known. */
        val spotWalk: SpotWalk? = null,
    ) : JourneyLeg

    data class Transfer(
        override val from: JourneyStop,
        override val to: JourneyStop,
        override val distanceM: Int,
        /** Only on a paid corridor. */
        val fare: Int?,
        val corridorLabel: String?,
        /** The signed name of the exit the walk leaves [from] by (`D`), only where it is on record. */
        val fromExit: String? = null,
        /** That exit's board, its entries as printed; empty until transcribed. */
        val fromExitSigns: List<ExitSignLine> = emptyList(),
        /** Everything done on the way, gates included, in order. */
        val steps: List<ChangeStep> = emptyList(),
    ) : JourneyLeg
}

data class ExitSignLine(
    val text: String,
    /** `OPERATOR-CODE` of the station or halte the text names, when it names one. */
    val stationId: String?,
)

data class ServiceLine(
    /** `OPERATOR:CODE`. */
    val line: String,
    val headsign: String?,
)

data class FareSegment(
    val operator: String,
    val from: JourneyStop,
    val to: JourneyStop,
    val fare: Int?,
    /** Why the fare is an odd one, such as a promo day's Rp1. */
    val fareLabel: String? = null,
)

/**
 * Why a journey is offered. A label the app does not know yet is dropped on the way in rather than
 * shown raw.
 */
enum class JourneyLabel { CHEAPEST, FEWEST_CHANGES, LEAST_WALKING, SHORTEST_WAIT }
