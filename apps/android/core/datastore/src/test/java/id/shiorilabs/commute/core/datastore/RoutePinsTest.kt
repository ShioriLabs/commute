package id.shiorilabs.commute.core.datastore

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RoutePinsTest {

    private val saved = SavedRepository(FakePreferencesDataStore())
    private val places = CommutePlacesRepository(FakePreferencesDataStore(), saved)
    private val pins = RoutePins(saved, places)
    private val there = SavedEntry.Route("KCI-DP", "KCI-SUD")
    private val home = SavedEntry.Route("KCI-SUD", "KCI-DP")

    @Test
    fun `a pair the commute doesn't use is pinned and unpinned at once`() = runTest {
        pins.toggle("KCI-DP", "KCI-BOO")
        assertEquals(listOf(SavedEntry.Route("KCI-DP", "KCI-BOO")), saved.entries.first())
        pins.toggle("KCI-DP", "KCI-BOO")
        assertEquals(emptyList<SavedEntry>(), saved.entries.first())
        assertNull(pins.asking.value)
    }

    @Test
    fun `unpinning one it uses asks first, and pinning it back doesn't`() = runTest {
        places.save { it.copy(home = CommutePlace("KCI-DP"), other = CommutePlace("KCI-SUD")) }

        pins.toggle("KCI-SUD", "KCI-DP")
        assertEquals(CommuteUnpin(home, CommuteDirection.HOME), pins.asking.value)
        pins.dismiss()
        assertEquals(listOf(there, home), saved.entries.first())

        pins.toggle("KCI-SUD", "KCI-DP")
        pins.confirm()
        assertNull(pins.asking.value)
        assertEquals(listOf(there), saved.entries.first())
        assertNull(places.commute.first())

        pins.toggle("KCI-SUD", "KCI-DP")
        assertNull(pins.asking.value)
        assertEquals("KCI-DP", places.commute.first()?.home?.stationId)
    }
}
