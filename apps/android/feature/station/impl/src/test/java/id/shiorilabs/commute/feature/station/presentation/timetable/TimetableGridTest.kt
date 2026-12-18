package id.shiorilabs.commute.feature.station.presentation.timetable

import id.shiorilabs.commute.core.constants.LineDirection
import id.shiorilabs.commute.feature.station.domain.Departure
import id.shiorilabs.commute.feature.station.domain.DestinationTimetable
import id.shiorilabs.commute.feature.station.domain.DirectionGroup
import id.shiorilabs.commute.feature.station.domain.LineTimetable
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The web's `timetable-content/grid.test.ts`, case for case (serviceDayMidnight has no port). */
class TimetableGridTest {

    private fun row(boundFor: String, minute: Int) = GridRow("$boundFor:$minute", null, boundFor, null, minute, minute)

    @Test
    fun `leaves a single-destination direction unmarked`() {
        val (primary, marks) = destinationMarks(listOf(row("Bogor", 1), row("Bogor", 2)))
        assertEquals("Bogor", primary)
        assertEquals(0, marks.size)
    }

    @Test
    fun `marks every destination but the most frequent`() {
        val (primary, marks) = destinationMarks(listOf(row("Bogor", 1), row("Bogor", 2), row("Nambo", 3), row("Depok", 4), row("Depok", 5)))
        assertEquals("Bogor", primary)
        assertEquals(mapOf("Depok" to "D", "Nambo" to "N"), marks)
    }

    @Test
    fun `lengthens a colliding mark`() {
        val (_, marks) = destinationMarks(listOf(row("Bogor", 1), row("Bogor", 2), row("Bekasi", 3), row("Bojonggede", 4)))
        assertEquals(mapOf("Bekasi" to "B", "Bojonggede" to "Bo"), marks)
    }

    @Test
    fun `breaks frequency ties by name`() {
        val (primary, marks) = destinationMarks(listOf(row("Nambo", 1), row("Depok", 2)))
        assertEquals("Depok", primary)
        assertEquals(mapOf("Nambo" to "N"), marks)
    }

    @Test
    fun `handles an empty direction`() {
        assertNull(destinationMarks(emptyList()).primary)
    }

    @Test
    fun `runs the service day from first train to the post-midnight last one`() {
        val minutes = listOf(15, 4 * 60 + 30) + List(18) { (5 + it) * 60 } + listOf(23 * 60 + 40, 23 * 60 + 55)
        val timetable = listOf(
            LineTimetable(
                "KCI:B",
                listOf(DirectionGroup("TEB", listOf("Bogor"), "11/12", listOf(DestinationTimetable("Bogor", null, minutes.map { Departure(null, it) })))),
            ),
        )
        val group = buildGroups(timetable, { null }).first()
        assertEquals(listOf(4) + List(18) { 5 + it } + listOf(23, 0), hourBlocks(group.rows).map { it.hour })
        assertEquals(24 * 60 + 15, group.rows.last().serviceMinute)
    }

    @Test
    fun `wraps minutes past midnight`() {
        assertEquals("00.05", formatHourMinute(24 * 60 + 5))
        assertEquals("19.06", formatHourMinute(19 * 60 + 6))
    }

    @Test
    fun `uses the hand-written name most departures fall under`() {
        val group = buildGroups(
            listOf(
                LineTimetable(
                    "KCI:B",
                    listOf(
                        DirectionGroup(
                            "TEB", listOf("Depok", "Citayam", "Bogor"), null,
                            listOf(
                                DestinationTimetable("Bogor", null, listOf(Departure(null, 60))),
                                DestinationTimetable("Nambo", null, listOf(Departure(null, 70))),
                            ),
                        ),
                    ),
                ),
            ),
            { null },
            "MRI",
        ).first()
        assertEquals("Bogor & Nambo", group.name)
    }

    @Test
    fun `honours through stops`() {
        val directions = listOf(
            LineDirection("Manggarai & Kampung Bandan", listOf("Kampung Bandan"), through = listOf("Manggarai")),
            LineDirection("Pasar Senen & Kampung Bandan", listOf("Kampung Bandan"), through = listOf("Pasar Senen")),
        )
        assertEquals(
            "Pasar Senen & Kampung Bandan",
            directionName(listOf(row("Kampung Bandan", 1)), listOf("Pasar Senen", "Kampung Bandan"), directions),
        )
    }

    @Test
    fun `falls back to the last label on uncurated lines`() {
        assertNull(directionName(listOf(row("Lebak Bulus", 1)), listOf("Lebak Bulus"), emptyList()))
    }

    private fun loopGroup(key: String, via: String) = DirectionGroup(
        key, listOf("Kampung Bandan"), null,
        listOf(DestinationTimetable("Kampung Bandan", via, listOf(Departure("5001", 480), Departure("5003", 500)))),
    )

    @Test
    fun `adds the via when two tabs of a line share a curated name`() {
        val groups = buildGroups(listOf(LineTimetable("KCI:C", listOf(loopGroup("a", "Manggarai"), loopGroup("b", "Pasar Senen")))), { null }, "CUK")
        assertEquals(listOf("Kampung Bandan via Manggarai", "Kampung Bandan via Pasar Senen"), groups.map { it.name })
    }

    @Test
    fun `leaves a unique name alone`() {
        val groups = buildGroups(listOf(LineTimetable("KCI:C", listOf(loopGroup("a", "Manggarai")))), { null }, "CUK")
        assertEquals(listOf("Kampung Bandan"), groups.map { it.name })
    }
}
