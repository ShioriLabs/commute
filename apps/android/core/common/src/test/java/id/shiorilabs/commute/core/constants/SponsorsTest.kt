package id.shiorilabs.commute.core.constants

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The web's `labels.test.ts` splitSponsor cases, one for one. */
class SponsorsTest {

    @Test
    fun `splits a listed sponsored name`() {
        assertEquals("Dukuh Atas" to "Bank Syariah Indonesia", splitSponsor("Dukuh Atas Bank Syariah Indonesia"))
        assertEquals("Pancoran" to "bank bjb", splitSponsor("Pancoran bank bjb", 0))
        assertEquals("Kuningan" to "Visa", splitSponsor("Kuningan Visa", 0))
        assertEquals("Grogol" to "Grab", splitSponsor("Grogol Grab", 0))
    }

    @Test
    fun `keeps short sponsors inline by default`() {
        assertEquals("Pancoran bank bjb" to null, splitSponsor("Pancoran bank bjb"))
        assertEquals("Kuningan Visa" to null, splitSponsor("Kuningan Visa"))
        assertEquals("Bundaran HI Astra" to null, splitSponsor("Bundaran HI Astra"))
    }

    @Test
    fun `matches regardless of the feed's casing, showing the listed sponsor`() {
        assertEquals("Bundaran HI" to "ASTRA", splitSponsor("Bundaran HI Astra", 0))
        assertEquals("Senen" to "TOYOTA Rangga", splitSponsor("Senen TOYOTA Rangga"))
    }

    @Test
    fun `leaves place names that only contain a sponsor word whole`() {
        assertEquals("Menara Astra" to null, splitSponsor("Menara Astra"))
        assertEquals("BNI City" to null, splitSponsor("BNI City"))
    }

    @Test
    fun `has every sponsor at the end of its name`() {
        for ((full, sponsor) in STATION_SPONSORS) {
            assertTrue(full, full.endsWith(" $sponsor"))
        }
    }
}
