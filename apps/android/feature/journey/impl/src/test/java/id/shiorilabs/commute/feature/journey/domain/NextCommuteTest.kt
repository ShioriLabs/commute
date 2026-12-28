package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommutePlaces
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.DayOfWeek
import java.time.Instant

/** The web's `commute-places.test.ts`. 25 December 2026 is a Friday and a holiday, 28 a Monday. */
class NextCommuteTest {

    private fun at(day: Int, clock: String): Instant = Instant.parse("2026-12-${day}T$clock:00+07:00")
    private fun out(at: Instant) = NextCommute(CommuteDirection.OUT, at)
    private fun home(at: Instant) = NextCommute(CommuteDirection.HOME, at)

    private val day = CommutePlaces(startsAt = 9 * 60, endsAt = 17 * 60)
    private val night = CommutePlaces(startsAt = 18 * 60, endsAt = 6 * 60)

    @Test
    fun `aims at the start in the morning, and an hour past it`() {
        assertEquals(out(at(28, "09:00")), nextCommute(at(28, "07:00"), day))
        assertEquals(out(at(28, "09:00")), nextCommute(at(28, "09:59"), day))
    }

    @Test
    fun `aims at the end from then until halfway through the night`() {
        assertEquals(home(at(28, "17:00")), nextCommute(at(28, "10:00"), day))
        assertEquals(home(at(28, "17:00")), nextCommute(at(28, "20:00"), day))
        assertEquals(home(at(28, "17:00")), nextCommute(at(29, "00:59"), day))
        assertEquals(out(at(29, "09:00")), nextCommute(at(29, "01:00"), day))
    }

    @Test
    fun `works for a night shift`() {
        assertEquals(out(at(28, "18:00")), nextCommute(at(28, "16:30"), night))
        assertEquals(home(at(29, "06:00")), nextCommute(at(28, "23:00"), night))
        assertEquals(home(at(29, "06:00")), nextCommute(at(29, "06:30"), night))
        assertEquals(out(at(29, "18:00")), nextCommute(at(29, "12:00"), night))
    }

    @Test
    fun `is null on a day off, from halfway through the night before`() {
        val wfhTuesday = day.copy(days = day.days - DayOfWeek.TUESDAY)
        assertEquals(home(at(28, "17:00")), nextCommute(at(29, "00:59"), wfhTuesday))
        assertNull(nextCommute(at(29, "01:00"), wfhTuesday))
        assertNull(nextCommute(at(29, "17:30"), wfhTuesday))
        assertEquals(out(at(30, "09:00")), nextCommute(at(30, "01:00"), wfhTuesday))
        assertNull(nextCommute(at(28, "07:00"), day.copy(days = emptySet())))
    }

    @Test
    fun `goes by the day a night shift starts`() {
        val thursday = night.copy(days = setOf(DayOfWeek.THURSDAY))
        assertEquals(home(at(25, "06:00")), nextCommute(at(25, "05:00"), thursday))
        assertNull(nextCommute(at(25, "16:00"), thursday))
    }

    @Test
    fun `skips public holidays unless they go anyway`() {
        assertNull(nextCommute(at(25, "07:00"), day))
        assertEquals(out(at(25, "09:00")), nextCommute(at(25, "07:00"), day.copy(holidays = true)))
    }

    @Test
    fun `a commute takes the minutes at each end, between two different stations`() {
        val places = CommutePlaces(home = CommutePlace("KCI-DP", 15), other = CommutePlace("KCI-SUD", 5))
        assertEquals(Commute("KCI-DP", "KCI-SUD", 15, 5), commuteOf(places, CommuteDirection.OUT))
        assertEquals(Commute("KCI-SUD", "KCI-DP", 5, 15), commuteOf(places, CommuteDirection.HOME))
        assertNull(commuteOf(places.copy(other = null), CommuteDirection.OUT))
        assertNull(commuteOf(places.copy(other = places.home), CommuteDirection.OUT))
    }
}
