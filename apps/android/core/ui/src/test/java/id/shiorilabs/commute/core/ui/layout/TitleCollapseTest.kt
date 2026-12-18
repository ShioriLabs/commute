package id.shiorilabs.commute.core.ui.layout

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TitleCollapseTest {

    @Test
    fun `progress runs from open to collapsed over the distance`() {
        assertEquals(0f, collapseProgress(0f, 40f))
        assertEquals(0.5f, collapseProgress(20f, 40f))
        assertEquals(1f, collapseProgress(40f, 40f))
        assertEquals(1f, collapseProgress(400f, 40f))
        assertEquals(0f, collapseProgress(-5f, 40f))
    }

    @Test
    fun `a title not yet measured stays open`() {
        assertEquals(0f, collapseProgress(10f, 0f))
    }

    @Test
    fun `the slide and shrink run ahead of the rise`() {
        assertEquals(0f, titleLead(0f))
        assertEquals(1f, titleLead(1f))
        val half = titleLead(0.5f)
        assertTrue("lead $half should be ahead of 0.5", half > 0.8f)
    }

    @Test
    fun `a collapse left part way settles at the nearer end`() {
        assertEquals(0, collapseSnapTarget(scrolled = 10, distance = 40, maxScrolled = 500))
        assertEquals(40, collapseSnapTarget(scrolled = 25, distance = 40, maxScrolled = 500))
        assertEquals(40, collapseSnapTarget(scrolled = 20, distance = 40, maxScrolled = 500))
    }

    @Test
    fun `a collapse the page can't finish settles open`() {
        assertEquals(0, collapseSnapTarget(scrolled = 30, distance = 40, maxScrolled = 35))
    }

    @Test
    fun `nothing to settle at either end`() {
        assertNull(collapseSnapTarget(scrolled = 0, distance = 40, maxScrolled = 500))
        assertNull(collapseSnapTarget(scrolled = 40, distance = 40, maxScrolled = 500))
        assertNull(collapseSnapTarget(scrolled = 300, distance = 40, maxScrolled = 500))
        assertNull(collapseSnapTarget(scrolled = 10, distance = 0, maxScrolled = 500))
    }

    @Test
    fun `a short page gets just enough room to collapse`() {
        assertEquals(15, collapseRunway(distance = 40, reach = 25))
        assertEquals(0, collapseRunway(distance = 40, reach = 40))
        assertEquals(0, collapseRunway(distance = 40, reach = 300))
    }

    @Test
    fun `a page that doesn't scroll stays put`() {
        assertEquals(0, collapseRunway(distance = 40, reach = 0))
    }

    /** The web's formula, in its scroll-content coordinates: the title's bottom stays put, the page scrolls. */
    private fun webBarProgress(scrollTop: Float, titleBottom: Float): Float {
        val start = maxOf(0f, titleBottom - 40f)
        return ((scrollTop - start) / 24f).coerceIn(0f, 1f)
    }

    @Test
    fun `the page bar fades in over 24 px once the title's bottom is 40 px from the top`() {
        val titleBottom = 200f
        for (scrollTop in listOf(0f, 159f, 160f, 166f, 172f, 184f, 200f, 400f)) {
            assertEquals(webBarProgress(scrollTop, titleBottom), barProgress(titleBottom - scrollTop, 40f, 24f), 1e-6f)
        }
        assertEquals(0.5f, barProgress(28f, 40f, 24f), 1e-6f)
        assertEquals(1f, barProgress(Float.NEGATIVE_INFINITY, 40f, 24f), 0f)
        assertEquals(0f, barProgress(Float.POSITIVE_INFINITY, 40f, 24f), 0f)
    }
}
