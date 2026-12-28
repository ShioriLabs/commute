package id.shiorilabs.commute.core.datastore

import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.DayOfWeek

class CommutePlacesRepositoryTest {

    private val saved = CommutePlaces(
        home = CommutePlace("KCI-DP", 15),
        other = CommutePlace("KCI-SUD", 5),
        back = CommuteBack(toId = "KCI-KRI", minutes = 0),
        startsAt = 8 * 60,
        endsAt = 16 * 60,
        days = setOf(DayOfWeek.MONDAY, DayOfWeek.SUNDAY),
        holidays = true,
        remindHome = true,
        added = setOf(SavedEntry.Route("KCI-SUD", "KCI-KRI")),
    )
    private val there = SavedEntry.Route("KCI-DP", "KCI-SUD")
    private val home = SavedEntry.Route("KCI-SUD", "KCI-DP")
    private val station = SavedEntry.Station("KCI-MRI")

    private val entries = SavedRepository(FakePreferencesDataStore())
    private val repository = CommutePlacesRepository(FakePreferencesDataStore(), entries)

    @Test
    fun `writes, reads and clears`() = runTest {
        assertEquals(CommutePlaces(), repository.places.first())

        repository.update { saved }
        assertEquals(saved, repository.places.first())

        repository.update { it.copy(home = null, days = emptySet()) }
        assertEquals(saved.copy(home = null, days = emptySet()), repository.places.first())

        repository.clear()
        assertEquals(CommutePlaces(), repository.places.first())
    }

    @Test
    fun `reminds of nothing in places stored before there were reminders`() {
        val places = parseCommutePlaces("""{"home":{"stationId":"KCI-DP","minutes":15},"holidays":true}""")
        assertEquals(CommutePlaces(home = CommutePlace("KCI-DP", 15), holidays = true), places)
        assertEquals(false to false, places.remindOut to places.remindHome)
    }

    @Test
    fun `keeps the last reminder each way, until cleared`() = runTest {
        listOf("OUT:1", "HOME:2", "OUT:3").forEach { repository.setReminded(it) }
        assertEquals(setOf("HOME:2", "OUT:3"), repository.reminded.first())

        repository.clear()
        assertEquals(emptySet<String>(), repository.reminded.first())
    }

    @Test
    fun `anything unreadable is nothing set up`() {
        for (raw in listOf(null, "", "{", "null", "[]", "3", "\"KCI-DP\"")) assertEquals(CommutePlaces(), parseCommutePlaces(raw))
    }

    @Test
    fun `drops only the bad fields`() {
        val raw = """{"home":{"stationId":"KCI-DP","minutes":15},"other":{"stationId":7},"label":"KANTOR","back":{"from":7,"to":"KCI-KRI","minutes":"x"},"added":"x","startsAt":5000,"endsAt":"x","days":"WD","holidays":1}"""

        assertEquals(CommutePlaces(home = CommutePlace("KCI-DP", 15), back = CommuteBack(toId = "KCI-KRI")), parseCommutePlaces(raw))
    }

    @Test
    fun `saves its pairs, and clearing removes only those`() = runTest {
        entries.replace(listOf(station, there))
        repository.save { it.copy(home = saved.home, other = saved.other, back = CommuteBack(toId = "KCI-KRI")) }
        val toKranji = SavedEntry.Route("KCI-SUD", "KCI-KRI")
        assertEquals(listOf(station, there, toKranji), entries.entries.first())
        assertEquals(setOf(toKranji), repository.places.first().added)

        repository.clear()
        assertEquals(listOf(station, there), entries.entries.first())
    }

    @Test
    fun `there is a commute while both pairs are saved`() = runTest {
        repository.save { it.copy(home = saved.home, other = saved.other) }
        assertEquals(repository.places.first(), repository.commute.first())
        entries.toggleRoute("KCI-SUD", "KCI-DP")
        assertEquals(null, repository.commute.first())
        entries.toggleRoute("KCI-SUD", "KCI-DP")
        assertEquals(repository.places.first(), repository.commute.first())
    }

    @Test
    fun `saves the pairs of an older commute once`() = runTest {
        entries.replace(listOf(station))
        repository.update { it.copy(home = saved.home, other = saved.other) }
        repository.backOnce()
        assertEquals(listOf(station, there, home), entries.entries.first())

        // Deleted later: stays deleted.
        entries.replace(listOf(station))
        repository.backOnce()
        assertEquals(listOf(station), entries.entries.first())
    }

    @Test
    fun `leaves a device without a commute alone`() = runTest {
        repository.update { it.copy(days = setOf(DayOfWeek.MONDAY)) }
        repository.backOnce()
        assertEquals(null, repository.places.first().added)
        assertEquals(emptyList<SavedEntry>(), entries.entries.first())
    }

    @Test
    fun `keeps real days only, and minutes whole and within range`() {
        assertEquals(setOf(DayOfWeek.MONDAY, DayOfWeek.FRIDAY), parseCommutePlaces("""{"days":[5,1,1,9,"x",0]}""").days)
        fun minutes(raw: String) = parseCommutePlaces("""{"home":{"stationId":"KCI-DP","minutes":$raw}}""").home?.minutes
        assertEquals(listOf(0, 0, 13, 90, 10), listOf("-4", "0", "12.6", "400", "null").map(::minutes))
    }
}
