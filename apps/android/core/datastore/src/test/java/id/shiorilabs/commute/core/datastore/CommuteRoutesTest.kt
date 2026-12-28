package id.shiorilabs.commute.core.datastore

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The web's `commute-places.test.ts`, for the routes. */
class CommuteRoutesTest {

    private val saved = CommutePlaces(home = CommutePlace("KCI-DP", 15), other = CommutePlace("KCI-SUD", 5), added = emptySet())
    private val kranji = saved.copy(back = CommuteBack(toId = "KCI-KRI"))
    private val there = SavedEntry.Route("KCI-DP", "KCI-SUD")
    private val home = SavedEntry.Route("KCI-SUD", "KCI-DP")
    private val toKranji = SavedEntry.Route("KCI-SUD", "KCI-KRI")
    private val others = listOf(SavedEntry.Station("KCI-MRI"), SavedEntry.Route("KCI-BOO", "KCI-DP"), SavedEntry.Station("MRTJ-DKA"))
    private val thamrin = CommutePlace("KCI-THB", 5)

    @Test
    fun `adds what is missing to the end, once`() {
        val first = syncCommuteRoutes(others, CommutePlaces(), saved)
        assertEquals(SyncedRoutes(others + there + home, setOf(there, home)), first)
        assertEquals(first, syncCommuteRoutes(first.entries, saved.copy(added = first.added), saved))
    }

    @Test
    fun `leaves saved pairs where they are`() {
        val entries = listOf(home) + others + there
        assertEquals(SyncedRoutes(entries, emptySet()), syncCommuteRoutes(entries, CommutePlaces(), saved))
    }

    @Test
    fun `keeps the old way there, and swaps a way home that followed it`() {
        val (entries, added) = syncCommuteRoutes(others, CommutePlaces(), saved)
        val last = SavedEntry.Station("KCI-CKI")
        assertEquals(
            others + there + SavedEntry.Route("KCI-THB", "KCI-DP") + last + SavedEntry.Route("KCI-DP", "KCI-THB"),
            syncCommuteRoutes(entries + last, saved.copy(added = added), saved.copy(other = thamrin)).entries,
        )
        assertEquals(others + there + toKranji, syncCommuteRoutes(entries, saved.copy(added = added), kranji).entries)
    }

    @Test
    fun `never removes a pair the rider saved`() {
        assertEquals(
            listOf(there, home, SavedEntry.Route("KCI-DP", "KCI-THB"), SavedEntry.Route("KCI-THB", "KCI-DP")),
            syncCommuteRoutes(listOf(there, home), saved, saved.copy(other = thamrin)).entries,
        )
    }

    @Test
    fun `keeps the old way home when the rider chose its stations`() {
        val (entries, added) = syncCommuteRoutes(emptyList(), CommutePlaces(), kranji)
        assertTrue(toKranji in syncCommuteRoutes(entries, kranji.copy(added = added), kranji.copy(other = thamrin)).entries)
    }

    @Test
    fun `adds nothing without two different stations`() {
        assertEquals(others, syncCommuteRoutes(others, CommutePlaces(), saved.copy(other = null)).entries)
        assertEquals(others, syncCommuteRoutes(others, CommutePlaces(), saved.copy(other = saved.home)).entries)
    }

    @Test
    fun `a commute is saved with both pairs in the list`() {
        assertTrue(isCommuteSaved(kranji, listOf(others[0], toKranji, there)))
        assertFalse(isCommuteSaved(kranji, listOf(there, home)))
        assertFalse(isCommuteSaved(CommutePlaces(), listOf(there, home)))
    }

    @Test
    fun `says which direction uses a pair`() {
        assertEquals(CommuteDirection.OUT, commuteUseOf(kranji, "KCI-DP", "KCI-SUD"))
        assertEquals(CommuteDirection.HOME, commuteUseOf(kranji, "KCI-SUD", "KCI-KRI"))
        assertNull(commuteUseOf(kranji, "KCI-SUD", "KCI-DP"))
    }

    @Test
    fun `a commute takes the minutes at each end, between two different stations`() {
        assertEquals(Commute("KCI-DP", "KCI-SUD", 15, 5), commuteOf(saved, CommuteDirection.OUT))
        assertEquals(Commute("KCI-SUD", "KCI-DP", 5, 0), commuteOf(saved, CommuteDirection.HOME))
        assertNull(commuteOf(saved.copy(other = null), CommuteDirection.OUT))
        assertNull(commuteOf(saved.copy(other = saved.home), CommuteDirection.OUT))
        assertNull(commuteOf(saved.withBack { it.copy(toId = "KCI-SUD") }, CommuteDirection.HOME))
    }

    @Test
    fun `the way home can end elsewhere, and follows the way there in the rest`() {
        assertEquals(Commute("KCI-DP", "KCI-SUD", 15, 5), commuteOf(kranji, CommuteDirection.OUT))
        assertEquals(Commute("KCI-SUD", "KCI-KRI", 5, 0), commuteOf(kranji, CommuteDirection.HOME))
        assertEquals(Commute("KCI-THB", "KCI-KRI", 8, 0), commuteOf(kranji.copy(other = CommutePlace("KCI-THB", 8)), CommuteDirection.HOME))
    }

    @Test
    fun `follows again when set back to the same value`() {
        assertEquals(CommuteBack(), kranji.withBack { it.copy(toId = "KCI-DP") }.back)
        assertNull(saved.withBack { it.copy(minutes = 5) }.back.minutes)
        assertEquals(0, saved.withBack { it.copy(minutes = 0) }.back.minutes)
    }

    @Test
    fun `filling a direction keeps its minutes, 10 when none were set`() {
        assertEquals(
            kranji.copy(home = CommutePlace("KCI-CUK", 15), other = thamrin),
            kranji.withRoute(CommuteDirection.OUT, "KCI-CUK", "KCI-THB"),
        )
        assertEquals(kranji, saved.withRoute(CommuteDirection.HOME, "KCI-SUD", "KCI-KRI"))
        assertEquals(CommutePlace("KCI-CUK", 10), CommutePlaces().withRoute(CommuteDirection.OUT, "KCI-CUK", "KCI-SUD").home)
    }
}
