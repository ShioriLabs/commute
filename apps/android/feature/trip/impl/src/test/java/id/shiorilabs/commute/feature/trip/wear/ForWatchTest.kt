package id.shiorilabs.commute.feature.trip.wear

import id.shiorilabs.commute.core.trip.PositionSource
import id.shiorilabs.commute.core.trip.SpeedSample
import id.shiorilabs.commute.core.trip.TripLocationMode
import id.shiorilabs.commute.core.trip.TripPhase
import id.shiorilabs.commute.core.trip.TripState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test
import java.time.Instant

class ForWatchTest {

    private val start = Instant.parse("2026-10-05T01:00:00Z")

    private val state = TripState(
        legIndex = 0,
        phase = TripPhase.RIDING,
        confirmedPosition = 2.0,
        position = 2.0,
        source = PositionSource.CONFIRMED,
        confirmedAt = start,
        hasLocation = true,
        locationMode = TripLocationMode.PRECISE,
        startedAt = start,
    )

    @Test
    fun `a fix that only moves the engine's bookkeeping sends the watch nothing`() {
        val next = state.copy(
            confirmedAt = start.plusSeconds(5),
            sightedPosition = 0.1,
            boardingFixes = 1,
            stopTimes = mapOf("0:2" to 5_000L),
            stoodAt = "0:2",
            standingSinceMs = 5_000L,
            standingHeld = true,
            pullingOutFixes = 1,
            pullingOutSpeed = 3f,
            recentSpeeds = listOf(SpeedSample(5_000L, 3f)),
            passingFrom = 2.1,
        )
        assertEquals(state.forWatch(), next.forWatch())
    }

    @Test
    fun `what the watch draws still reaches it`() {
        assertNotEquals(state.forWatch(), state.copy(position = 2.5).forWatch())
        assertNotEquals(state.forWatch(), state.copy(clockOffsetS = 120).forWatch())
        assertNotEquals(state.forWatch(), state.copy(source = PositionSource.ESTIMATED).forWatch())
    }
}
