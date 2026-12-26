package id.shiorilabs.commute.feature.journey.data

import id.shiorilabs.commute.core.ext.sunda
import id.shiorilabs.commute.core.model.models.OtwResult
import id.shiorilabs.commute.core.network.testing.FakeCommuteService
import id.shiorilabs.commute.core.query.testing.testQueryClient
import id.shiorilabs.commute.core.type.ApiException
import id.shiorilabs.commute.core.type.Failure
import id.shiorilabs.commute.feature.journey.data.impl.JourneyRepositoryImpl
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.ExitSignLine
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.JourneyLabel
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.Modes
import id.shiorilabs.commute.feature.journey.domain.PaymentMethod
import id.shiorilabs.commute.feature.journey.domain.ServiceLine
import id.shiorilabs.commute.feature.journey.domain.WalkingSpeed
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.time.Clock
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

/**
 * Against a response captured from the live API (Bogor to Lebak Bulus, Monday 2026-12-28 at 08.00), decoded the
 * way the app decodes it, so this also holds the generated models to what the API sends.
 */
class JourneyRepositoryImplTest {

    private val json = Json { ignoreUnknownKeys = true }

    private val fixture: OtwResult by lazy {
        val body = checkNotNull(this::class.sunda.getResource("/otw_multi.json")).readText()
        json.decodeFromJsonElement(json.parseToJsonElement(body).jsonObject.getValue("data"))
    }

    private class MutableClock(var now: Instant) : Clock() {
        override fun getZone(): ZoneId = ZoneOffset.ofHours(7)
        override fun withZone(zone: ZoneId?): Clock = this
        override fun instant(): Instant = now
    }

    private val clock = MutableClock(Instant.parse("2026-12-28T01:00:00Z"))

    private fun service() = FakeCommuteService().apply { trips = { _, _, _ -> fixture } }

    @Test
    fun `every journey maps, labels and all`() = runTest {
        val answer = JourneyRepositoryImpl(service(), testQueryClient(backgroundScope, clock)).trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().getOrNull()!!

        assertEquals("Bogor", answer.from.name)
        assertEquals(2, answer.journeys.size)
        assertEquals(listOf(JourneyLabel.LEAST_WALKING), answer.journeys[0].labels)
        assertEquals(listOf(JourneyLabel.FEWEST_CHANGES, JourneyLabel.CHEAPEST), answer.journeys[1].labels)
        assertEquals(9500, answer.journeys[1].totalFare)
        assertEquals("B.BOO-MRI~C.MRI-SUD~_DKA~M.DKA-LBB", answer.journeys[0].key)
    }

    @Test
    fun `a timed journey carries its clock, an untimed one does not`() = runTest {
        val journeys = JourneyRepositoryImpl(service(), testQueryClient(backgroundScope, clock)).trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().getOrNull()!!.journeys

        val timed = journeys[0]
        assertEquals(Instant.parse("2026-12-28T02:44:50Z"), timed.arrivalAt)
        val first = timed.legs.first() as JourneyLeg.Ride
        assertEquals(Instant.parse("2026-12-28T01:05:00Z"), first.departureAt)
        assertEquals("1/2", (timed.legs[1] as JourneyLeg.Ride).platformCode)

        // Through TransJakarta: no arrival, and the bus legs have no times.
        assertNull(journeys[1].arrivalAt)
        assertNull((journeys[1].legs[2] as JourneyLeg.Ride).departureAt)
    }

    @Test
    fun `a timed leg carries every stop's place and time, and the run it is`() = runTest {
        val leg = JourneyRepositoryImpl(service(), testQueryClient(backgroundScope, clock))
            .trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().getOrNull()!!
            .journeys[0].legs[0] as JourneyLeg.Ride

        assertEquals(17, leg.stops.size)
        assertEquals(17, leg.stationCount)
        assertEquals(-6.5308, leg.stops[1].latitude!!, 1e-9)
        assertEquals(106.8005, leg.stops[1].longitude!!, 1e-9)
        assertEquals(leg.stops.size, leg.stopTimes.size)
        assertEquals(leg.departureAt, leg.stopTimes.first())
        assertEquals(Instant.parse("2026-12-28T01:14:00Z"), leg.stopTimes[1])
        assertEquals(leg.arrivalAt, leg.stopTimes.last())
        assertEquals("1207F", leg.tripId)
    }

    @Test
    fun `a walk carries the exit it leaves by, and one with no exit data carries none`() = runTest {
        // Dukuh Atas to Sudirman as production sent it: the exit has no sign text, `signs` is null.
        val body = checkNotNull(this::class.sunda.getResource("/otw_exit_walk.json")).readText()
        val result: OtwResult = json.decodeFromJsonElement(json.parseToJsonElement(body).jsonObject.getValue("data"))
        val service = FakeCommuteService().apply { trips = { _, _, _ -> result } }

        val journeys = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
            .trips("MRTJ-DKA", "KCI-SUD", JourneyCriteria()).fetch().getOrNull()!!.journeys

        val walk = journeys[0].legs[0] as JourneyLeg.Transfer
        assertEquals("D", walk.fromExit)
        assertTrue(walk.fromExitSigns.isEmpty())
        val unsigned = JourneyRepositoryImpl(service(), testQueryClient(backgroundScope, clock))
            .trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().getOrNull()!!.journeys[1].legs[1] as JourneyLeg.Transfer
        assertNull(unsigned.fromExit)
    }

    @Test
    fun `a walk carries its exit's board as printed, and none where it isn't transcribed`() = runTest {
        val signed = checkNotNull(this::class.sunda.getResource("/otw_exit_walk.json")).readText().replaceFirst(
            Regex("\"signs\"\\s*:\\s*null"),
            """"signs":[{"text":"Jl. Kendal"},{"text":"MRT Dukuh Atas BNI","kind":"RAIL","stationId":"MRTJ-DKA"}]""",
        )
        val result: OtwResult = json.decodeFromJsonElement(json.parseToJsonElement(signed).jsonObject.getValue("data"))
        val service = FakeCommuteService().apply { trips = { _, _, _ -> result } }

        val journeys = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
            .trips("MRTJ-DKA", "KCI-SUD", JourneyCriteria()).fetch().getOrNull()!!.journeys

        assertEquals(
            listOf(ExitSignLine("Jl. Kendal", null), ExitSignLine("MRT Dukuh Atas BNI", "MRTJ-DKA")),
            (journeys[0].legs[0] as JourneyLeg.Transfer).fromExitSigns,
        )
    }

    @Test
    fun `a route carries its other boardings and each leg its trains and change allowance`() = runTest {
        val journey = JourneyRepositoryImpl(service(), testQueryClient(backgroundScope, clock))
            .trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().getOrNull()!!
            .journeys[0]
        val first = journey.legs[0] as JourneyLeg.Ride
        val second = journey.legs[1] as JourneyLeg.Ride

        assertEquals(4, first.upcomingDepartures.size)
        assertEquals(first.tripId, first.upcomingDepartures[0].tripId)
        assertEquals(first.departureAt, first.upcomingDepartures[0].departureAt)
        assertNull(first.minChangeS)
        assertEquals(175, second.minChangeS)
        assertEquals(4, journey.moreDepartures.size)
        assertEquals(Instant.parse("2026-12-28T01:15:00Z"), journey.moreDepartures[0].departureAt)
        assertEquals(Instant.parse("2026-12-28T02:55:20Z"), journey.moreDepartures[0].arrivalAt)
        // The recap sums the walk legs the API rounded up, not the raw total it keeps for comparing routes.
        assertEquals(journey.legs.filterIsInstance<JourneyLeg.Transfer>().sumOf { it.distanceM }, journey.walkDistanceM)
        assertEquals(90, journey.walkDistanceM)
    }

    @Test
    fun `a leg carries the trains due just before its own and where to board`() = runTest {
        // Spliced into the captured body: a cutoff on the second ride's first earlier train, one with
        // a broken time after it, and a place on the train that changes with the hour.
        val body = checkNotNull(this::class.sunda.getResource("/otw_multi.json")).readText()
            .replaceFirst(
                Regex("\"tripId\"\\s*:\\s*\"5719\"([^}]*)\\}"),
                """"tripId":"5719","connectBy":"2026-12-28T09:01:30+07:00"$1},{"departureAt":"not a time","arrivalAt":"2026-12-28T09:12:00+07:00","tripId":"e2","line":"KCI:C"}""",
            )
            .replaceFirst(
                Regex("\"id\"\\s*:\\s*\"l1.board\""),
                """"id":"l1.board","carPositionWindows":[{"from":"05:00","to":"10:00","mask":1}]""",
            )
        val result: OtwResult = json.decodeFromJsonElement(json.parseToJsonElement(body).jsonObject.getValue("data"))
        val service = FakeCommuteService().apply { trips = { _, _, _ -> result } }

        val legs = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
            .trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().getOrNull()!!.journeys[0].legs
        val second = legs[1] as JourneyLeg.Ride

        assertEquals(1, second.carPosition)
        assertEquals("KCI-SUD:B", second.carPositionFor)
        assertTrue(second.carPositionVaries)
        // A malformed time is dropped, as an untimed train would be.
        assertEquals(listOf("5719"), second.earlierDepartures.map { it.tripId })
        assertEquals(Instant.parse("2026-12-28T02:01:30Z"), second.earlierDepartures[0].connectBy)
        // Absent on the leg without them.
        val first = legs[0] as JourneyLeg.Ride
        assertNull(first.carPosition)
        assertFalse(first.carPositionVaries)
        assertTrue(first.upcomingDepartures.all { it.connectBy == null })
    }

    @Test
    fun `a way round this version doesn't know is said nothing about`() = runTest {
        val body = checkNotNull(this::class.sunda.getResource("/otw_multi.json")).readText()
            .replaceFirst(Regex("\"via\"\\s*:\\s*\"CONCOURSE\""), """"via":"TUNNEL"""")
        val result: OtwResult = json.decodeFromJsonElement(json.parseToJsonElement(body).jsonObject.getValue("data"))
        val service = FakeCommuteService().apply { trips = { _, _, _ -> result } }

        val second = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
            .trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().getOrNull()!!.journeys[0].legs[1] as JourneyLeg.Ride

        assertNull(second.crossingVia)
        assertNull(second.spotWalk)
    }

    @Test
    fun `a leg on shared track keeps every line, and a plain one names its own`() = runTest {
        val body = checkNotNull(this::class.sunda.getResource("/otw_corridor.json")).readText()
        val result: OtwResult = json.decodeFromJsonElement(json.parseToJsonElement(body).jsonObject.getValue("data"))
        val service = FakeCommuteService().apply { trips = { _, _, _ -> result } }

        val legs = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
            .trips("LRTJBDB-RAS", "MRTJ-BHI", JourneyCriteria()).fetch().getOrNull()!!.journeys[0].legs

        assertEquals(2, (legs[0] as JourneyLeg.Ride).serviceLines.size)
        val plain = legs[2] as JourneyLeg.Ride
        assertEquals(listOf(ServiceLine("MRTJ:M", plain.headsign)), plain.serviceLines)
    }

    @Test
    fun `only criteria off their defaults are sent`() = runTest {
        var sent: FakeCommuteService.TripCriteria? = null
        val service = FakeCommuteService().apply {
            trips = { _, _, criteria ->
                sent = criteria
                fixture
            }
        }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch()
        assertEquals(FakeCommuteService.TripCriteria(null, null, null, null), sent)

        val at = Instant.parse("2026-10-05T03:20:00Z")
        repository.trips(
            "KCI-BOO",
            "MRTJ-LBB",
            JourneyCriteria(PaymentMethod.QRIS_TAP, Departure.At(at), Modes.RAIL, WalkingSpeed.SLOWEST),
        ).fetch()
        assertEquals(FakeCommuteService.TripCriteria("QRIS_TAP", "2026-10-05T03:20:00Z", "rail", "SLOWEST"), sent)
    }

    @Test
    fun `an answer for now is reused within its slot and asked again in the next`() = runTest {
        val service = service()
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch()
        clock.now = Instant.parse("2026-12-28T01:19:00Z")
        repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch()
        assertEquals(1, service.tripsCalls)

        clock.now = Instant.parse("2026-12-28T01:20:00Z")
        repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch()
        assertEquals(2, service.tripsCalls)
    }

    @Test
    fun `a failure is not cached`() = runTest {
        var fail = true
        val service = FakeCommuteService().apply {
            trips = { _, _, _ -> if (fail) throw IOException("offline") else fixture }
        }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        assertTrue(repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().leftOrNull() is Failure.Network)
        fail = false
        assertTrue(repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch().isRight())
    }

    @Test
    fun `the last answer for now is still offered after its slot when the network fails`() = runTest {
        var fail = false
        val service = FakeCommuteService().apply {
            trips = { _, _, _ -> if (fail) throw IOException("tunnel") else fixture }
        }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
        repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch()

        fail = true
        clock.now = Instant.parse("2026-12-28T02:30:00Z")
        val answer = repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch()

        assertEquals(2, service.tripsCalls)
        assertEquals(2, answer.getOrNull()?.journeys?.size)
    }

    private fun closedUntil(at: String?, code: String = "CLOSED") = ApiException(
        status = 404,
        message = "No service on this route at that time.",
        code = code,
        nextServiceAt = at,
    )

    @Test
    fun `a closed route is asked again at its opening and answers with the journeys there`() = runTest {
        val asked = mutableListOf<String?>()
        val service = FakeCommuteService().apply {
            trips = { _, _, criteria ->
                asked += criteria.at
                if (criteria.at == null) throw closedUntil("2026-10-18T04:12:00+07:00") else fixture
            }
        }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        val answer = repository.trips("KCI-CUK", "LRTJBDB-SET", JourneyCriteria()).fetch().getOrNull()!!

        assertEquals(listOf(null, "2026-10-18T04:12:00+07:00"), asked)
        assertEquals(2, answer.journeys.size)
    }

    @Test
    fun `a 404 that is not a closure stays not found, without a second ask`() = runTest {
        val service = FakeCommuteService().apply { trips = { _, _, _ -> throw closedUntil(null, code = "NO_ROUTE") } }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        val failure = repository.trips("KCI-CUK", "LRTJBDB-SET", JourneyCriteria()).fetch().leftOrNull()

        assertEquals(404, (failure as Failure.Remote).code)
        assertEquals(1, service.tripsCalls)
    }

    @Test
    fun `a closure with no opening time stays not found`() = runTest {
        val service = FakeCommuteService().apply { trips = { _, _, _ -> throw closedUntil(null) } }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        assertTrue(repository.trips("KCI-CUK", "LRTJBDB-SET", JourneyCriteria()).fetch().leftOrNull() is Failure.Remote)
        assertEquals(1, service.tripsCalls)
    }

    @Test
    fun `a closed route that is still closed at its opening fails rather than asking again`() = runTest {
        val service = FakeCommuteService().apply { trips = { _, _, _ -> throw closedUntil("2026-10-18T04:12:00+07:00") } }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        assertTrue(repository.trips("KCI-CUK", "LRTJBDB-SET", JourneyCriteria()).fetch().isLeft())
        assertEquals(2, service.tripsCalls)
    }

    @Test
    fun `refreshing a closed route is not a failed refresh`() = runTest {
        val service = FakeCommuteService().apply {
            trips = { _, _, criteria ->
                if (criteria.at == null) throw closedUntil("2026-10-18T04:12:00+07:00") else fixture
            }
        }
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
        backgroundScope.launch { repository.trips("KCI-CUK", "LRTJBDB-SET", JourneyCriteria()).observe().collect() }
        runCurrent()

        val refetched = repository.refresh("KCI-CUK", "LRTJBDB-SET")

        assertEquals(0, refetched.failed)
    }

    @Test
    fun `a picked departure is its own answer`() = runTest {
        val service = service()
        val repository = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))

        repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria()).fetch()
        repository.trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria(departure = Departure.At(Instant.parse("2026-10-05T03:20:00Z")))).fetch()

        assertEquals(2, service.tripsCalls)
    }

    @Test
    fun `a deadline goes to the API alone, and its answer keeps what it says`() = runTest {
        var sent: FakeCommuteService.TripCriteria? = null
        val service = FakeCommuteService().apply {
            trips = { _, _, criteria ->
                sent = criteria
                fixture.copy(
                    arriveBy = "2026-12-28T09:00:00+07:00",
                    journeys = fixture.journeys.map { it.copy(late = true, leaveBy = "2026-12-28T07:40:00+07:00") },
                )
            }
        }
        val by = Instant.parse("2026-12-28T02:00:00Z")

        val answer = JourneyRepositoryImpl(service, testQueryClient(backgroundScope, clock))
            .trips("KCI-BOO", "MRTJ-LBB", JourneyCriteria(departure = Departure.ArriveBy(by))).fetch().getOrNull()!!

        assertEquals(FakeCommuteService.TripCriteria(null, null, null, null, by.toString()), sent)
        assertEquals(by, answer.arriveBy)
        assertTrue(answer.journeys.all { it.late && it.leaveBy == Instant.parse("2026-12-28T00:40:00Z") })
    }
}
