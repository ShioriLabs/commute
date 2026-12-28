package id.shiorilabs.commute.feature.journey.presentation.commute

import arrow.core.Either
import arrow.core.right
import id.shiorilabs.commute.core.datastore.CommutePlace
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.FakePreferencesDataStore
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.query.Query
import id.shiorilabs.commute.core.query.Resource
import id.shiorilabs.commute.core.type.Failure
import id.shiorilabs.commute.feature.journey.data.JourneyRepository
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.feature.journey.domain.Departure
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyCriteria
import id.shiorilabs.commute.feature.journey.domain.TripAnswer
import id.shiorilabs.commute.feature.journey.domain.journey
import id.shiorilabs.commute.feature.journey.domain.ride
import id.shiorilabs.commute.feature.journey.domain.stop
import id.shiorilabs.commute.feature.station.data.LineRepository
import id.shiorilabs.commute.feature.station.domain.LineInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.onCompletion
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

@OptIn(ExperimentalCoroutinesApi::class)
class CommuteCardViewModelTest {

    private data class Asked(val fromId: String, val toId: String, val departure: Departure)

    private class FakeJourneyRepository : JourneyRepository {
        val answers = mutableMapOf<Asked, MutableStateFlow<Query<TripAnswer>>>()

        /** Observed right now. */
        val observed = mutableListOf<Asked>()
        var starts = 0

        fun answer(asked: Asked) = answers.getOrPut(asked) { MutableStateFlow(Query(isFetching = true)) }

        override fun trips(fromId: String, toId: String, criteria: JourneyCriteria) = object : Resource<TripAnswer> {
            private val asked = Asked(fromId, toId, criteria.departure)

            override suspend fun fetch(): Either<Failure, TripAnswer> = error("The card observes its trips")

            override fun observe(): Flow<Query<TripAnswer>> = answer(asked)
                .onStart {
                    observed += asked
                    starts++
                }
                .onCompletion { observed -= asked }

            override fun cached(): TripAnswer? = null
        }
    }

    private class FakeLineRepository : LineRepository {
        override val dictionary = MutableStateFlow<Map<String, LineInfo>>(emptyMap())

        override suspend fun lines(): Either<Failure, Map<String, LineInfo>> = emptyMap<String, LineInfo>().right()
    }

    /** A Monday. */
    private fun at(clock: String, day: Int = 28): Instant = Instant.parse("2026-12-${day}T$clock:00+07:00")

    private fun trip(departs: Instant, arrives: Instant): Journey =
        journey(ride("KCI:B", "KCI-DP", "KCI-SUD", departureAt = departs)).copy(arrivalAt = arrives)

    private fun answered(journey: Journey) = Query(TripAnswer(stop("KCI-DP"), stop("KCI-SUD"), listOf(journey)))

    private val saved = SavedRepository(FakePreferencesDataStore())
    private val places = CommutePlacesRepository(FakePreferencesDataStore(), saved)
    private val journeys = FakeJourneyRepository()

    private val toWork = Asked("KCI-DP", "KCI-SUD", Departure.ArriveBy(at("08:55")))
    private val toWorkNow = toWork.copy(departure = Departure.Now)
    private val homeNow = Asked("KCI-SUD", "KCI-DP", Departure.Now)

    @Before
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private suspend fun setUpPlaces() =
        places.save { it.copy(home = CommutePlace("KCI-DP", 15), other = CommutePlace("KCI-SUD", 5)) }

    private fun viewModel(now: Instant) = CommuteCardViewModel(
        places,
        FarePreferencesRepository(FakePreferencesDataStore()),
        journeys,
        FakeLineRepository(),
        Clock.fixed(now, ZoneOffset.ofHours(7)),
    )

    private val CommuteCardViewModel.shown get() = state.value as CommuteCardUiState.Shown

    @Test
    fun `is hidden until both places are set, and asks nothing`() = runTest {
        val viewModel = viewModel(at("07:00"))
        assertEquals(CommuteCardUiState.Hidden, viewModel.state.value)
        assertTrue(journeys.observed.isEmpty())

        setUpPlaces()
        assertTrue(viewModel.shown.trip.isLoading)
        assertEquals(listOf(toWork), journeys.observed)
    }

    @Test
    fun `goes with either of its pairs, and comes back with it`() = runTest {
        setUpPlaces()
        val viewModel = viewModel(at("07:00"))
        saved.toggleRoute("KCI-SUD", "KCI-DP")
        assertEquals(CommuteCardUiState.Hidden, viewModel.state.value)
        assertTrue(journeys.observed.isEmpty())

        saved.toggleRoute("KCI-SUD", "KCI-DP")
        assertEquals(CommuteDirection.OUT, viewModel.shown.direction)
    }

    @Test
    fun `an answer held already is planned on at once`() = runTest {
        setUpPlaces()
        journeys.answer(toWork).value = answered(trip(at("07:52"), at("08:44")))

        val trip = viewModel(at("07:00")).shown.trip

        assertEquals(at("07:37"), trip.plan?.leaveAt)
        assertEquals(listOf(toWork), journeys.observed)
    }

    @Test
    fun `asks what leaves now once the last train has gone, keeping the deadline's answer`() = runTest {
        setUpPlaces()
        journeys.answer(toWork).value = answered(trip(at("07:52"), at("08:44")))
        journeys.answer(toWorkNow).value = answered(trip(at("08:05"), at("08:57")))
        val viewModel = viewModel(at("07:30"))

        viewModel.onClockTick(at("07:38"))

        assertTrue(viewModel.shown.trip.late)
        assertEquals(at("08:05"), viewModel.shown.trip.plan?.boardsAt)
        assertEquals(setOf(toWork, toWorkNow), journeys.observed.toSet())
    }

    @Test
    fun `asks again as the slot turns, the answer staying up`() = runTest {
        setUpPlaces()
        journeys.answer(toWork).value = answered(trip(at("07:52"), at("08:44")))
        val viewModel = viewModel(at("07:10"))
        assertEquals(1, journeys.starts)

        viewModel.onClockTick(at("07:19"))
        assertEquals(1, journeys.starts)
        viewModel.onClockTick(at("07:20"))

        assertEquals(2, journeys.starts)
        assertEquals(at("07:37"), viewModel.shown.trip.plan?.leaveAt)
        assertEquals(listOf(toWork), journeys.observed)
    }

    @Test
    fun `a flip shows the other way for now, and lasts until the time turns it`() = runTest {
        setUpPlaces()
        val viewModel = viewModel(at("07:00"))

        viewModel.flip()
        assertEquals(CommuteDirection.HOME, viewModel.shown.direction)
        assertNull(viewModel.shown.at)
        assertEquals(listOf(homeNow), journeys.observed)

        // Turned home by itself, so no longer flipped, and not again the next morning.
        viewModel.onClockTick(at("10:00"))
        assertEquals(CommuteDirection.HOME, viewModel.shown.direction)
        assertEquals(at("17:00"), viewModel.shown.at)
        viewModel.onClockTick(at("07:00", 29))
        assertEquals(CommuteDirection.OUT, viewModel.shown.direction)

        viewModel.flip()
        viewModel.flip()
        assertEquals(at("09:00", 29), viewModel.shown.at)
    }

    @Test
    fun `goes on a day off, letting go of its requests`() = runTest {
        setUpPlaces()
        val viewModel = viewModel(at("20:00"))
        assertEquals(CommuteDirection.HOME, viewModel.shown.direction)

        places.update { it.copy(days = emptySet()) }

        assertEquals(CommuteCardUiState.Hidden, viewModel.state.value)
        assertTrue(journeys.observed.isEmpty())
    }

    @Test
    fun `a retry asks again after a failure`() = runTest {
        setUpPlaces()
        journeys.answer(homeNow).value = Query(failure = Failure.Network.NoConnection(cause = java.net.UnknownHostException()))
        val viewModel = viewModel(at("18:00"))
        assertTrue(viewModel.shown.trip.isOffline)

        journeys.answer(homeNow).value = answered(trip(at("18:20"), at("19:00")))
        viewModel.retry()

        assertEquals(at("18:15"), viewModel.shown.trip.plan?.leaveAt)
    }
}
