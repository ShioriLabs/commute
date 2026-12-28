package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.type.UIState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

/** The web's `leave-plan.test.ts`, and the asks `use-leave-plan.ts` makes. */
class LeavePlanTest {

    private fun at(clock: String, day: Int = 28): Instant = Instant.parse("2026-12-${day}T$clock:00+07:00")

    /** Runs as departure to arrival, the first being the journey's own. */
    private fun train(line: String, vararg runs: Pair<String, String?>): Journey {
        val departures = runs.map { (departs, arrives) -> JourneyDeparture(at(departs), arrives?.let { at(it) }) }
        return journey(ride(line, "KCI-DP", "KCI-SUD", departureAt = departures.first().departureAt))
            .copy(arrivalAt = departures.first().arrivalAt, moreDepartures = departures.drop(1))
    }

    private val bus = journey(ride("TJ:1", "TJ-A", "TJ-B"))

    @Test
    fun `leaving takes the trip that arrives first, not the one that leaves first`() {
        val slow = train("KCI:B", "07:20" to "08:40", "07:30" to "08:50")
        val fast = train("KCI:C", "07:25" to "08:15", "07:35" to "08:25", "07:45" to "08:35", "07:55" to "08:45")

        val expected = LeavePlan(fast, at("07:10"), at("07:25"), at("08:15"), others = listOf(at("07:20"), at("07:30")))
        assertEquals(expected, planToLeave(listOf(slow, fast), at("07:04"), 15))
    }

    @Test
    fun `leaving is later when two arrive together`() {
        val early = train("KCI:B", "07:20" to "08:15")
        val late = train("KCI:C", "07:30" to "08:15")
        assertEquals(late, planToLeave(listOf(early, late), at("07:00"), 10)?.journey)
    }

    @Test
    fun `counts a train exactly the minutes away, and not a second later`() {
        val journey = train("KCI:B", "07:27" to "08:00", "07:40" to "08:13")
        assertEquals(at("07:27"), planToLeave(listOf(journey), at("07:12"), 15)?.boardsAt)
        assertEquals(at("07:40"), planToLeave(listOf(journey), at("07:12").plusSeconds(1), 15)?.boardsAt)
    }

    @Test
    fun `takes the first to leave when no arrival is known, and any known arrival over it`() {
        val toBus = train("KCI:B", "07:30" to null, "07:20" to null)
        val timed = train("KCI:C", "07:40" to "08:30")
        assertEquals(at("07:20"), planToLeave(listOf(toBus), at("07:00"), 10)?.boardsAt)
        assertEquals(timed, planToLeave(listOf(toBus, timed), at("07:00"), 10)?.journey)
    }

    @Test
    fun `has no leaving time for a bus first, even with a timed train after it`() {
        val journey = journey(ride("TJ:1", "TJ-A", "TJ-B"), ride("KCI:B", "KCI-SUD", "KCI-DP", departureAt = at("07:40")))
        assertEquals(LeavePlan(journey, leaveAt = null), planToLeave(listOf(journey), at("07:00"), 10))
    }

    @Test
    fun `works across midnight, and has nothing once all are gone or over`() {
        val journey = train("KCI:B", "23:50" to "23:59")
            .copy(moreDepartures = listOf(JourneyDeparture(at("00:05", 29), at("00:30", 29))))
        assertEquals(at("23:55"), planToLeave(listOf(journey), at("23:45"), 10)?.leaveAt)
        assertNull(planToLeave(listOf(journey), at("00:00", 29), 10))
        assertNull(planToLeave(listOf(bus.copy(resumesAt = at("05:00", 29))), at("23:45"), 10))
    }

    // In an arrive-by answer, the others are earlier.
    private val answer = train("KCI:B", "07:52" to "08:44", "07:40" to "08:32", "07:31" to "08:21", "07:20" to "08:10")

    @Test
    fun `arriving waits for the last train that makes it, with earlier ones beside it`() {
        val plan = planToArrive(listOf(answer), at("07:00"), 15)
        assertEquals(LeavePlan(answer, at("07:37"), at("07:52"), at("08:44"), others = listOf(at("07:25"), at("07:16"))), plan)
        assertEquals(listOf(at("07:25")), planToArrive(listOf(answer), at("07:20"), 15)?.others)
    }

    @Test
    fun `arriving is null once the last has gone, or when every train is late`() {
        assertNull(planToArrive(listOf(answer), at("07:38"), 15))
        assertNull(planToArrive(listOf(answer.copy(late = true)), at("07:00"), 15))
    }

    @Test
    fun `arriving uses the time to be at the stop for a bus`() {
        val byBus = bus.copy(leaveBy = at("07:50"))
        assertEquals(LeavePlan(byBus, at("07:40"), approx = true), planToArrive(listOf(byBus), at("07:00"), 10))
    }

    @Test
    fun `asks next for the restart, or for when the rider gets there, and not after a failure`() {
        val reachAt = at("23:50")
        assertEquals(at("03:52", 29), nextAskAt(answered = false, resumesAt = at("03:52", 29), reachAt = reachAt))
        assertEquals(at("23:40"), nextAskAt(answered = false, resumesAt = at("23:41"), reachAt = reachAt))
        assertEquals(at("23:40"), nextAskAt(answered = true, resumesAt = null, reachAt = reachAt))
        assertNull(nextAskAt(answered = false, resumesAt = null, reachAt = reachAt))
    }

    private fun answered(vararg journeys: Journey): UIState<TripAnswer> =
        UIState.Success(TripAnswer(stop("KCI-DP"), stop("KCI-SUD"), journeys.toList()))

    private val deadline = Departure.ArriveBy(at("08:55"))

    private fun toWork(now: Instant, answers: Map<Departure, UIState<TripAnswer>>) =
        leaveTripOf(now, minutes = 15, arriveBy = at("08:55"), leaveFrom = null, answerOf = answers::get)

    @Test
    fun `with a deadline ahead, asks for it alone and plans on it`() {
        val loading = toWork(at("07:00"), emptyMap())
        assertTrue(loading.isLoading)
        assertEquals(listOf(deadline), loading.asks)

        val trip = toWork(at("07:00"), mapOf(deadline to answered(answer)))
        assertEquals(at("07:37"), trip.plan?.leaveAt)
        assertEquals(deadline, trip.departure)
        assertFalse(trip.missed || trip.late || trip.isLoading)
        assertEquals(listOf(deadline), trip.asks)
    }

    @Test
    fun `once the last that makes it has gone, asks what leaves now and says it is late`() {
        val now = train("KCI:B", "08:05" to "08:57")
        val trip = toWork(at("07:40"), mapOf(deadline to answered(answer), Departure.Now to answered(now)))

        assertEquals(at("08:05"), trip.plan?.boardsAt)
        assertEquals(Departure.Now, trip.departure)
        assertTrue(trip.missed && trip.late)
    }

    @Test
    fun `when asking for the deadline failed, a trip that misses it still says so`() {
        val answers = mapOf(deadline to UIState.Error(), Departure.Now to answered(train("KCI:B", "08:05" to "08:57")))
        val late = toWork(at("07:40"), answers)
        assertFalse(late.missed)
        assertTrue(late.late)

        val inTime = toWork(at("07:00"), answers + (Departure.Now to answered(train("KCI:B", "07:20" to "08:10"))))
        assertFalse(inTime.missed || inTime.late)
    }

    @Test
    fun `before the end of the day, asks for the slot the rider reaches the station in`() {
        val slot = Departure.At(at("17:00"))
        val home = train("KCI:B", "17:08" to "17:50", "17:20" to "18:02")
        val trip = leaveTripOf(at("15:00"), 10, arriveBy = null, leaveFrom = at("17:00")) { mapOf(slot to answered(home))[it] }

        assertEquals(at("17:10"), trip.plan?.leaveAt)
        assertEquals(slot, trip.departure)
    }

    @Test
    fun `with service over, asks again at the restart`() {
        val restart = at("04:05", 29)
        val over = mapOf<Departure, UIState<TripAnswer>>(Departure.Now to answered(bus.copy(resumesAt = restart)))
        val waiting = leaveTripOf(at("23:50"), 10, null, null, over::get)
        assertEquals(listOf(Departure.Now, Departure.At(restart)), waiting.asks)
        assertEquals(restart, waiting.resumesAt)

        val first = journey(ride("KCI:B", "KCI-SUD", "KCI-DP", departureAt = restart)).copy(arrivalAt = at("05:00", 29))
        val trip = leaveTripOf(at("23:50"), 10, null, null, (over + (Departure.At(restart) to answered(first)))::get)
        assertEquals(at("03:55", 29), trip.plan?.leaveAt)
        assertEquals(Departure.At(restart), trip.departure)
    }

    @Test
    fun `a failure is not an answer`() {
        val trip = leaveTripOf(at("18:00"), 10, null, null) { UIState.Error() }
        assertNull(trip.plan)
        assertFalse(trip.answered || trip.isLoading)
        assertEquals(listOf<Departure>(Departure.Now), trip.asks)
    }
}
