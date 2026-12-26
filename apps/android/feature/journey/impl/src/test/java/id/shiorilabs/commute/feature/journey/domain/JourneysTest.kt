package id.shiorilabs.commute.feature.journey.domain

import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class JourneysTest {

    private val sudirmanToLebakBulus = journey(
        ride("KCI:B", "KCI-BOO", "KCI-MRI"),
        ride("KCI:C", "KCI-MRI", "KCI-SUD"),
        walk("KCI-SUD", "MRTJ-DKA", 90),
        ride("MRTJ:M", "MRTJ-DKA", "MRTJ-LBB"),
    )

    @Test
    fun `the journey key names the route's shape, transfers included`() {
        // The same key the web's journeyKey gives the first Bogor to Lebak Bulus option.
        assertEquals("B.BOO-MRI~C.MRI-SUD~_DKA~M.DKA-LBB", journeyKey(sudirmanToLebakBulus))
    }

    @Test
    fun `a key finds its journey, or nothing`() {
        val other = journey(ride("KCI:B", "KCI-BOO", "KCI-JAKK"))
        val journeys = listOf(other, sudirmanToLebakBulus)

        assertEquals(1, findJourneyByKey(journeys, "B.BOO-MRI~C.MRI-SUD~_DKA~M.DKA-LBB"))
        assertNull(findJourneyByKey(journeys, "B.BOO-THB"))
        assertNull(findJourneyByKey(journeys, null))
    }

    @Test
    fun `labels lead with price, whatever order the engine sent`() {
        assertEquals(
            listOf(JourneyLabel.CHEAPEST, JourneyLabel.LEAST_WALKING, JourneyLabel.SHORTEST_WAIT),
            sortJourneyLabels(listOf(JourneyLabel.SHORTEST_WAIT, JourneyLabel.LEAST_WALKING, JourneyLabel.CHEAPEST)),
        )
    }

    @Test
    fun `picking the other end's station swaps the pair`() {
        val pair = StationPair("A", "B")

        assertEquals(StationPair("B", "A"), pair.with(PairEnd.ORIGIN, "B"))
        assertEquals(StationPair("B", "A"), pair.with(PairEnd.DESTINATION, "A"))
        assertEquals(StationPair("C", "B"), pair.with(PairEnd.ORIGIN, "C"))
        assertEquals(StationPair("C", null), StationPair().with(PairEnd.ORIGIN, "C"))
    }

    private val eight = Instant.parse("2026-12-28T01:00:00Z")
    private fun at(minutes: Long) = eight.plusSeconds(minutes * 60)
    private fun train(minutes: Long) = journey(ride("KCI:B", "KCI-BOO", "KCI-MRI", departureAt = at(minutes)))
    private val bus = journey(ride("TJ:1", "TJ-A", "TJ-B"))

    @Test
    fun `nothing is said while a train or a bus can still be made`() {
        assertNull(arriveByNoticeOf(listOf(train(-10)), arriveBy = null, now = eight))
        assertNull(arriveByNoticeOf(listOf(train(-10), train(5)), at(60), eight))
        assertNull(arriveByNoticeOf(listOf(train(-10), bus.copy(leaveBy = at(5))), at(60), eight))
        // Within the minute a late train still gets.
        assertNull(arriveByNoticeOf(listOf(train(-1)), at(60), eight))
    }

    @Test
    fun `a missed deadline names the last way that would have made it`() {
        assertEquals(ArriveByNotice.Missed(at(-5)), arriveByNoticeOf(listOf(train(-20), train(-5), bus.copy(leaveBy = at(-2))), at(60), eight))
        assertEquals(ArriveByNotice.MissedBus(at(-3)), arriveByNoticeOf(listOf(bus.copy(leaveBy = at(-3))), at(60), eight))
    }

    @Test
    fun `with only late trains, no train is early enough`() {
        assertEquals(ArriveByNotice.Late(at(60)), arriveByNoticeOf(listOf(train(90).copy(late = true)), at(60), eight))
        assertNull(arriveByNoticeOf(listOf(bus), at(60), eight))
    }
}
