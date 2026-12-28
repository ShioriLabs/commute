package id.shiorilabs.commute.feature.search.presentation

import arrow.core.Either
import arrow.core.left
import arrow.core.right
import id.shiorilabs.commute.core.datastore.CommutePlacesRepository
import id.shiorilabs.commute.core.datastore.FakePreferencesDataStore
import id.shiorilabs.commute.core.datastore.FarePreferencesRepository
import id.shiorilabs.commute.core.datastore.RecentSearch
import id.shiorilabs.commute.core.datastore.RecentSearchRepository
import id.shiorilabs.commute.core.datastore.RoutePins
import id.shiorilabs.commute.core.datastore.SavedRepository
import id.shiorilabs.commute.core.type.Failure
import id.shiorilabs.commute.core.type.UIState
import id.shiorilabs.commute.feature.search.data.SearchRepository
import id.shiorilabs.commute.feature.search.domain.Searchable
import id.shiorilabs.commute.feature.search.line
import id.shiorilabs.commute.feature.search.station
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SearchViewModelTest {

    private val manggarai = station("Manggarai", "KCI-MRI")
    private val cikarang = line("Lin Cikarang")

    private class FakeSearchRepository(var result: Either<Failure, List<Searchable>>) : SearchRepository {
        var calls = 0
        override suspend fun searchables(): Either<Failure, List<Searchable>> {
            calls++
            return result
        }
    }

    private val recents = RecentSearchRepository(FakePreferencesDataStore())
    private val saved = SavedRepository(FakePreferencesDataStore())
    private val fares = FarePreferencesRepository(FakePreferencesDataStore())

    @Before
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun viewModel(repository: SearchRepository) =
        SearchViewModel(repository, recents, saved, RoutePins(saved, CommutePlacesRepository(FakePreferencesDataStore(), saved)), fares)

    private suspend fun SearchViewModel.settled() = state.first { it !is UIState.Loading && it !is UIState.Idle }

    private suspend fun SearchViewModel.resultsFor(query: String): SearchResults {
        onQueryChange(query)
        return state.first {
            val results = (it as? UIState.Success)?.data?.results
            when (results) {
                is SearchResults.Found -> results.query == query
                is SearchResults.NotFound -> results.query == query
                else -> query.length < 2
            }
        }.let { (it as UIState.Success).data.results }
    }

    @Test
    fun `a short query shows the idle state`() = runTest {
        val vm = viewModel(FakeSearchRepository(listOf(manggarai, cikarang).right()))

        assertEquals(SearchResults.None, vm.resultsFor("m"))
    }

    @Test
    fun `a matching query ranks results`() = runTest {
        val vm = viewModel(FakeSearchRepository(listOf(manggarai, cikarang).right()))

        assertEquals(SearchResults.Found("mangga", listOf(manggarai)), vm.resultsFor("mangga"))
    }

    @Test
    fun `a query matching nothing is NotFound`() = runTest {
        val vm = viewModel(FakeSearchRepository(listOf(manggarai).right()))

        assertEquals(SearchResults.NotFound("zzzz"), vm.resultsFor("zzzz"))
    }

    @Test
    fun `a failed load is an Error, and retry loads again`() = runTest {
        val repository = FakeSearchRepository(Failure.Network.NoConnection().left())
        val vm = viewModel(repository)

        assertTrue(vm.settled() is UIState.Error)

        repository.result = listOf(manggarai).right()
        vm.retry()

        assertTrue(vm.settled() is UIState.Success)
        assertEquals(2, repository.calls)
    }

    @Test
    fun `opening a station records it as recent, a line does not`() = runTest {
        val vm = viewModel(FakeSearchRepository(listOf(manggarai, cikarang).right()))

        vm.onResultClick(cikarang)
        vm.onResultClick(manggarai)

        assertEquals(listOf(RecentSearch(RecentSearch.Type.STATION, "KCI-MRI")), recents.recents.first().map { it.copy(at = null) })
    }

    @Test
    fun `the pin toggles a saved station, and the state follows`() = runTest {
        val vm = viewModel(FakeSearchRepository(listOf(manggarai).right()))

        vm.onToggleSave("KCI-MRI")
        val pinned = vm.state.first {
            (it as? UIState.Success)?.data?.savedStationIds?.contains("KCI-MRI") == true
        } as UIState.Success

        assertEquals(listOf(manggarai), pinned.data.idle.saved)

        vm.onToggleSave("KCI-MRI")
        assertEquals(emptyList<String>(), saved.stationIds.first())
    }

    @Test
    fun `clearing the history empties places and pairs both`() = runTest {
        val vm = viewModel(FakeSearchRepository(listOf(manggarai).right()))
        vm.onResultClick(manggarai)
        fares.recordRoute("KCI-MRI", "KCI-SUD")

        vm.onClearHistory()

        assertEquals(emptyList<RecentSearch>(), recents.recents.first())
        assertEquals(0, fares.recentRoutes.first().size)
    }

    @Test
    fun `places and pairs interleave newest first, a pair naming its pin`() = runTest {
        val sudirman = station("Sudirman", "KCI-SUD")
        val vm = viewModel(FakeSearchRepository(listOf(manggarai, sudirman).right()))
        vm.onResultClick(manggarai)
        // Stamped by the wall clock: the pair lands a moment later.
        Thread.sleep(5)
        fares.recordRoute("KCI-MRI", "KCI-SUD")
        saved.toggleRoute("KCI-MRI", "KCI-SUD")

        val idle = vm.state.first {
            (it as? UIState.Success)?.data?.idle?.history?.size == 2 &&
                ((it.data.idle.history[0] as? HistoryRow.Route)?.saved == true)
        } as UIState.Success

        assertEquals(
            listOf(HistoryRow.Route("KCI-MRI", "KCI-SUD", manggarai, sudirman, saved = true), HistoryRow.Place(manggarai)),
            idle.data.idle.history,
        )
    }
}
