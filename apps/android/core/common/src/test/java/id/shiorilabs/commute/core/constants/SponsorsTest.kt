package id.shiorilabs.commute.core.constants

import org.junit.Assert.assertEquals
import org.junit.Test

class SponsorsTest {

    @Test
    fun `a sponsored name splits into its place and the sponsor as printed`() {
        assertEquals("Lebak Bulus" to "Bank Syariah Indonesia", splitSponsor("Lebak Bulus Bank Syariah Indonesia"))
    }

    @Test
    fun `an alias tail stays as the name prints it`() {
        assertEquals("Bundaran HI" to "Bank DKI", splitSponsor("Bundaran HI Bank DKI", maxSponsorLength = 0))
    }

    @Test
    fun `a short sponsor stays inline unless asked`() {
        assertEquals("Dukuh Atas BNI" to null, splitSponsor("Dukuh Atas BNI"))
        assertEquals("Dukuh Atas" to "BNI", splitSponsor("Dukuh Atas BNI", maxSponsorLength = 0))
    }

    @Test
    fun `a name without a sponsor stays whole`() {
        assertEquals("Manggarai" to null, splitSponsor("Manggarai"))
    }
}
