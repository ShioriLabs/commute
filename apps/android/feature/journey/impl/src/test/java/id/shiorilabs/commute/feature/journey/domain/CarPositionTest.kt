package id.shiorilabs.commute.feature.journey.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.OffsetDateTime

/** The web's `fare-sheet/car-position.test.ts`. */
class CarPositionTest {

    // 28 December 2026 is a Monday.
    private fun on(day: String, clock: String) = OffsetDateTime.parse("2026-12-${day}T$clock:00+07:00").toInstant()

    private fun ends(line: String, position: Int, at: java.time.Instant? = null, arrivesAt: java.time.Instant? = null) =
        womenOnlyCars(ride(line, "A", "B", departureAt = at, arrivalAt = arrivesAt).copy(carPosition = position))?.ends ?: 0

    private val front = CarThird.FRONT
    private val middle = CarThird.MIDDLE
    private val back = CarThird.BACK

    @Test
    fun `KRL has them at both ends at any hour, even with no time known`() {
        assertEquals(back, ends("KCI:C", middle or back, on("27", "23:40")))
        assertEquals(front, ends("KCI:C", front))
        assertEquals(0, ends("KCI:C", middle))
    }

    @Test
    fun `MRT has them at both ends in weekday rush hours, counting a ride that runs into one`() {
        assertEquals(front or back, ends("MRTJ:M", front or back, on("28", "08:59")))
        assertEquals(0, ends("MRTJ:M", back, on("28", "09:00")))
        assertEquals(back, ends("MRTJ:M", back, on("28", "16:50"), on("28", "17:10")))
        assertEquals(0, ends("MRTJ:M", back, on("27", "08:00")))
        assertEquals(0, ends("MRTJ:M", back))
    }

    @Test
    fun `LRT Jabodebek has only the last car, on weekdays`() {
        assertEquals(back, ends("LRTJBDB:BK", back, on("28", "12:00")))
        assertEquals(0, ends("LRTJBDB:BK", front, on("28", "12:00")))
        assertEquals(0, ends("LRTJBDB:BK", back, on("27", "12:00")))
        // Christmas, a Friday
        assertEquals(0, ends("LRTJBDB:BK", back, on("25", "12:00")))
        assertTrue(womenOnlyCars(ride("LRTJBDB:BK", "A", "B", departureAt = on("28", "12:00")).copy(carPosition = back))!!.lastOnly)
    }

    @Test
    fun `LRT Jakarta has none`() {
        assertEquals(0, ends("LRTJ:S", back, on("28", "08:00")))
    }

    @Test
    fun `a door is told from a change, and no target says nothing`() {
        assertEquals(CarPositionReason.Exit("A"), carPositionReason("LRTJBDB-SET:A"))
        assertEquals(CarPositionReason.Change, carPositionReason("transfer:B"))
        assertEquals(CarPositionReason.Change, carPositionReason("transfer:TJ-H00047P"))
        assertNull(carPositionReason(null))
    }
}
