package id.shiorilabs.commute.feature.journey.data

import id.shiorilabs.commute.core.ext.sunda
import id.shiorilabs.commute.core.model.models.OtwResult
import id.shiorilabs.commute.feature.journey.data.impl.toTripAnswer
import id.shiorilabs.commute.feature.journey.domain.ChangeStep
import id.shiorilabs.commute.feature.journey.domain.CrossingVia
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.SpotWalk
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Against answers captured from the live `/_internal/otw`, for Monday 2026-12-28 at 08.00. */
class JourneyMapperTest {

    private val json = Json { ignoreUnknownKeys = true }

    private fun journeys(name: String): List<Journey> {
        val body = checkNotNull(this::class.sunda.getResource("/$name.json")).readText()
        return json.decodeFromJsonElement<OtwResult>(json.parseToJsonElement(body).jsonObject.getValue("data")).toTripAnswer().journeys
    }

    private fun List<ChangeStep>.say(): String = joinToString { step ->
        when (step) {
            is ChangeStep.Gate -> (if (step.out) "OUT" else "IN") + (if (step.tap) "" else " no tap") +
                step.door?.let { " ${it.ref}" }.orEmpty() + step.fee?.let { " Rp${it.fare}" }.orEmpty()
            is ChangeStep.Walk -> "${step.distanceM} m to ${step.to.id}"
            is ChangeStep.Cross -> step.via.name
        }
    }

    @Test
    fun `a paid corridor is one leg with every gate and walk in it`() {
        val journey = journeys("otw_corridor").single()
        val walk = journey.legs[1] as JourneyLeg.Transfer

        assertEquals(3, journey.legs.size)
        assertEquals("OUT B, 310 m to KCI-SUD, IN, 140 m to KCI-SUD, OUT B Rp1, 90 m to MRTJ-DKA, IN", walk.steps.say())
        assertEquals("LRTJBDB-DKA", walk.from.id)
        assertEquals("MRTJ-DKA", walk.to.id)
        assertEquals(540, walk.distanceM)
        assertEquals(540, journey.walkDistanceM)
        assertEquals(1, walk.fare)
        assertEquals("Transit berbayar via Peron Sudirman", walk.corridorLabel)
        // The door the rider leaves by first, not the corridor's.
        assertEquals("B", walk.fromExit)
    }

    @Test
    fun `a trip ending in the corridor still says what its last gate costs`() {
        assertEquals("OUT B, 310 m to KCI-SUD, IN, OUT Rp1", (journeys("otw_corridor_end").single().legs[1] as JourneyLeg.Transfer).steps.say())
    }

    @Test
    fun `a trip on foot names the door it leaves by and taps nowhere`() {
        assertEquals("OUT no tap D, 90 m to KCI-SUD", (journeys("otw_exit_walk").single().legs.single() as JourneyLeg.Transfer).steps.say())
    }

    @Test
    fun `setting out by a door nobody knows says nothing of it`() {
        assertEquals("650 m to TJ-H00213P, IN", (journeys("otw_loop")[2].legs[0] as JourneyLeg.Transfer).steps.say())
    }

    @Test
    fun `going through gates in one station is a change on the spot, not a walk`() {
        val legs = journeys("otw_airport")[0].legs.map { it as JourneyLeg.Ride }

        assertEquals(listOf(false, true), legs.map { it.regates })
        assertNull(legs[1].spotWalk)
    }

    @Test
    fun `a walk between platforms belongs to the change there`() {
        val journey = journeys("otw_multi")[0]

        assertEquals(SpotWalk(CrossingVia.CONCOURSE, 175), (journey.legs[1] as JourneyLeg.Ride).spotWalk)
        assertNull((journey.legs[1] as JourneyLeg.Ride).crossingVia)
    }

    @Test
    fun `crossing the tracks after a walk is the ride's, for a pick to take back`() {
        val legs = journeys("otw_crossing")[1].legs

        assertEquals("OUT B, 310 m to KCI-SUD, IN", (legs[1] as JourneyLeg.Transfer).steps.say())
        assertEquals(CrossingVia.CROSSING, (legs[2] as JourneyLeg.Ride).crossingVia)
        assertNull((legs[2] as JourneyLeg.Ride).spotWalk)
    }

    @Test
    fun `a train that renumbers on the way is one ride`() {
        val ride = journeys("otw_loop")[1].legs.single() as JourneyLeg.Ride

        assertEquals("KCI-KPB", ride.continuesAs?.id)
        assertEquals("KCI-PSE", ride.stops.first().id)
        assertEquals("KCI-AK", ride.stops.last().id)
        assertEquals(ride.stops.size, ride.stops.distinct().size)
        assertEquals(ride.stops.size, ride.stopTimes.size)
        assertFalse(ride.regates)
    }

    @Test
    fun `an untimed bus says how long it probably takes, and nothing else does`() {
        val journey = journeys("otw_multi")[1]
        val buses = journey.legs.map { it is JourneyLeg.Ride && it.operator == "TJ" }

        assertTrue(buses.any { it })
        assertEquals(buses, journey.estimate!!.rideS.map { it != null })
    }
}
