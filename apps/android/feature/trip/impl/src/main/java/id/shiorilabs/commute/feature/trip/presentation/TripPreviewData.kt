package id.shiorilabs.commute.feature.trip.presentation

import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.trip.FinishReason
import id.shiorilabs.commute.core.trip.TripChangeHint
import id.shiorilabs.commute.core.trip.TripCrossing
import id.shiorilabs.commute.core.trip.TripEngine
import id.shiorilabs.commute.core.trip.TripExitSign
import id.shiorilabs.commute.core.trip.TripLeg
import id.shiorilabs.commute.core.trip.TripPhase
import id.shiorilabs.commute.core.trip.TripPlan
import id.shiorilabs.commute.core.trip.TripSpotWalk
import id.shiorilabs.commute.core.trip.TripChangeStep
import id.shiorilabs.commute.core.trip.TripStop
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.trip.ActiveTrip
import id.shiorilabs.commute.feature.trip.runtime.FinishedTrip
import java.time.Instant

/** Sample trips for the trip `@Preview`s: Bogor to Sudirman by Commuter Line, one change at Manggarai. */
internal object TripPreviewData {

    val lines = mapOf(
        "KCI:BOO" to LineInfo("Commuter Line Bogor", "B", "#E4002B", "KCI"),
        "KCI:CKR" to LineInfo("Commuter Line Cikarang", "C", "#00A9E0", "KCI"),
        "KCI:A" to LineInfo("Commuter Line Bandara", "A", "#0066B3", "KCI"),
        "LRTJBDB:BK" to LineInfo("LRT Jabodebek Lin Bekasi", "BK", "#0F9D58", "LRTJBDB"),
    )

    val stationLines = mapOf(
        "KCI-MRI" to listOf("KCI:BOO", "KCI:CKR"),
        "KCI-SUD" to listOf("KCI:CKR"),
    )

    private val origin = Route.Trip(fromId = "KCI-BOO", toId = "KCI-SUD", journeyKey = "B.BOO-MRI|C.MRI-SUD")

    private fun stop(id: String, name: String, k: Int, at: Instant) =
        TripStop(id, name, -6.60 + 0.045 * k, 106.80 + 0.01 * k, scheduledAt = at)

    /** Departing a few minutes from [now], so the board has minutes to count down. */
    private fun plan(now: Instant): TripPlan {
        val first = now.plusSeconds(4 * 60)
        val bogor = listOf("Bogor", "Cilebut", "Citayam", "Depok", "Pasar Minggu", "Manggarai")
            .mapIndexed { k, name -> stop("KCI-B$k", name, k, first.plusSeconds(k * 9 * 60L)) }
        val change = first.plusSeconds(54 * 60)
        val cikarang = listOf("Manggarai", "Sudirman")
            .mapIndexed { k, name -> stop(if (k == 0) "KCI-MRI" else "KCI-SUD", name, 6 + k, change.plusSeconds(k * 8 * 60L)) }
        return TripPlan(
            listOf(
                TripLeg.Ride("KCI:BOO", "KCI", "Jakarta Kota", "3", bogor, first, first.plusSeconds(45 * 60)),
                TripLeg.Transfer(bogor.last(), cikarang.first(), distanceM = 80),
                TripLeg.Ride("KCI:CKR", "KCI", "Cikarang", null, cikarang, change, change.plusSeconds(8 * 60)),
            ),
        )
    }

    /** Waiting on the platform for the first train. */
    fun waiting(now: Instant = Instant.now()): ActiveTrip {
        val plan = plan(now)
        return ActiveTrip(plan, TripEngine.start(plan, now, hasLocation = true).state, origin)
    }

    /** On the first train, [position] stops along. */
    fun riding(now: Instant = Instant.now(), position: Double = 2.5): ActiveTrip {
        val trip = waiting(now)
        return trip.copy(state = trip.state.copy(phase = TripPhase.RIDING, position = position, confirmedPosition = position))
    }

    /** Off the first train, walking to the second by an exit and a corridor on record. */
    fun walking(now: Instant = Instant.now()): ActiveTrip {
        val trip = waiting(now)
        val legs = trip.plan.legs.map { leg ->
            if (leg is TripLeg.Transfer) {
                leg.copy(
                    distanceM = 310,
                    corridorLabel = "Terowongan Kendal",
                    fromExit = "C",
                    fromExitSigns = listOf(TripExitSign("Jl. Kendal"), TripExitSign("Cikarang", leg.to.id)),
                )
            } else {
                leg
            }
        }
        return trip.copy(
            plan = trip.plan.copy(legs = legs),
            state = trip.state.copy(legIndex = 2, phase = TripPhase.WAITING_TO_BOARD, walkingSince = now),
        )
    }

    /**
     * Every kind of change, as the trip details' own sample has them: a door out and in, a shut
     * crossing, one on the spot. Waiting for the first train, or with [leg] and [position], further on.
     */
    fun changes(now: Instant = Instant.now(), leg: Int = 0, position: Double? = null): ActiveTrip {
        fun at(minutes: Long) = now.plusSeconds(minutes * 60)
        fun ride(line: String, headsign: String, names: List<String>, from: Long, each: Long) = TripLeg.Ride(
            line = line,
            operator = line.substringBefore(':'),
            headsign = headsign,
            stops = names.mapIndexed { k, name -> stop("${line.substringBefore(':')}-$name", name, k, at(from + k * each)) },
            departureAt = at(from),
            arrivalAt = at(from + (names.size - 1) * each),
        )
        val lrt = ride("LRTJBDB:BK", "Dukuh Atas Bank Syariah Indonesia", listOf("Cikoko", "Pancoran", "Kuningan", "Rasuna Said", "Setiabudi", "Dukuh Atas Bank Syariah Indonesia"), 4, 3)
            .copy(carPosition = 4, carPositionFor = "LRTJBDB-DKA:B")
        val loop = ride("KCI:CKR", "Angke", listOf("Sudirman", "Karet", "Tanah Abang", "Duri"), 32, 4)
            .copy(platformCode = "2", crossingVia = TripCrossing.CONCOURSE, carPosition = 3, carPositionFor = "transfer:A")
        val airport = ride("KCI:A", "Bandara Soekarno-Hatta", listOf("Duri", "Rawa Buaya", "Batu Ceper", "Bandara Soekarno-Hatta"), 52, 10)
            .copy(platformCode = "5", regates = true, spotWalk = TripSpotWalk(TripCrossing.CONCOURSE, 175), changeHint = TripChangeHint.ORIGIN_SEAT)
        val walk = TripLeg.Transfer(
            lrt.stops.last(), loop.stops.first(), distanceM = 310, fromExit = "B",
            steps = listOf(
                TripChangeStep.Gate(out = true, tap = true, door = "B", doorName = "JPM Dukuh Atas"),
                TripChangeStep.Walk("Sudirman", 310, 259),
                TripChangeStep.Gate(out = false, tap = true, door = "C"),
            ),
        )
        val plan = TripPlan(listOf(lrt, walk, loop, airport))
        val state = TripEngine.start(plan, now, hasLocation = true).state
        return ActiveTrip(
            plan,
            if (position == null) state.copy(legIndex = leg) else state.copy(legIndex = leg, phase = TripPhase.RIDING, position = position, confirmedPosition = position),
            origin,
        )
    }

    fun finished(now: Instant = Instant.now(), reason: FinishReason = FinishReason.ARRIVED): FinishedTrip {
        val plan = plan(now)
        val last = plan.rideIndices.last()
        val state = TripEngine.start(plan, now, hasLocation = true).state
            .copy(legIndex = last, phase = TripPhase.ARRIVED, position = 1.0, confirmedPosition = 1.0, arrivedAt = now.plusSeconds(62 * 60))
        return FinishedTrip(ActiveTrip(plan, state, origin), reason, now.plusSeconds(64 * 60))
    }
}
