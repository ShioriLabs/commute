package id.shiorilabs.commute.feature.trip.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import com.android.ide.common.rendering.api.SessionParams.RenderingMode
import id.shiorilabs.commute.core.trip.TripLeg
import id.shiorilabs.commute.core.ui.theme.CommuteTheme
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.ThemeLook
import id.shiorilabs.commute.feature.trip.ActiveTrip
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import java.time.Instant

/**
 * The live trip's timeline drawn without an emulator, to hold against the trip details'
 * (`JourneyScreenshotTest`): `:feature:trip:impl:recordPaparazziDebug` writes one image per case to
 * src/test/snapshots, which git ignores.
 */
@RunWith(Parameterized::class)
class TripStepsScreenshotTest(private val look: ThemeLook, private val fontScale: Float) {

    @get:Rule
    val paparazzi = Paparazzi(
        deviceConfig = DeviceConfig.PIXEL_5.copy(screenHeight = 6_000, fontScale = fontScale),
        renderingMode = RenderingMode.SHRINK,
        useDeviceResolution = true,
    )

    @Test
    fun waiting() = draw(TripPreviewData.changes(now))

    @Test
    fun riding() = draw(TripPreviewData.changes(now, leg = 0, position = 2.4))

    /** On the last ride, everything before it behind the rider. */
    @Test
    fun lastRide() = draw(TripPreviewData.changes(now, leg = 3, position = 0.5))

    /** A trip stored before its gates and crossings were kept. */
    @Test
    fun stored() {
        val trip = TripPreviewData.changes(now)
        val legs = trip.plan.legs.map { leg ->
            when (leg) {
                is TripLeg.Ride -> leg.copy(crossingVia = null, regates = false, spotWalk = null, changeHint = null, carPosition = null)
                is TripLeg.Transfer -> leg.copy(steps = emptyList())
            }
        }
        draw(trip.copy(plan = trip.plan.copy(legs = legs)))
    }

    private fun draw(trip: ActiveTrip) {
        val copy = TripCopy(paparazzi.context.resources, TripPreviewData.lines)
        paparazzi.snapshot {
            CommuteTheme(look) {
                LazyColumn(Modifier.fillMaxWidth().background(PageGround).padding(vertical = 16.dp)) {
                    tripSteps(trip, TripPreviewData.lines, copy, now)
                }
            }
        }
    }

    companion object {
        private val now: Instant = Instant.parse("2026-12-28T02:50:00Z")

        @JvmStatic
        @Parameterized.Parameters(name = "{0} x{1}")
        fun cases() = listOf(arrayOf<Any>(ThemeLook.Light, 1f), arrayOf<Any>(ThemeLook.Black, 1f), arrayOf<Any>(ThemeLook.Light, 1.3f))
    }
}
