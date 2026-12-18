package id.shiorilabs.commute.feature.line.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The web's `line-strip/summary.test.ts`, case for case. */
class LineSummaryTest {

    private fun st(code: String, otherLines: List<String> = emptyList(), transferLines: List<String> = emptyList(), id: String = "KCI-$code") =
        LineStop(id, code, code, code, false, otherLines, transferLines)

    private fun detail(vararg segments: LineSegment, operator: String = "KCI", name: String = "Lin X") =
        LineDetail(operator, "Commuter Line", name, "X", "#ff0000", segments.toList())

    @Test
    fun `runs trunk start to the continuation end, ignoring the ramp`() {
        val d = detail(
            LineSegment(SegmentKind.TRUNK, null, listOf(st("A"), st("B"), st("CIT"))),
            LineSegment(SegmentKind.CONTINUATION, "CIT", listOf(st("D"), st("BOO"))),
            LineSegment(SegmentKind.RAMP, "CIT", listOf(st("E"), st("NMO"))),
        )
        assertEquals("A – BOO", lineSummary(d))
    }

    @Test
    fun `ends a loop line at the turnaround in the middle of the loop`() {
        val d = detail(
            LineSegment(SegmentKind.TRUNK, null, listOf(st("CKR"), st("JNG"))),
            LineSegment(SegmentKind.LOOP, "JNG", listOf(st("POK"), st("PSE"), st("KPB"), st("THB"), st("MRI"), st("MTR"))),
        )
        assertEquals("CKR – KPB", lineSummary(d))
    }

    @Test
    fun `uses a TJ corridor's official name for its ends`() {
        val d = detail(LineSegment(SegmentKind.TRUNK, null, listOf(st("A"), st("B"))), operator = "TJ", name = "Ragunan - Galunggung")
        assertEquals("Ragunan – Galunggung", lineSummary(d))
        assertEquals("Koridor 6", lineTitle("TJ", "Ragunan - Galunggung", "6"))
        assertEquals("Lin Bogor", lineTitle("KCI", "Lin Bogor", "B"))
    }

    @Test
    fun `is null without a trunk`() {
        assertNull(lineSummary(detail()))
    }

    @Test
    fun `puts same-operator lines first, other rail next, TJ apart`() {
        val s = st("MRI", otherLines = listOf("KCI:C"), transferLines = listOf("TJ:4", "LRTJ:S"))
        assertEquals(StopTransfers(rail = listOf("KCI:C", "LRTJ:S"), tj = listOf("TJ:4")), stationTransfers(s))
        assertTrue(hasRailTransfer(s))
    }

    @Test
    fun `puts a TJ line's parallel corridors with TJ, not rail`() {
        val s = st("H1", otherLines = listOf("TJ:6A", "TJ:6B"), transferLines = listOf("MRTJ:M"), id = "TJ-H1")
        assertEquals(StopTransfers(rail = listOf("MRTJ:M"), tj = listOf("TJ:6A", "TJ:6B")), stationTransfers(s))
        assertFalse(hasRailTransfer(s.copy(transferLines = emptyList())))
    }

    @Test
    fun `does not promote a stop for TJ alone`() {
        assertFalse(hasRailTransfer(st("BLM", transferLines = listOf("TJ:1"))))
        assertEquals(StopTransfers(emptyList(), emptyList()), stationTransfers(st("X")))
    }
}
