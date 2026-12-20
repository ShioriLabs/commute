package id.shiorilabs.commute.feature.journey.domain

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
}
