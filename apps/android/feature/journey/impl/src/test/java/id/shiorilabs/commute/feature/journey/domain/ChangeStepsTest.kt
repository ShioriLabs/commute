package id.shiorilabs.commute.feature.journey.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

class ChangeStepsTest {

    private val doors = walk("LRTJBDB-DKA", "KCI-SUD", distanceM = 90).copy(fromExit = "C", fromExitName = "JPM", toExit = "B")
    private val next = ride("KCI:C", "KCI-SUD", "KCI-MRI").copy(minChangeS = 300, platformCode = "2")

    @Test
    fun `a walk is out, on foot, in, then over the tracks`() {
        assertEquals(
            listOf(
                ChangeStep.Door(out = true, "C", "JPM"),
                ChangeStep.Walk(stop("KCI-SUD"), 90, 300),
                ChangeStep.Door(out = false, "B", null),
                ChangeStep.Cross(CrossingVia.CONCOURSE, "2"),
            ),
            changeStepsOf(doors, next.copy(crossingVia = CrossingVia.CONCOURSE)),
        )
    }

    @Test
    fun `a trip ending on foot never goes in at the far end`() {
        assertEquals(listOf(ChangeStep.Door(out = true, "C", "JPM"), ChangeStep.Walk(stop("KCI-SUD"), 90, null)), changeStepsOf(doors, null))
    }

    @Test
    fun `a walk with no doors on record is only the walk`() {
        assertEquals(listOf(ChangeStep.Walk(stop("B"), 100, 300)), changeStepsOf(walk("A", "B"), next))
    }

    @Test
    fun `a journey with nothing to ride gives its length`() {
        assertEquals("190 m", walkOnlyLength(journey(doors, walk("KCI-SUD", "B"))))
        assertNull(walkOnlyLength(journey(doors, next)))
        assertNull(walkOnlyLength(journey(walk("A", "B", distanceM = 0))))
        assertFalse(journey(doors, next).isOnFoot)
    }
}
