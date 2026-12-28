package id.shiorilabs.commute.feature.settings.presentation.commuteplaces

import arrow.core.Either
import arrow.core.right
import id.shiorilabs.commute.core.datastore.Commute
import id.shiorilabs.commute.core.datastore.CommuteDirection
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.FakePreferencesDataStore
import id.shiorilabs.commute.core.datastore.SavedEntry
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.datastore.commuteOf
import id.shiorilabs.commute.core.query.resourceOnce
import id.shiorilabs.commute.core.time.ServiceDayName
import id.shiorilabs.commute.core.type.Failure
import id.shiorilabs.commute.feature.station.data.StationRepository
import id.shiorilabs.commute.feature.station.domain.Frequency
import id.shiorilabs.commute.feature.station.domain.LineTimetable
import id.shiorilabs.commute.feature.station.domain.Station
import id.shiorilabs.commute.feature.station.domain.Transfer
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class CommutePlacesViewModelTest {

    private object Stations : StationRepository {
        override fun station(stationId: String) =
            resourceOnce<Station> { Station(stationId, "Name of $stationId", "KCI", stationId, emptyList()).right() as Either<Failure, Station> }

        override fun timetable(stationId: String, day: ServiceDayName) = resourceOnce { emptyList<LineTimetable>().right() }
        override fun transfers(stationId: String) = resourceOnce { emptyList<Transfer>().right() }
        override fun frequencies(stationId: String, day: ServiceDayName, hour: Int) = resourceOnce { emptyList<Frequency>().right() }
    }

    private val saved = SavedRepository(FakePreferencesDataStore())
    private val places = CommutePlacesRepository(FakePreferencesDataStore(), saved)

    @Before
    fun setUp() = Dispatchers.setMain(UnconfinedTestDispatcher())

    @After
    fun tearDown() = Dispatchers.resetMain()

    private suspend fun TestScope.viewModel() = CommutePlacesViewModel(places, saved, Stations).also { viewModel ->
        backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) { viewModel.state.collect {} }
        viewModel.state.filterNotNull().first()
    }

    @Test
    fun `an edit is stored with its pairs on Atur, and dropped when closed`() = runTest {
        val viewModel = viewModel()
        viewModel.onEdit(CommuteDirection.OUT)
        viewModel.setStation(RouteEnd.FROM, "KCI-DP", "Depok")
        viewModel.onCloseEdit()
        assertNull(places.places.first().home)

        viewModel.onEdit(CommuteDirection.OUT)
        viewModel.setStation(RouteEnd.FROM, "KCI-DP", "Depok")
        viewModel.setStation(RouteEnd.TO, "KCI-SUD", "Sudirman")
        viewModel.setMinutes(400)
        viewModel.setMinutesAfter(5)
        viewModel.setTime(8 * 60)
        assertEquals(emptyList<SavedEntry>(), saved.entries.first())
        viewModel.saveEdit()

        val stored = places.places.first()
        assertEquals(Commute("KCI-DP", "KCI-SUD", 90, 5), commuteOf(stored, CommuteDirection.OUT))
        assertEquals(8 * 60 to 17 * 60, stored.startsAt to stored.endsAt)
        assertEquals(listOf(SavedEntry.Route("KCI-DP", "KCI-SUD"), SavedEntry.Route("KCI-SUD", "KCI-DP")), saved.entries.first())
    }

    @Test
    fun `the way home is changed on its own, also from a saved route`() = runTest {
        saved.toggleRoute("KCI-SUD", "KCI-KRI")
        val viewModel = viewModel()
        viewModel.onEdit(CommuteDirection.OUT)
        viewModel.fillFrom(SavedEntry.Route("KCI-DP", "KCI-SUD"))
        viewModel.saveEdit()
        viewModel.onEdit(CommuteDirection.HOME)
        viewModel.fillFrom(SavedEntry.Route("KCI-SUD", "KCI-KRI"))
        viewModel.setMinutes(3)
        viewModel.setTime(18 * 60)
        viewModel.saveEdit()

        val stored = places.places.first()
        assertEquals(Commute("KCI-DP", "KCI-SUD", 10, 10), commuteOf(stored, CommuteDirection.OUT))
        assertEquals(Commute("KCI-SUD", "KCI-KRI", 3, 0), commuteOf(stored, CommuteDirection.HOME))
        assertEquals(18 * 60, stored.endsAt)
        assertEquals("Name of KCI-KRI", viewModel.state.value?.names?.get("KCI-KRI"))
        assertEquals(listOf(SavedEntry.Route("KCI-SUD", "KCI-KRI"), SavedEntry.Route("KCI-DP", "KCI-SUD")), saved.entries.first())
    }
}
