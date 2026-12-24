package id.shiorilabs.commute.core.ui.color

import androidx.compose.ui.graphics.luminance
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.ext.tint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * The web's `oklch.test.ts` and `sheet-tint.test.ts`. Assertions on CSS text (`oklchCss`, "in
 * oklch") become assertions on the structured values Android draws from.
 */
class LineTintsTest {

    @Test
    fun `maps white and black to the ends of lightness with no chroma`() {
        val white = hexToOklch("#ffffff")!!
        val black = hexToOklch("#000")!!
        assertEquals(1.0, white.l, 1e-3)
        assertTrue(white.c < 1e-3)
        assertEquals(0.0, black.l, 1e-3)
    }

    @Test
    fun `matches reference OKLCH for sRGB primaries`() {
        val red = hexToOklch("#ff0000")!!
        assertEquals(0.628, red.l, 0.005)
        assertEquals(0.2577, red.c, 0.005)
        assertEquals(29.23, red.h, 0.5)
        val blue = hexToOklch("#0000ff")!!
        assertEquals(0.452, blue.l, 0.005)
        assertEquals(264.05, blue.h, 0.5)
    }

    @Test
    fun `reads a line colour (Lin Bekasi green) as a green hue`() {
        val green = hexToOklch("#118f4a")!!
        assertTrue(green.h > 140 && green.h < 160)
    }

    @Test
    fun `rejects malformed hex rather than producing NaN`() {
        assertNull(hexToOklch("#12"))
        assertNull(hexToOklch("nothex"))
    }

    @Test
    fun `rotateHue wraps around 360 both ways`() {
        assertEquals(15.0, rotateHue(350.0, 25.0), 1e-9)
        assertEquals(345.0, rotateHue(10.0, -25.0), 1e-9)
    }

    @Test
    fun `converts back to the sRGB colour it came from`() {
        val colour = hexToOklch("#118f4a")!!.toColor()
        assertEquals(parseHexColor("#118f4a").red, colour.red, 1f / 255)
        assertEquals(parseHexColor("#118f4a").green, colour.green, 1f / 255)
        assertEquals(parseHexColor("#118f4a").blue, colour.blue, 1f / 255)
    }

    @Test
    fun `the scrim is neutral white without colours`() {
        assertTrue(lineScrim(emptyList()).fields.isEmpty())
        assertTrue(lineScrim(listOf("nothex")).fields.isEmpty())
        assertEquals(0.96f, lineScrim(emptyList()).baseTop)
    }

    @Test
    fun `gives a one-line station its colour and two analogous neighbours`() {
        assertEquals(3, lineScrim(listOf("#118f4a")).fields.size)
    }

    @Test
    fun `gives each line of an interchange its own field, deduplicated`() {
        // Kuningan: Lin Bekasi and Lin Cibubur.
        val scrim = lineScrim(listOf("#118F4A", "#2b4c9b", "#118f4a"))
        assertEquals(2, scrim.fields.size)
        assertEquals(listOf(0f, 1f), scrim.fields.map { it.x })
    }

    @Test
    fun `caps the fields so a big halte does not turn to mud`() {
        val many = listOf("#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff")
        assertEquals(4, lineScrim(many).fields.size)
    }

    @Test
    fun `stays pale for dark lines, so header text keeps its contrast`() {
        val scrim = lineScrim(listOf("#2b2b6e", "#7a1f2b"))
        assertTrue(scrim.fields.minOf { it.colour.l } >= 0.88)
    }

    @Test
    fun `turns deep on the dark themes, still coloured and dark enough for white text`() {
        // Rawa Barat's lines, a red, and line A's navy.
        val stations = listOf(listOf("#4F2C61", "#1CAC47", "#93622F", "#7C3479"), listOf("#EE3D43"), listOf("#1A3A8F"))
        stations.map { lineScrim(it) }.forEach { pale ->
            val deep = pale.onDark()
            assertEquals(pale.fields.map { it.x to it.colour.h }, deep.fields.map { it.x to it.colour.h })
            deep.fields.map { it.colour.toColor() }.forEach { colour ->
                val channels = listOf(colour.red, colour.green, colour.blue)
                assertTrue(channels.max() - channels.min() > 0.08f)
                // WCAG AA against white is 4.5; the faded name's sponsor line needs more.
                assertTrue(1.05f / (colour.luminance() + 0.05f) >= 7f)
            }
        }
    }

    @Test
    fun `the dark header is the web's, over a ground closing toward solid`() {
        val pale = lineScrim(listOf("#118f4a"))
        val deep = pale.onDark()
        assertEquals(0.32, deep.fields[0].colour.l, 1e-9)
        assertEquals(pale.fields[0].colour.c * 0.8, deep.fields[0].colour.c, 1e-9)
        assertEquals(0.991f, deep.baseTop, 1e-4f)
        assertEquals(0.97f, deep.baseBottom, 1e-4f)
    }

    @Test
    fun `lifts a dark line's stroke for a dark page and leaves a light one alone`() {
        // Soekarno-Hatta's navy: `color-mix(in oklab, #262262, white 28.6%)`, and Lin Bogor's red.
        val navy = parseHexColor("#262262")
        val lifted = navy.strokeOnDark()
        assertTrue(lifted.luminance() > navy.luminance())
        assertTrue(lifted.blue > lifted.red && lifted.blue > lifted.green)
        val red = parseHexColor("#EE3D43")
        assertEquals(red, red.strokeOnDark())
        // The threshold is lightness 0.5: the lifted colour lands on it.
        val hex = "#%02x%02x%02x".format((lifted.red * 255).toInt(), (lifted.green * 255).toInt(), (lifted.blue * 255).toInt())
        assertEquals(0.5, hexToOklch(hex)!!.l, 0.01)
    }

    @Test
    fun `keeps the map wash far greyer than the header`() {
        assertTrue(lineScrim(listOf("#e2001a"), ScrimStrength.WASH).fields.maxOf { it.colour.c } <= 0.04)
        assertTrue(lineScrim(listOf("#e2001a")).fields.maxOf { it.colour.c } > 0.04)
    }

    @Test
    fun `ink is plain text without colours`() {
        assertNull(lineInk(emptyList()))
    }

    @Test
    fun `inks a one-line station in a deep tone of its line`() {
        assertEquals(0.4, lineInk(listOf("#e2001a", "#E2001A"))!!.l, 1e-9)
    }

    @Test
    fun `gives agreeing lines a deep tone of their shared hue`() {
        // Two TJ corridor greens.
        val ink = lineInk(listOf("#1fa149", "#4cb050"))!!
        assertEquals(0.4, ink.l, 1e-9)
        assertTrue(ink.h > 130 && ink.h < 150)
    }

    @Test
    fun `gives clashing lines a tinted neutral, not a colour`() {
        // Manggarai: navy, red, light blue.
        val ink = lineInk(listOf("#26215c", "#e2001a", "#1ebbee"))!!
        assertEquals(0.27, ink.l, 1e-9)
        assertTrue(ink.c < 0.035)
    }

    @Test
    fun `all but drops the cast for opposite hues, whose average means nothing`() {
        assertTrue(lineInk(listOf("#e2001a", "#00a5b5"))!!.c < 0.02)
    }

    @Test
    fun `keeps yellow warm instead of olive - lighter, nudged toward orange`() {
        val yellow = hexToOklch("#f6c700")!!
        val ink = lineInk(listOf("#f6c700"))!!
        assertEquals(0.5, ink.l, 1e-9)
        assertTrue(ink.h < yellow.h)
    }

    @Test
    fun `the sheet stays white without usable colours`() {
        assertNull(sheetBackground(emptyList()))
        assertNull(sheetBackground(listOf("#abc", "nope")))
    }

    @Test
    fun `the sheet uses the line cards' pastel, not a raw line colour`() {
        val bg = sheetBackground(listOf("#E2001A"))!!
        assertEquals(parseHexColor("#e2001a").tint(0.16f), bg[0])
    }

    @Test
    fun `the sheet takes more of the line on dark, over the theme's paper`() {
        val paper = parseHexColor("#14293F")
        val bg = sheetBackground(listOf("#E2001A"), paper, dark = true)!!
        assertEquals(parseHexColor("#e2001a").tint(0.26f, paper), bg[0])
        assertEquals(0.15f, sheetWash(dark = true))
        assertEquals(0.6f, sheetWash(dark = false))
    }

    @Test
    fun `the sheet blends an interchange left to right, once per line`() {
        val bg = sheetBackground(listOf("#26215c", "#e2001a", "#26215C"))!!
        assertEquals(listOf(parseHexColor("#26215c").tint(0.16f), parseHexColor("#e2001a").tint(0.16f)), bg)
    }
}
