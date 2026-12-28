package id.shiorilabs.commute.core.trip

import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TripChangeStepTest {

    private val json = Json { ignoreUnknownKeys = true }

    private fun ride(vararg stops: TripStop) = TripLeg.Ride(
        line = "KCI:C", operator = "KCI", stops = stops.toList(),
        crossingVia = TripCrossing.TRACKS, regates = true, spotWalk = TripSpotWalk(TripCrossing.TRACKS, 60),
        carPosition = 3, carPositionFor = "transfer:A", carPositionVaries = true,
    )

    private val plan = TripPlan(
        listOf(
            ride(Places.MANGGARAI, Places.SUDIRMAN),
            TripLeg.Transfer(
                Places.SUDIRMAN, Places.MANGGARAI, distanceM = 310,
                steps = listOf(TripChangeStep.Gate(out = true, tap = true, door = "B"), TripChangeStep.Walk("Manggarai", 310, 259)),
            ),
            ride(Places.MANGGARAI, Places.SUDIRMAN),
        ),
    )

    @Test
    fun `a plan with its steps comes back as stored`() {
        assertEquals(plan, json.decodeFromString<TripPlan>(json.encodeToString(TripPlan.serializer(), plan)))
    }

    @Test
    fun `a trip stored before the steps were kept still opens`() {
        val stop = """{"id":"KCI-SUD","name":"Sudirman"}"""
        val stored = """{"legs":[{"type":"TRANSFER","from":$stop,"to":$stop,"distanceM":300,"fromExit":"B"},
            {"type":"RIDE","line":"KCI:C","operator":"KCI","stops":[$stop,$stop]}]}"""
        val old = json.decodeFromString<TripPlan>(stored)

        assertEquals(emptyList<TripChangeStep>(), (old.legs[0] as TripLeg.Transfer).steps)
        assertNull(old.ride(1).crossingVia)
        assertNull(old.ride(1).carPosition)
    }

    @Test
    fun `on another train, the crossings ahead and the cars that vary by train are unknown`() {
        val moved = plan.withoutTrainBoundSteps(0)

        // Its own crossing is behind the rider.
        assertEquals(TripCrossing.TRACKS, moved.ride(0).crossingVia)
        assertNull(moved.ride(0).carPosition)
        assertNull(moved.ride(2).crossingVia)
        assertNull(moved.ride(2).spotWalk)
        assertNull(moved.ride(2).carPosition)
        assertEquals(plan.legs[1], moved.legs[1])
        // Nothing before the ride moved.
        assertEquals(plan.ride(0), plan.withoutTrainBoundSteps(2).ride(0))
    }

    @Test
    fun `a missed train's gates hold for the next one of its line, not for another line's`() {
        val missed = ride(Places.MANGGARAI, Places.SUDIRMAN).copy(spotWalk = TripSpotWalk(TripCrossing.CONCOURSE, 175))
        val onward = TripPlan(listOf(TripLeg.Ride("KCI:C", "KCI", stops = missed.stops)))

        assertEquals(true, onward.boardedAfter(missed).ride(0).regates)
        assertEquals(missed.spotWalk, onward.boardedAfter(missed).ride(0).spotWalk)
        assertEquals(onward, onward.boardedAfter(missed.copy(line = "KCI:B")))
    }
}
