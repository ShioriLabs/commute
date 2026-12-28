package id.shiorilabs.commute.feature.trip.presentation

import id.shiorilabs.commute.core.trip.TripLeg
import id.shiorilabs.commute.core.trip.TripChangeStep
import id.shiorilabs.commute.feature.trip.DUKUH_ATAS
import id.shiorilabs.commute.feature.trip.SUDIRMAN
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ChangeRowsTest {

    private val out = TripChangeStep.Gate(out = true, tap = true, door = "B")
    private val walk = TripChangeStep.Walk("Sudirman", 310, 259)
    private val into = TripChangeStep.Gate(out = false, tap = true)

    private fun transfer(vararg steps: TripChangeStep) = TripLeg.Transfer(SUDIRMAN, DUKUH_ATAS, distanceM = 300, steps = steps.toList())

    @Test
    fun `the way out goes on the ride's card, and the rail turns solid at the gate in`() {
        val change = transfer(out, walk, into)

        assertEquals(out, change.wayOut())
        assertEquals(
            listOf(
                WalkRow(walk, insideBefore = false, insideAfter = false, setsOff = true),
                WalkRow(into, insideBefore = false, insideAfter = true, setsOff = false),
            ),
            change.changeRows(afterRide = true),
        )
    }

    @Test
    fun `a trip that starts on foot keeps its way out with the walk`() {
        assertEquals(listOf(out, walk), transfer(out, walk).changeRows(afterRide = false).map { it.step })
    }

    @Test
    fun `a paid corridor is inside only between its gates, and sets off once`() {
        val fee = TripChangeStep.Gate(out = true, tap = true, fee = 1, feeLabel = "Koridor")
        val rows = transfer(out, walk, into, TripChangeStep.Walk("Sudirman", 140, 117, inside = true), fee, walk, into).changeRows(afterRide = true)

        assertEquals(listOf(false, true, true, false, false, true), rows.map { it.insideAfter })
        assertEquals(listOf(true, false, false, false, false, false), rows.map { it.setsOff })
    }

    @Test
    fun `a gate with a fee stays with the walk`() {
        val fee = out.copy(fee = 1, feeLabel = "Koridor")

        assertNull(transfer(fee, walk).wayOut())
        assertEquals(listOf(fee, walk), transfer(fee, walk).changeRows(afterRide = true).map { it.step })
    }

    @Test
    fun `a trip stored before the gates were kept still says its exit and how far`() {
        val old = transfer().copy(fromExit = "C")

        assertEquals(TripChangeStep.Gate(out = true, tap = false, door = "C"), old.wayOut())
        assertEquals(listOf(TripChangeStep.Walk("Dukuh Atas BNI", 300, 0)), old.changeRows(afterRide = true).map { it.step })
        assertNull(transfer().wayOut())
    }

    @Test
    fun `fares and minutes read as the trip details print them`() {
        assertEquals("Rp3.500", rupiah(3_500))
        assertEquals("Rp1", rupiah(1))
        assertEquals(3, walkMinutes(175))
        assertEquals(1, walkMinutes(10))
    }
}
