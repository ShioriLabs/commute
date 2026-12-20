package id.shiorilabs.commute.core.ui.ext

import org.junit.Assert.assertEquals
import org.junit.Test

class TailwindShadowTest {

    @Test
    fun `converts a CSS blur to the Skia radius of the same sigma, in pixels`() {
        // 3 dp on a 3x screen: σ 4.5 px.
        assertEquals(6.928f, skiaBlurRadius(9f), 0.001f)
        // 2 dp on a 3x screen: σ 3 px.
        assertEquals(4.330f, skiaBlurRadius(6f), 0.001f)
        // 15 dp on a 3x screen: σ 22.5 px.
        assertEquals(38.105f, skiaBlurRadius(45f), 0.001f)
    }

    @Test
    fun `a blur at or under Skia's softest is a sharp edge`() {
        assertEquals(0f, skiaBlurRadius(1f), 0f)
        assertEquals(0f, skiaBlurRadius(0f), 0f)
    }
}
