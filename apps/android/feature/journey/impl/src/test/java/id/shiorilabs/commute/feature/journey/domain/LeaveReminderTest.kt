package id.shiorilabs.commute.feature.journey.domain

import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.datastore.CommutePlaces
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Duration
import java.time.Instant

/** 24 December 2026 is a Thursday, 25 a holiday, 28 a Monday. */
class LeaveReminderTest {

    private fun at(day: Int, clock: String): Instant = Instant.parse("2026-12-${day}T$clock:00+07:00")
    private fun out(at: Instant) = NextCommute(CommuteDirection.OUT, at)
    private fun home(at: Instant) = NextCommute(CommuteDirection.HOME, at)

    private val places = CommutePlaces(
        home = CommutePlace("KCI-DP", 15),
        other = CommutePlace("KCI-SUD", 5),
        remindOut = true,
        remindHome = true,
    )

    private fun next(now: Instant, places: CommutePlaces, vararg done: NextCommute) =
        nextReminder(now, places, done.map { DueReminder(it, it.at).key }.toSet())?.commute

    @Test
    fun `each way is reminded of only when switched on`() {
        val now = at(28, "05:00")
        assertNull(next(now, places.copy(remindOut = false, remindHome = false)))
        assertEquals(out(at(28, "09:00")), next(now, places))
        assertEquals(home(at(28, "17:00")), next(now, places.copy(remindOut = false)))
        assertEquals(out(at(28, "09:00")), next(now, places.copy(remindHome = false)))
        assertEquals(out(at(29, "09:00")), next(at(28, "09:00"), places.copy(remindHome = false)))
    }

    @Test
    fun `nothing is due until two different stations are set`() {
        assertNull(next(at(28, "05:00"), places.copy(home = null)))
        assertNull(next(at(28, "05:00"), places.copy(home = places.other)))
    }

    @Test
    fun `goes on to the next once one is done`() {
        val now = at(28, "07:30")
        assertEquals(home(at(28, "17:00")), next(now, places, out(at(28, "09:00"))))
        assertEquals(out(at(29, "09:00")), next(now, places, out(at(28, "09:00")), home(at(28, "17:00"))))
    }

    @Test
    fun `skips days off and holidays`() {
        assertEquals(out(at(28, "09:00")), next(at(24, "20:00"), places))
        assertEquals(out(at(25, "09:00")), next(at(24, "20:00"), places.copy(holidays = true)))
        assertNull(next(at(28, "05:00"), places.copy(days = emptySet())))
    }

    @Test
    fun `follows a night shift into the next morning`() {
        val night = places.copy(startsAt = 18 * 60, endsAt = 6 * 60)
        assertEquals(home(at(25, "06:00")), next(at(24, "19:00"), night))
        assertEquals(home(at(25, "06:00")), next(at(25, "05:30"), night))
        assertEquals(out(at(28, "18:00")), next(at(25, "08:00"), night))
    }

    private fun train(departs: Instant) = journey(ride("KCI:B", "KCI-DP", "KCI-SUD", departureAt = departs))
    private fun wayOut(leaves: Instant) = LeaveTrip(
        plan = LeavePlan(train(leaves), leaves, leaves),
        departure = Departure.ArriveBy(at(28, "08:55")),
        answered = true,
    )

    private val start = out(at(28, "09:00"))
    private val end = home(at(28, "17:00"))

    @Test
    fun `reminds ten minutes ahead, or late while there is still time`() {
        val trip = wayOut(at(28, "07:42"))
        fun step(clock: String) = reminderStep(at(28, clock), start, trip, stale = false)

        assertEquals(ReminderStep.Wait(at(28, "07:32")), step("07:29"))
        for (clock in listOf("07:30", "07:32", "07:42")) {
            assertEquals(ReminderStep.Remind(at(28, "07:42"), at(28, "07:42"), approx = false, trip.plan!!), step(clock))
        }
        assertEquals(ReminderStep.Skip, step("07:43"))
    }

    @Test
    fun `an old answer or a bus is only about when`() {
        val trip = wayOut(at(28, "07:42"))
        val bus = trip.copy(plan = trip.plan!!.copy(boardsAt = null, approx = true))
        assertTrue((reminderStep(at(28, "07:32"), start, trip, stale = true) as ReminderStep.Remind).approx)
        assertTrue((reminderStep(at(28, "07:32"), start, bus, stale = false) as ReminderStep.Remind).approx)
    }

    @Test
    fun `a bus home is reminded of before the end, as it has no time of its own`() {
        val trip = LeaveTrip(plan = LeavePlan(journey(ride("TJ:1", "TJ-A", "TJ-B")), leaveAt = null), departure = Departure.Now, answered = true)
        assertEquals(ReminderStep.Wait(at(28, "16:50")), reminderStep(at(28, "16:00"), end, trip, stale = false))
        assertEquals(at(28, "17:00"), (reminderStep(at(28, "16:50"), end, trip, stale = false) as ReminderStep.Remind).leaveAt)
        assertEquals(ReminderStep.Skip, reminderStep(at(28, "17:01"), end, trip, stale = false))
    }

    @Test
    fun `is quiet when it can't be made or nothing runs, and tries again when nobody knows`() {
        val now = at(28, "07:32")
        assertEquals(ReminderStep.Skip, reminderStep(now, start, LeaveTrip(missed = true, answered = true), stale = false))
        assertEquals(ReminderStep.Skip, reminderStep(now, end, LeaveTrip(resumesAt = at(29, "04:00"), answered = true), stale = false))
        assertEquals(ReminderStep.Skip, reminderStep(now, end, LeaveTrip(answered = true), stale = false))
        assertEquals(ReminderStep.Wait(now + REMINDER_RETRY), reminderStep(now, start, LeaveTrip(), stale = false))
    }

    /** The latest Android delivers an alarm set at [now] for [at]. */
    private fun latest(now: Instant, at: Instant): Instant =
        at + minOf(Duration.ofMillis((Duration.between(now, at).toMillis() * 0.75).toLong()), Duration.ofHours(1))

    @Test
    fun `an alarm that comes as late as it can still isn't late`() {
        val until = at(28, "07:32")
        for (minutes in listOf(1L, 3, 10, 45, 60, 140, 240, 600)) {
            val now = until - Duration.ofMinutes(minutes)
            assertTrue("$minutes", latest(now, alarmFor(now, until)) <= until)
        }
        assertEquals(until, alarmFor(until, until))
    }

    @Test
    fun `alarms that all come early still get there in a few`() {
        val until = at(28, "07:32")
        var now = until - Duration.ofHours(4)
        var alarms = 0
        while (now < until - Duration.ofMinutes(2)) {
            now = alarmFor(now, until)
            alarms++
        }
        assertTrue("$alarms", alarms <= 9)
    }
}
