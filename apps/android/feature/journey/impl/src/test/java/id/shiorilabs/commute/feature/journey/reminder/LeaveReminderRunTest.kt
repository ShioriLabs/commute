package id.shiorilabs.commute.feature.journey.reminder

import arrow.core.Either
import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.FakePreferencesDataStore
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.navigation.Route
import id.shiorilabs.commute.core.query.Query
import id.shiorilabs.commute.core.query.Resource
import id.shiorilabs.commute.core.trip.RiderAction
import id.shiorilabs.commute.core.trip.TripEngine
import id.shiorilabs.commute.core.trip.TripPlan
import id.shiorilabs.commute.core.type.Failure
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.ReminderStep
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.feature.journey.domain.journey
import id.shiorilabs.commute.feature.journey.domain.ride
import id.shiorilabs.commute.feature.journey.domain.stop
import id.shiorilabs.commute.feature.journey.domain.toTripPlan
import id.shiorilabs.commute.feature.trip.ActiveTrip
import id.shiorilabs.commute.feature.trip.TripController
import id.shiorilabs.commute.feature.trip.TripReminder
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/** A Monday: trains home and out both 15 and 5 minutes' walk away. */
class LeaveReminderRunTest {

    private fun at(clock: String, day: Int = 28): Instant = Instant.parse("2026-12-${day}T$clock:00+07:00")

    private class MovingClock(var now: Instant) : Clock() {
        override fun instant(): Instant = now
        override fun getZone(): ZoneId = ZoneOffset.ofHours(7)
        override fun withZone(zone: ZoneId): Clock = this
    }

    private class FakeAlarm : ReminderAlarm {
        var at: Instant? = null
        override fun set(at: Instant) { this.at = at }
        override fun cancel() { at = null }
    }

    private class FakeNotice : ReminderNotice {
        val shown = mutableListOf<Pair<ReminderStep.Remind, Route.Trip>>()
        override fun show(reminder: ReminderStep.Remind, route: Route.Trip) { shown += reminder to route }
    }

    private class FakeTrips : TripController {
        override val active = MutableStateFlow<ActiveTrip?>(null)
        var running: ActiveTrip? = null
        override suspend fun awaitActive(): ActiveTrip? = running
        override fun start(plan: TripPlan, origin: Route.Trip) = Unit
        override fun setReminder(reminder: TripReminder) = Unit
        override fun riderSaid(action: RiderAction) = Unit
        override fun stop() = Unit
    }

    private class FakeJourneys : JourneyRepository {
        val answers = mutableMapOf<Departure, Query<TripAnswer>>()
        val asked = mutableListOf<Departure>()

        /** For a departure without an answer; one that is fetching never settles. */
        var otherwise: Query<TripAnswer> = Query(failure = Failure.Network.NoConnection(cause = IOException()))

        override fun trips(fromId: String, toId: String, criteria: JourneyCriteria) = object : Resource<TripAnswer> {
            override suspend fun fetch(): Either<Failure, TripAnswer> = error("The reminder observes its trips")
            override fun observe(): Flow<Query<TripAnswer>> {
                asked += criteria.departure
                return MutableStateFlow(answers[criteria.departure] ?: otherwise)
            }
            override fun cached(): TripAnswer? = null
        }
    }

    private val clock = MovingClock(at("07:22"))
    private val saved = SavedRepository(FakePreferencesDataStore())
    private val places = CommutePlacesRepository(FakePreferencesDataStore(), saved)
    private val alarm = FakeAlarm()
    private val notice = FakeNotice()
    private val trips = FakeTrips()
    private val journeys = FakeJourneys()

    private val byStart = Departure.ArriveBy(at("08:55"))

    private fun answer(departs: String, arrives: String) = Query(
        TripAnswer(
            stop("KCI-DP"),
            stop("KCI-SUD"),
            listOf(journey(ride("KCI:B", "KCI-DP", "KCI-SUD", departureAt = at(departs))).copy(arrivalAt = at(arrives))),
        ),
    )

    private fun runningTrip(): ActiveTrip {
        val plan = journey(ride("KCI:B", "KCI-DP", "KCI-SUD", departureAt = at("07:30"))).toTripPlan()
        return ActiveTrip(plan, TripEngine.start(plan, clock.now, hasLocation = false).state, Route.Trip("KCI-DP", "KCI-SUD", "key"))
    }

    private suspend fun TestScope.reminder(out: Boolean = true, home: Boolean = true): LeaveReminder {
        places.save {
            it.copy(home = CommutePlace("KCI-DP", 15), other = CommutePlace("KCI-SUD", 5), remindOut = out, remindHome = home)
        }
        return LeaveReminder(places, FarePreferencesRepository(FakePreferencesDataStore()), journeys, trips, alarm, notice, clock, backgroundScope)
    }

    @Test
    fun `steps up to the time, reminds once, and goes on to the way home`() = runTest {
        journeys.answers[byStart] = answer("07:52", "08:44")
        val reminder = reminder()
        clock.now = at("06:32")
        reminder.check()
        assertTrue(notice.shown.isEmpty())
        assertTrue(alarm.at!! > clock.now && alarm.at!! < at("07:27"))

        clock.now = at("07:27")
        reminder.check()
        reminder.check()

        val (shown, route) = notice.shown.single()
        assertEquals(at("07:37"), shown.leaveAt)
        assertEquals(at("07:52"), shown.boardsAt)
        assertEquals("KCI-DP" to "KCI-SUD", route.fromId to route.toId)
        assertEquals("0752", route.boardingClock)
        assertEquals(at("15:15"), alarm.at)
        assertTrue(journeys.asked.all { it == byStart })
    }

    @Test
    fun `reminds of the way home before the end`() = runTest {
        journeys.answers[Departure.At(at("17:00"))] = answer("17:08", "18:00")
        val reminder = reminder(out = false)
        clock.now = at("16:53")
        reminder.check()

        assertEquals(at("17:03"), notice.shown.single().first.leaveAt)
        assertEquals(at("15:15", 29), alarm.at)
    }

    @Test
    fun `past the end reminds of the first trip after it only`() = runTest {
        journeys.answers[Departure.At(at("17:00"))] = answer("17:30", "18:20")
        journeys.answers[Departure.Now] = answer("18:45", "19:35")
        val reminder = reminder(out = false)
        clock.now = at("17:16")
        reminder.check()
        assertEquals(at("17:25"), notice.shown.single().first.leaveAt)

        places.clear()
        clock.now = at("18:30")
        reminder(out = false).check()
        assertEquals(1, notice.shown.size)
        assertEquals(at("15:15", 29), alarm.at)
    }

    @Test
    fun `both off sets no alarm, and turning off takes it away`() = runTest {
        reminder().check()
        places.update { it.copy(remindOut = false, remindHome = false) }
        journeys.asked.clear()
        reminder(out = false, home = false).check()
        assertNull(alarm.at)
        assertTrue(journeys.asked.isEmpty())
    }

    @Test
    fun `goes quiet once a pair of the commute is no longer saved`() = runTest {
        val reminder = reminder()
        saved.toggleRoute("KCI-SUD", "KCI-DP")
        clock.now = at("07:27")
        reminder.check()
        assertNull(alarm.at)
        assertTrue(journeys.asked.isEmpty())
    }

    @Test
    fun `an older commute is saved before it is looked at`() = runTest {
        val reminder = reminder()
        saved.clear()
        places.update { it.copy(added = null) }
        clock.now = at("06:32")
        reminder.check()
        assertTrue(alarm.at != null)
    }

    @Test
    fun `says nothing while a trip runs, nor later about the same one`() = runTest {
        journeys.answers[byStart] = answer("07:52", "08:44")
        val reminder = reminder(home = false)
        clock.now = at("07:27")
        trips.running = runningTrip()
        reminder.check()
        trips.running = null
        reminder.check()

        assertTrue(notice.shown.isEmpty())
        assertEquals(at("04:00", 29), alarm.at)
    }

    @Test
    fun `offline goes by the last answer, only about when`() = runTest {
        journeys.answers[byStart] = answer("07:52", "08:44").copy(failure = Failure.Network.NoConnection(cause = IOException()))
        clock.now = at("07:27")
        reminder().check()
        assertTrue(notice.shown.single().first.approx)
    }

    @Test
    fun `with no answer at all, or none in time, tries again soon`() = runTest {
        val reminder = reminder()
        reminder.check()
        assertTrue(alarm.at!! in clock.now..at("07:37"))

        journeys.otherwise = Query(isFetching = true)
        reminder.check()
        assertTrue(alarm.at!! in clock.now..at("07:37"))
        assertTrue(notice.shown.isEmpty())
    }

    @Test
    fun `an answer still being refreshed when time is up counts as old`() = runTest {
        journeys.answers[byStart] = answer("07:52", "08:44").copy(isFetching = true)
        clock.now = at("07:27")
        reminder().check()
        assertTrue(notice.shown.single().first.approx)
    }
}
