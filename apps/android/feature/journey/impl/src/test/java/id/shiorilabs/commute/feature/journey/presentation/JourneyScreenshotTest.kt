package id.shiorilabs.commute.feature.journey.presentation

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.cash.paparazzi.DeviceConfig
import app.cash.paparazzi.Paparazzi
import com.android.ide.common.rendering.api.SessionParams.RenderingMode
import id.shiorilabs.commute.core.ui.theme.CommuteTheme
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.ThemeLook
import id.shiorilabs.commute.feature.journey.domain.ChangeStep
import id.shiorilabs.commute.feature.journey.domain.CrossingVia
import id.shiorilabs.commute.feature.journey.domain.ExitDoor
import id.shiorilabs.commute.feature.journey.domain.Fee
import id.shiorilabs.commute.feature.journey.domain.Journey
import id.shiorilabs.commute.feature.journey.domain.JourneyLeg
import id.shiorilabs.commute.feature.journey.domain.JourneyStop
import id.shiorilabs.commute.feature.journey.domain.LegDeparture
import id.shiorilabs.commute.feature.journey.domain.ServiceLine
import id.shiorilabs.commute.feature.journey.domain.SpotWalk
import id.shiorilabs.commute.feature.journey.domain.resolveTimedLegs
import id.shiorilabs.commute.feature.journey.presentation.components.JourneyCards
import id.shiorilabs.commute.feature.journey.presentation.components.JourneyOptionRow
import id.shiorilabs.commute.feature.journey.presentation.components.JourneySummary
import id.shiorilabs.commute.feature.station.domain.LineInfo
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized
import java.time.Instant

/**
 * The trip detail drawn without an emulator, to look at: `:feature:journey:impl:recordPaparazziDebug`
 * writes one image per case to src/test/snapshots, which git ignores.
 */
@RunWith(Parameterized::class)
class JourneyScreenshotTest(private val look: ThemeLook, private val fontScale: Float) {

    @get:Rule
    val paparazzi = Paparazzi(
        // A phone's width, with height for the whole page; SHRINK then trims it to what is drawn.
        deviceConfig = DeviceConfig.PIXEL_5.copy(screenHeight = 6_000, fontScale = fontScale),
        renderingMode = RenderingMode.SHRINK,
        useDeviceResolution = true,
    )

    @Test
    fun trip() = draw(trip)

    @Test
    fun onFoot() = draw(onFoot)

    @Test
    fun paidCorridor() = draw(paidCorridor)

    private fun draw(journey: Journey) = paparazzi.snapshot {
        CommuteTheme(look) {
            Column(Modifier.fillMaxWidth().background(PageGround).padding(16.dp)) {
                JourneyOptionRow(journey = journey, lines = lines, now = now, onSelect = {})
                JourneySummary(journey = journey, lines = lines, now = now)
                JourneyCards(
                    journey = journey,
                    timed = resolveTimedLegs(journey.legs, picks = emptyMap()),
                    lines = lines,
                    now = now,
                    onPick = { _, _ -> },
                )
            }
        }
    }

    companion object {

        private const val CORRIDOR = "Transit berbayar via Peron Sudirman"

        @JvmStatic
        @Parameterized.Parameters(name = "{0}-{1}")
        fun cases(): List<Array<Any>> =
            ThemeLook.entries.map { arrayOf<Any>(it, 1f) } + listOf(arrayOf<Any>(ThemeLook.Light, 0.8f), arrayOf<Any>(ThemeLook.Light, 1.3f))

        // A Monday morning, inside MRT's women-only hours.
        private val now = Instant.parse("2026-12-28T00:50:00Z")

        private fun at(minutes: Long) = now.plusSeconds(minutes * 60)

        private val lines = mapOf(
            "KCI:C" to LineInfo("Lin Cikarang", "C", "#25B8EB", "KCI"),
            "LRTJBDB:BK" to LineInfo("Lin Bekasi", "BK", "#006838", "LRTJBDB"),
            "MRTJ:M" to LineInfo("Lin Utara Selatan", "M", "#CB2C51", "MRTJ"),
            "KCI:A" to LineInfo("Lin Soekarno-Hatta", "A", "#1B2A6B", "KCI"),
        )

        private val cakung = JourneyStop("KCI-CUK", "Cakung")
        private val sudirman = JourneyStop("KCI-SUD", "Sudirman")
        private val dukuhAtas = JourneyStop("LRTJBDB-DKA", "Dukuh Atas Bank Syariah Indonesia")
        private val mrtDukuhAtas = JourneyStop("MRTJ-DKA", "Dukuh Atas BNI")
        private val duri = JourneyStop("KCI-DU", "Duri")
        private val airport = JourneyStop("KCI-BST", "Bandara Soekarno-Hatta")

        private fun ride(line: String, from: JourneyStop, to: JourneyStop, leaves: Long, takes: Long, headsign: String): JourneyLeg.Ride {
            val trains = (0L until 3).map { LegDeparture(at(leaves + it * 12), at(leaves + it * 12 + takes), "$line-$it", line, headsign) }
            return JourneyLeg.Ride(
                line = line,
                operator = line.substringBefore(':'),
                from = from,
                to = to,
                stationCount = 4,
                stops = listOf(from, JourneyStop("X-1", "Antara"), to),
                headsign = headsign,
                distanceM = 14_987,
                serviceLines = listOf(ServiceLine(line, headsign)),
                departureAt = trains[0].departureAt,
                arrivalAt = trains[0].arrivalAt,
                lastService = false,
                platformCode = null,
                tripId = trains[0].tripId,
                upcomingDepartures = trains,
                minChangeS = 300,
            )
        }

        /** Every kind of step: a door out and in, a shut crossing, a change on the spot, names that wrap. */
        private val trip = journey(
            ride("LRTJBDB:BK", cakung, dukuhAtas, 4, 20, "Dukuh Atas Bank Syariah Indonesia").copy(carPosition = 4, carPositionFor = "LRTJBDB-DKA:B"),
            JourneyLeg.Transfer(
                dukuhAtas, sudirman, 310, fare = null, corridorLabel = null,
                steps = listOf(
                    ChangeStep.Gate(out = true, tap = true, door = ExitDoor("B", "JPM Dukuh Atas")),
                    ChangeStep.Walk(dukuhAtas, sudirman, 310, 259),
                    ChangeStep.Gate(out = false, tap = true, door = ExitDoor("C")),
                ),
            ),
            ride("KCI:C", sudirman, duri, 32, 12, "Angke").copy(platformCode = "2", crossingVia = CrossingVia.CONCOURSE, carPosition = 3, carPositionFor = "transfer:A"),
            ride("KCI:A", duri, airport, 52, 30, "Bandara Soekarno-Hatta").copy(platformCode = "5", lastService = true, regates = true, spotWalk = SpotWalk(CrossingVia.CONCOURSE, 175)),
        )

        private val onFoot = journey(
            JourneyLeg.Transfer(
                mrtDukuhAtas, sudirman, 90, fare = null, corridorLabel = null,
                steps = listOf(ChangeStep.Gate(out = true, tap = false, door = ExitDoor("D")), ChangeStep.Walk(mrtDukuhAtas, sudirman, 90, 209)),
            ),
        )

        /** Through Sudirman's gates, the fee after the corridor's name. */
        private val paidCorridor = journey(
            ride("LRTJBDB:BK", JourneyStop("LRTJBDB-RAS", "Rasuna Said"), dukuhAtas, 0, 6, "Dukuh Atas Bank Syariah Indonesia"),
            JourneyLeg.Transfer(
                dukuhAtas, mrtDukuhAtas, 540, fare = 1, corridorLabel = CORRIDOR,
                steps = listOf(
                    ChangeStep.Gate(out = true, tap = true, door = ExitDoor("B")),
                    ChangeStep.Walk(dukuhAtas, sudirman, 310, 258),
                    ChangeStep.Gate(out = false, tap = true),
                    ChangeStep.Walk(sudirman, sudirman, 140, 117),
                    ChangeStep.Gate(out = true, tap = true, door = ExitDoor("B"), fee = Fee(1, CORRIDOR)),
                    ChangeStep.Walk(sudirman, mrtDukuhAtas, 90, 75),
                    ChangeStep.Gate(out = false, tap = true),
                ),
            ),
            ride("MRTJ:M", mrtDukuhAtas, JourneyStop("MRTJ-BHI", "Bundaran HI Bank Jakarta"), 24, 3, "Bundaran HI Bank Jakarta"),
        )

        private fun journey(vararg legs: JourneyLeg) = Journey(
            legs = legs.toList(),
            segments = emptyList(),
            totalFare = if (legs.any { it is JourneyLeg.Ride }) 8_700 else 0,
            totalDistanceM = legs.sumOf { it.distanceM },
            transferCount = (legs.count { it is JourneyLeg.Ride } - 1).coerceAtLeast(0),
            labels = emptyList(),
            boardings = legs.count { it is JourneyLeg.Ride },
            walkDistanceM = 0,
            arrivalAt = (legs.last() as? JourneyLeg.Ride)?.arrivalAt,
        )
    }
}
