package id.shiorilabs.commute.core.ui.color

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.scale
import id.shiorilabs.commute.core.ui.ext.parseHexColor
import id.shiorilabs.commute.core.ui.ext.tint
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import id.shiorilabs.commute.core.ui.theme.PageGround
import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cbrt
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin

/*
 * Line-coloured surfaces, ported from the web's `utils/oklch.ts`, `utils/sheet-tint.ts` and
 * `utils/line-header-tint.ts`. Keep them in step: the recipes and constants are the web's.
 */

/** A colour in OKLCH: [l] 0..1, [c] 0..~0.37, [h] degrees 0..360. */
data class Oklch(val l: Double, val c: Double, val h: Double)

private fun srgbToLinear(channel: Double): Double =
    if (channel <= 0.04045) channel / 12.92 else ((channel + 0.055) / 1.055).pow(2.4)

private fun linearToSrgb(channel: Double): Double =
    if (channel <= 0.0031308) channel * 12.92 else 1.055 * channel.pow(1 / 2.4) - 0.055

private val HEX6 = Regex("^[0-9a-fA-F]{6}$")

private fun parseHex(hex: String): Triple<Int, Int, Int>? {
    var clean = hex.trim().removePrefix("#")
    if (clean.length == 3) clean = clean.map { "$it$it" }.joinToString("")
    if (!HEX6.matches(clean)) return null
    val value = clean.toInt(16)
    return Triple((value shr 16) and 255, (value shr 8) and 255, value and 255)
}

/** sRGB hex to OKLCH (Björn Ottosson's OKLab, then polar). Null on a bad hex. */
fun hexToOklch(hex: String): Oklch? {
    val (r8, g8, b8) = parseHex(hex) ?: return null
    return srgbToOklch(r8 / 255.0, g8 / 255.0, b8 / 255.0)
}

private fun Color.toOklch(): Oklch = srgbToOklch(red.toDouble(), green.toDouble(), blue.toDouble())

private fun srgbToOklch(red: Double, green: Double, blue: Double): Oklch {
    val r = srgbToLinear(red)
    val g = srgbToLinear(green)
    val b = srgbToLinear(blue)

    val l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    val m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    val s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)

    val bigL = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s
    val bigA = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s
    val bigB = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s

    val c = hypot(bigA, bigB)
    // Achromatic colours have no meaningful hue; 0 keeps the output stable.
    val h = if (c < 1e-4) 0.0 else (atan2(bigB, bigA) * 180 / PI + 360) % 360
    return Oklch(bigL, c, h)
}

/** Below this a line's colour sinks into a dark page (Soekarno-Hatta's navy is about 0.3). */
private const val DARK_STROKE_L = 0.5

/** This colour mixed with white in OKLab up to [DARK_STROKE_L]; a lighter one is left as it is. */
internal fun Color.strokeOnDark(): Color {
    val own = toOklch()
    if (own.l >= DARK_STROKE_L) return this
    val lift = (DARK_STROKE_L - own.l) / (1 - own.l)
    return own.copy(l = DARK_STROKE_L, c = own.c * (1 - lift)).toColor(alpha)
}

/**
 * A line's colour as a stroke, icon or text on the page (the web's `lineStroke`): itself on the
 * light theme, a dark one lifted on the dark ones. Not for roundels, filled chips or tints, which
 * carry the line's real colour.
 */
@Composable
fun Color.lineStroke(): Color {
    if (!LocalDarkTheme.current) return this
    return remember(this) { strokeOnDark() }
}

fun rotateHue(h: Double, degrees: Double): Double = ((h + degrees) % 360 + 360) % 360

/** This colour in sRGB, each channel clipped into gamut, as a browser paints an `oklch()` value. */
fun Oklch.toColor(alpha: Float = 1f): Color {
    val a = c * cos(h * PI / 180)
    val b = c * sin(h * PI / 180)
    val l_ = (l + 0.3963377774 * a + 0.2158037573 * b).pow(3)
    val m_ = (l - 0.1055613458 * a - 0.0638541728 * b).pow(3)
    val s_ = (l - 0.0894841775 * a - 1.2914855480 * b).pow(3)
    fun channel(linear: Double) = linearToSrgb(linear).coerceIn(0.0, 1.0).toFloat()
    return Color(
        red = channel(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
        green = channel(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
        blue = channel(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_),
        alpha = alpha,
    )
}

/**
 * How strongly a scrim colours: [floor] and [cap] bound each field's chroma. [HEADER] is the phone
 * header's; [AURA] the desktop card's (unused on Android, kept so the table matches); [WASH] the
 * faint version laid over the whole map.
 */
enum class ScrimStrength(val floor: Double, val cap: Double) {
    HEADER(0.05, 0.1),
    AURA(0.02, 0.035),
    WASH(0.02, 0.04),
}

/** More fields than this turn to mud across a phone's width; a big TJ halte shows the first few. */
private const val MAX_FIELDS = 4

/**
 * One soft field of a scrim: an ellipse centred on the top edge at [x] (0..1 of the width), [width]
 * of the width across and 130% of the height down, solid [colour] at its centre fading to clear.
 */
data class ScrimField(val colour: Oklch, val x: Float, val width: Float)

/**
 * The scrim behind a station's title, after Apple Card's Wallet gradient (the web's `lineScrim`):
 * the station's line colours as soft overlapping fields over a white base running from [baseTop]
 * to [baseBottom] alpha. No colours is the same shape in white, so colour arriving only changes
 * colour, never layout.
 */
data class LineScrim(val fields: List<ScrimField>, val baseTop: Float, val baseBottom: Float)

private fun distinctColours(hexes: List<String>): List<Oklch> =
    hexes.map { it.lowercase() }.distinct().mapNotNull(::hexToOklch)

fun lineScrim(hexes: List<String>, strength: ScrimStrength = ScrimStrength.HEADER): LineScrim {
    val colours = distinctColours(hexes).take(MAX_FIELDS)
    if (colours.isEmpty()) return LineScrim(emptyList(), baseTop = 0.96f, baseBottom = 0.9f)

    // Lifted to a pale lightness, with a chroma floor as well as a cap: a floor keeps every field a
    // colour (navy would fade to grey), the cap keeps a vivid one from shouting over the text.
    fun soften(colour: Oklch, l: Double) = Oklch(
        l = l,
        c = min(max(colour.c * 0.6, strength.floor), strength.cap),
        h = colour.h,
    )
    val fields = if (colours.size == 1) {
        val only = colours[0]
        listOf(
            soften(only, 0.92).copy(h = rotateHue(only.h, -25.0)),
            soften(only, 0.93),
            soften(only, 0.94).copy(h = rotateHue(only.h, 25.0)),
        )
    } else {
        colours.map { soften(it, 0.93) }
    }
    // Spread evenly from the left edge to the right, wide enough to overlap.
    val width = ((140.0 / fields.size).roundToInt() + 20) / 100f
    return LineScrim(
        fields = fields.mapIndexed { index, field ->
            val x = if (fields.size == 1) 0.5f else index.toFloat() / (fields.size - 1)
            ScrimField(field, x, width)
        },
        baseTop = 0.97f,
        baseBottom = 0.9f,
    )
}

/**
 * Draws [scrim] behind the content, layered as the web's CSS: the white base under every field,
 * the first field on top.
 */
fun Modifier.lineScrim(scrim: LineScrim): Modifier = drawBehind { drawScrim(scrim) }

/** A dark header's field: its lightness, and its chroma as a multiple of the pastel's. The web's `DARK_FIELD`. */
internal const val DARK_SCRIM_LIGHTNESS = 0.32
internal const val DARK_SCRIM_CHROMA = 0.8

/** How far the ground under the fields closes toward solid on dark: the light map behind turns a thin one grey. */
private const val DARK_GROUND_CLOSE = 0.7f

private fun denser(alpha: Float): Float = alpha + (1f - alpha) * DARK_GROUND_CLOSE

/**
 * This scrim for the dark themes: the same fields and hues, deep rather than pastel, over a denser
 * ground. A pastel laid faintly over a dark page is nearly grey.
 */
internal fun LineScrim.onDark(lightness: Double = DARK_SCRIM_LIGHTNESS, chroma: Double = DARK_SCRIM_CHROMA): LineScrim = LineScrim(
    fields = fields.map { it.copy(colour = it.colour.copy(l = lightness, c = it.colour.c * chroma)) },
    baseTop = denser(baseTop),
    baseBottom = denser(baseBottom),
)

/**
 * [lineScrim] on the theme's own ground: as the web on the light theme; on the dark ones deep
 * fields ([onDark], at [darkLightness] and [darkChroma]) over the page's ground.
 */
@Composable
fun Modifier.themedLineScrim(
    scrim: LineScrim,
    darkLightness: Double = DARK_SCRIM_LIGHTNESS,
    darkChroma: Double = DARK_SCRIM_CHROMA,
): Modifier {
    if (!LocalDarkTheme.current) return lineScrim(scrim)
    val ground = PageGround
    val deep = remember(scrim, darkLightness, darkChroma) { scrim.onDark(darkLightness, darkChroma) }
    return drawBehind { drawScrim(deep, ground) }
}

private fun DrawScope.drawScrim(scrim: LineScrim, base: Color = Color.White) {
    drawRect(Brush.verticalGradient(listOf(base.copy(alpha = scrim.baseTop), base.copy(alpha = scrim.baseBottom))))
    for (field in scrim.fields.asReversed()) {
        val solid = field.colour.toColor()
        val rx = field.width * size.width
        val ry = 1.3f * size.height
        if (rx <= 0f || ry <= 0f) continue
        val center = Offset(field.x * size.width, 0f)
        // A circle of radius rx, squashed vertically to ry: the CSS ellipse.
        scale(scaleX = 1f, scaleY = ry / rx, pivot = center) {
            drawRect(
                brush = Brush.radialGradient(listOf(solid, solid.copy(alpha = 0f)), center = center, radius = rx),
                topLeft = Offset.Zero,
                size = Size(size.width, size.height * rx / ry),
            )
        }
    }
}

/** Mean resultant length at or above which the hues count as one colour: cos(37°). */
private const val AGREE = 0.8

/**
 * The station name's ink over a scrim (the web's `lineInk`). The lines' hues averaged around the
 * wheel, weighted by chroma: when they agree, a deep tone of that hue (yellow and orange lighter and
 * nudged toward orange, or they turn olive); when they don't, a near-black tinted neutral whose
 * cast fades as the hues spread. Null means plain text (no colours yet).
 */
fun lineInk(hexes: List<String>): Oklch? {
    val colours = distinctColours(hexes)
    if (colours.isEmpty()) return null

    var x = 0.0
    var y = 0.0
    var weight = 0.0
    var chroma = 0.0
    for (colour in colours) {
        val w = max(colour.c, 1e-3)
        x += cos(colour.h * PI / 180) * w
        y += sin(colour.h * PI / 180) * w
        weight += w
        chroma += colour.c
    }
    val agreement = hypot(x, y) / weight
    val hue = (atan2(y, x) * 180 / PI + 360) % 360

    if (agreement >= AGREE) {
        val warm = hue in 55.0..115.0
        return Oklch(
            l = if (warm) 0.5 else 0.4,
            c = min(max(chroma / colours.size, 0.08), 0.16),
            h = if (warm) rotateHue(hue, -12.0) else hue,
        )
    }
    return Oklch(l = 0.27, c = 0.012 + 0.02 * agreement, h = hue)
}

/** Line cards sit at 0.065; a map sheet under them a step deeper, so the cards read lighter on it. */
private const val SHEET_TINT = 0.16f

/** Extra on the dark themes, where the same share of a colour reads as grey. */
private const val SHEET_TINT_DARK_EXTRA = 0.1f

private val STRICT_HEX6 = Regex("^#[0-9a-f]{6}$")

/**
 * The map sheet's pastel behind a floating header (the web's `sheetBackground`): the line cards'
 * flat tint over [paper], left to right in roundel order, a step stronger on the [dark] themes. A wash
 * of the ground from [sheetWash] at the top to clear at 60% goes over it when drawn. Null without
 * colours: the sheet stays plain.
 */
fun sheetBackground(hexes: List<String>, paper: Color = Color.White, dark: Boolean = false): List<Color>? {
    val share = if (dark) SHEET_TINT + SHEET_TINT_DARK_EXTRA else SHEET_TINT
    val tints = hexes.map { it.lowercase() }.distinct()
        .filter { STRICT_HEX6.matches(it) }
        .take(4)
        .map { parseHexColor(it).tint(share, paper) }
    if (tints.isEmpty()) return null
    return if (tints.size == 1) listOf(tints[0], tints[0]) else tints
}

/** The wash's alpha at the sheet's top. Thin on [dark], or the fade over the map there runs through grey. */
fun sheetWash(dark: Boolean): Float = if (dark) 0.15f else 0.6f

/** A line surface's header band (the web's `lineHeaderTint`): the card's pale tint over a 4 dp top rule. */
fun lineHeaderTint(color: Color): Color = color.tint(0.065f)

/** The divider under a line header band (the web's `lineHeaderDivider`). */
fun lineHeaderDivider(color: Color): Color = color.tint(0.3f)
