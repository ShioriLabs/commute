package id.shiorilabs.commute.feature.journey.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class ChangeStepsTest {

    private val out = ChangeStep.Gate(out = true, tap = true, door = ExitDoor("C", "JPM"))
    private val onFoot = ChangeStep.Walk(stop("LRTJBDB-DKA"), stop("KCI-SUD"), 90, 300)
    private val walk = walk("LRTJBDB-DKA", "KCI-SUD", distanceM = 90).copy(steps = listOf(out, onFoot))
    private val next = ride("KCI:C", "KCI-SUD", "KCI-MRI").copy(platformCode = "2")

    @Test
    fun `crossing the tracks comes last, to the platform of the train picked`() {
        assertEquals(listOf(out, onFoot), changeStepsOf(walk, next))
        assertEquals(
            listOf(out, onFoot, ChangeStep.Cross(CrossingVia.CONCOURSE, "2")),
            changeStepsOf(walk, next.copy(crossingVia = CrossingVia.CONCOURSE)),
        )
    }

    @Test
    fun `the ride before shows the way out, but not one with a fee or a way in`() {
        assertEquals(out, exitAfterRide(walk))
        assertNull(exitAfterRide(walk.copy(steps = listOf(onFoot))))
        assertNull(exitAfterRide(walk.copy(steps = listOf(out.copy(out = false)))))
        assertNull(exitAfterRide(walk.copy(steps = listOf(out.copy(fee = Fee(1, "Koridor"))))))
    }

    @Test
    fun `a journey with nothing to ride gives its length, or its time where unmeasured`() {
        assertEquals("190 m", walkOnlyLength(journey(walk, walk("KCI-SUD", "B"))))
        assertNull(walkOnlyLength(journey(walk, next)))
        assertEquals("±5 mnt", walkOnlyLength(journey(walk.copy(distanceM = 0))))
        assertNull(walkOnlyLength(journey(walk("A", "B", distanceM = 0))))
        assertFalse(journey(walk, next).isOnFoot)
    }
}
