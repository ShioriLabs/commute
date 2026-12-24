package id.shiorilabs.commute.feature.map.presentation

import androidx.compose.ui.graphics.ColorMatrix
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CardWashTest {

    private fun ColorMatrix.on(vararg rgb: Float) = FloatArray(3) { row ->
        this[row, 0] * rgb[0] + this[row, 1] * rgb[1] + this[row, 2] * rgb[2] + this[row, 4]
    }

    @Test
    fun `leaves the map as it is without the wash`() {
        for (dark in listOf(false, true)) {
            assertArrayEquals(floatArrayOf(200f, 40f, 90f), cardWashMatrix(dark, 0f).on(200f, 40f, 90f), 0.01f)
        }
    }

    @Test
    fun `mutes the map halfway to grey on the light theme`() {
        val expected = ColorMatrix().apply { setToSaturation(0.5f) }.on(200f, 40f, 90f)
        assertArrayEquals(expected, cardWashMatrix(dark = false, amount = 1f).on(200f, 40f, 90f), 0.01f)
    }

    @Test
    fun `turns white paper black on the dark themes and keeps a line's hue`() {
        val matrix = cardWashMatrix(dark = true, amount = 1f)
        assertArrayEquals(floatArrayOf(0f, 0f, 0f), matrix.on(255f, 255f, 255f), 0.1f)
        assertArrayEquals(floatArrayOf(255f, 255f, 255f), matrix.on(0f, 0f, 0f), 0.1f)
        // Lin Bogor's red stays reddest.
        val (red, green, blue) = matrix.on(238f, 61f, 67f)
        assertTrue(red > green && red > blue)
    }
}
