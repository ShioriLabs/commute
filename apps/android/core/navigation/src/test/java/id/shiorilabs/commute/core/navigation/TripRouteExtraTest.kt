package id.shiorilabs.commute.core.navigation

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TripRouteExtraTest {

    @Test
    fun `a trip comes back as it went`() {
        val route = Route.Trip("KCI-DP", "KCI-SUD", "KCI:B|KCI-DP>KCI-SUD", boardingClock = "0752", arriveBy = "2026-12-28T08:55:00+07:00")
        assertEquals(route, decodeTripRoute(encodeTripRoute(route)))
    }

    @Test
    fun `anything else is no trip`() {
        for (raw in listOf("", "{", "[]", "{}", """{"fromId":"KCI-DP"}""")) assertNull(decodeTripRoute(raw))
    }
}
