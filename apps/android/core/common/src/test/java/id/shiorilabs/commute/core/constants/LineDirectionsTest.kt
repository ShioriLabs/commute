package id.shiorilabs.commute.core.constants

import org.junit.Assert.assertEquals
import org.junit.Test

/** The web's `lines.test.ts` deprioritizeLines cases. */
class LineDirectionsTest {

    private val id: (String) -> String = { it }

    @Test
    fun `puts the Cikarang line last at Jakarta Kota`() {
        assertEquals(listOf("KCI:B", "KCI:C"), deprioritizeLines(listOf("KCI:C", "KCI:B"), id, "KCI", "jakk"))
    }

    @Test
    fun `leaves other stations alone`() {
        assertEquals(listOf("KCI:C", "KCI:B"), deprioritizeLines(listOf("KCI:C", "KCI:B"), id, "KCI", "MRI"))
        assertEquals(listOf("KCI:C", "KCI:B"), deprioritizeLines(listOf("KCI:C", "KCI:B"), id, "KCI", null))
    }
}
