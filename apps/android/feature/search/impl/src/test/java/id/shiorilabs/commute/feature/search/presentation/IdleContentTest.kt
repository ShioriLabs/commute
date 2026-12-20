package id.shiorilabs.commute.feature.search.presentation

import id.shiorilabs.commute.core.datastore.HistoryItem
import id.shiorilabs.commute.core.datastore.RecentRoute
import id.shiorilabs.commute.core.datastore.RecentSearch
import id.shiorilabs.commute.feature.search.hub
import id.shiorilabs.commute.feature.search.line
import id.shiorilabs.commute.feature.search.station
import org.junit.Assert.assertEquals
import org.junit.Test

class IdleContentTest {

    private val manggarai = station("Manggarai", "KCI-MRI")
    private val sudirman = station("Sudirman", "KCI-SUD")
    private val dukuhAtas = hub("Dukuh Atas", "dukuh-atas")
    private val cikarang = line("Lin Cikarang")
    private val index = listOf(manggarai, sudirman, dukuhAtas, cikarang)

    private fun place(type: RecentSearch.Type, id: String) = HistoryItem.Place(RecentSearch(type, id))

    @Test
    fun `history resolves places and pairs in its own order`() {
        val idle = idleContent(
            searchables = index,
            history = listOf(
                place(RecentSearch.Type.HUB, "dukuh-atas"),
                HistoryItem.Pair(RecentRoute("KCI-SUD", "KCI-MRI")),
                place(RecentSearch.Type.STATION, "KCI-MRI"),
            ),
            savedStationIds = emptyList(),
            savedRoutes = setOf("KCI-SUD" to "KCI-MRI"),
        )

        assertEquals(
            listOf(
                HistoryRow.Place(dukuhAtas),
                HistoryRow.Route("KCI-SUD", "KCI-MRI", sudirman, manggarai, saved = true),
                HistoryRow.Place(manggarai),
            ),
            idle.history,
        )
    }

    @Test
    fun `saved stations keep the rider's order`() {
        val idle = idleContent(index, emptyList(), savedStationIds = listOf("KCI-SUD", "KCI-MRI"))

        assertEquals(listOf(sudirman, manggarai), idle.saved)
    }

    @Test
    fun `an id the index does not know is skipped, and a pair with either end unknown`() {
        val idle = idleContent(
            searchables = index,
            history = listOf(
                place(RecentSearch.Type.HUB, "gone"),
                HistoryItem.Pair(RecentRoute("KCI-MRI", "KCI-GONE")),
            ),
            savedStationIds = listOf("KCI-GONE", "KCI-SUD"),
        )

        assertEquals(emptyList<HistoryRow>(), idle.history)
        assertEquals(listOf(sudirman), idle.saved)
    }

    @Test
    fun `lines group by operator in the index's order`() {
        val bogor = line("Lin Bogor").copy(subtitle = "Commuter Line")
        val lrt = line("Lin Bekasi").copy(subtitle = "LRT Jabodebek", operator = "LRTJBDB")
        val cikarangKci = cikarang.copy(subtitle = "Commuter Line")

        assertEquals(
            listOf("Commuter Line" to listOf(bogor, cikarangKci), "LRT Jabodebek" to listOf(lrt)),
            lineGroups(listOf(bogor, lrt, cikarangKci)),
        )
    }
}
