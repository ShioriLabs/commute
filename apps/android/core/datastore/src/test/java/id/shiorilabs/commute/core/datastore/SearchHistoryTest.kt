package id.shiorilabs.commute.core.datastore

import androidx.datastore.preferences.core.preferencesOf
import androidx.datastore.preferences.core.stringPreferencesKey
import id.shiorilabs.commute.core.datastore.RecentSearch.Type.HUB
import id.shiorilabs.commute.core.datastore.RecentSearch.Type.STATION
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

/** The web's recents.test.ts "history" cases. */
class SearchHistoryTest {

    private fun ids(items: List<HistoryItem>) = items.map { item ->
        when (item) {
            is HistoryItem.Place -> item.entry.id
            is HistoryItem.Pair -> "${item.route.fromId}>${item.route.toId}"
        }
    }

    @Test
    fun `stamps new entries`() = runTest {
        val recents = RecentSearchRepository(FakePreferencesDataStore()).apply { now = { 1000L } }
        val fares = FarePreferencesRepository(FakePreferencesDataStore()).apply { now = { 1000L } }

        recents.record(RecentSearch(STATION, "KCI-MRI"))
        fares.recordRoute("A", "B")

        assertEquals(1000L, recents.recents.first()[0].at)
        assertEquals(1000L, fares.recentRoutes.first()[0].at)
    }

    @Test
    fun `interleaves stations and routes newest first`() {
        val merged = mergeHistory(
            listOf(RecentSearch(STATION, "S1", at = 30), RecentSearch(HUB, "H1", at = 10)),
            listOf(RecentRoute("A", "B", at = 20)),
        )

        assertEquals(listOf("S1", "A>B", "H1"), ids(merged))
    }

    @Test
    fun `puts legacy unstamped entries last, stations before routes`() {
        val merged = mergeHistory(
            listOf(RecentSearch(STATION, "OLD"), RecentSearch(STATION, "NEW", at = 5)),
            listOf(RecentRoute("X", "Y"), RecentRoute("A", "B", at = 1)),
        )

        assertEquals(listOf("NEW", "A>B", "OLD", "X>Y"), ids(merged))
    }

    @Test
    fun `still reads entries stored before stamps`() = runTest {
        val repository = RecentSearchRepository(
            FakePreferencesDataStore(
                preferencesOf(stringPreferencesKey("recent_searches") to """[{"type":"STATION","id":"KCI-MRI"}]"""),
            ),
        )

        assertEquals(listOf(RecentSearch(STATION, "KCI-MRI")), repository.recents.first())
    }
}
