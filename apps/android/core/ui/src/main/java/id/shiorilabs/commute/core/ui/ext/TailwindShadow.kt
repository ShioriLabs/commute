package id.shiorilabs.commute.core.ui.ext

import android.graphics.BlurMaskFilter
import androidx.compose.foundation.border
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.lerp
import android.graphics.Paint as NativePaint
import android.graphics.Path as NativePath
import id.shiorilabs.commute.core.ui.theme.themed

/*
 * Tailwind v4's box shadows, ported layer for layer, and the inset ring. Every shadow in the app is
 * one of these: the web's own where it has one, the nearest level where only Android draws one.
 *
 * The numbers are Tailwind's verbatim (CSS px as dp). Each layer is drawn as CSS draws it: the
 * shape grown by the spread, dropped by the offset, blurred, and shown only outside the shape.
 *
 * Compose's own dropShadow is not used, for two reasons. It renders into a bitmap padded by just
 * the blur radius, while the blur reaches about 1.7 times that, so every shadow ends in a hard cut,
 * most visible under the bottom edge. And its radius is Skia's: σ = 0.57735 r + 0.5 in pixels,
 * where a CSS blur b is σ = b / 2. Drawn straight onto the canvas the blur runs out on its own, and
 * [skiaBlurRadius] turns the CSS blur into Skia's radius.
 */

/** Skia's radius-to-sigma factor (1 / √3), from `SkBlurMask::ConvertRadiusToSigma`. */
private const val SKIA_SIGMA_PER_RADIUS = 0.57735f

/** Skia's sigma floor, in pixels: any blur at all is at least this soft. */
private const val SKIA_SIGMA_FLOOR_PX = 0.5f

/**
 * The BlurMaskFilter radius, in pixels, that blurs as a CSS box-shadow of [cssBlurPx] does. A
 * blur under Skia's softest comes out 0: drawn without a filter, a sharp edge.
 */
fun skiaBlurRadius(cssBlurPx: Float): Float =
    ((cssBlurPx / 2f - SKIA_SIGMA_FLOOR_PX) / SKIA_SIGMA_PER_RADIUS).coerceAtLeast(0f)

/** One box-shadow layer: `0 <y> <blur> <spread> black/<ink>`. */
private class ShadowLayer(val y: Dp, val blur: Dp, val spread: Dp, val ink: Float)

/**
 * Draws [layers] behind what follows, as CSS's outer box-shadow: never under the shape itself, so
 * a translucent fill shows no shadow through it. [alpha] scales the ink, for a shadow that fades.
 */
private fun Modifier.boxShadow(shape: Shape, layers: List<ShadowLayer>, alpha: Float): Modifier =
    if (alpha <= 0f) this else boxShadow({ shape }, alpha) { layers }

/**
 * As above with [shape] and [layers] read when drawn, given the size, so a shadow that changes per
 * frame redraws with it.
 */
private fun Modifier.boxShadow(shape: (Size) -> Shape, alpha: Float, layers: () -> List<ShadowLayer>): Modifier =
    drawWithCache {
        val outline = shape(size).createOutline(size, layoutDirection, this)
        val body = outline.toPath(spread = 0f).asAndroidPath()
        val drawn = layers().map { layer ->
            val path = outline.toPath(spread = layer.spread.toPx()).apply { translate(Offset(0f, layer.y.toPx())) }
            val paint = NativePaint(NativePaint.ANTI_ALIAS_FLAG).apply {
                color = Color.Black.copy(alpha = (layer.ink * alpha).coerceIn(0f, 1f)).toArgb()
                val radius = skiaBlurRadius(layer.blur.toPx())
                if (radius > 0f) maskFilter = BlurMaskFilter(radius, BlurMaskFilter.Blur.NORMAL)
            }
            path.asAndroidPath() to paint
        }
        onDrawWithContent {
            drawIntoCanvas { canvas ->
                val native = canvas.nativeCanvas
                native.save()
                native.clipOutPath(body)
                drawn.forEach { (path: NativePath, paint) -> native.drawPath(path, paint) }
                native.restore()
            }
            drawContent()
        }
    }

/**
 * Between `shadow-lg` and `shadow-sm` at [t] (0 = lg, 1 = sm), every layer's offset, blur and spread
 * interpolated as CSS does: a docked pill over the map landing on the page row's button.
 */
fun Modifier.shadowLgToSm(shape: (Size) -> Shape, t: () -> Float): Modifier = boxShadow(shape, 1f) {
    val p = t().coerceIn(0f, 1f)
    ShadowLg.zip(ShadowSm) { a, b ->
        ShadowLayer(
            y = lerp(a.y, b.y, p),
            blur = lerp(a.blur, b.blur, p),
            spread = lerp(a.spread, b.spread, p),
            ink = a.ink + (b.ink - a.ink) * p,
        )
    }
}

/**
 * The outline grown by [spread] on every side (shrunk when negative), its corners with it, never
 * under zero, as CSS grows a shadow's shape. A free-form outline is kept as it is.
 */
private fun Outline.toPath(spread: Float): Path = Path().apply {
    when (val outline = this@toPath) {
        is Outline.Rectangle -> addRect(outline.rect.inflate(spread))
        is Outline.Rounded -> {
            val r = outline.roundRect
            fun CornerRadius.grown() = if (x <= 0f || y <= 0f) {
                CornerRadius.Zero
            } else {
                CornerRadius((x + spread).coerceAtLeast(0f), (y + spread).coerceAtLeast(0f))
            }
            addRoundRect(
                RoundRect(
                    left = r.left - spread,
                    top = r.top - spread,
                    right = r.right + spread,
                    bottom = r.bottom + spread,
                    topLeftCornerRadius = r.topLeftCornerRadius.grown(),
                    topRightCornerRadius = r.topRightCornerRadius.grown(),
                    bottomRightCornerRadius = r.bottomRightCornerRadius.grown(),
                    bottomLeftCornerRadius = r.bottomLeftCornerRadius.grown(),
                ),
            )
        }
        is Outline.Generic -> addPath(outline.path)
    }
}

private val Shadow2xs = listOf(ShadowLayer(y = 1.dp, blur = 0.dp, spread = 0.dp, ink = 0.05f))
private val ShadowSm = listOf(
    ShadowLayer(y = 1.dp, blur = 3.dp, spread = 0.dp, ink = 0.1f),
    ShadowLayer(y = 1.dp, blur = 2.dp, spread = (-1).dp, ink = 0.1f),
)
private val ShadowMd = listOf(
    ShadowLayer(y = 4.dp, blur = 6.dp, spread = (-1).dp, ink = 0.1f),
    ShadowLayer(y = 2.dp, blur = 4.dp, spread = (-2).dp, ink = 0.1f),
)
private val ShadowLg = listOf(
    ShadowLayer(y = 10.dp, blur = 15.dp, spread = (-3).dp, ink = 0.1f),
    ShadowLayer(y = 4.dp, blur = 6.dp, spread = (-4).dp, ink = 0.1f),
)
private val ShadowXl = listOf(
    ShadowLayer(y = 20.dp, blur = 25.dp, spread = (-5).dp, ink = 0.1f),
    ShadowLayer(y = 8.dp, blur = 10.dp, spread = (-6).dp, ink = 0.1f),
)
private val Shadow2xl = listOf(ShadowLayer(y = 25.dp, blur = 50.dp, spread = (-12).dp, ink = 0.25f))

/** `shadow-2xs`: 0 1px black/5. [alpha] fades it, for a shadow that comes and goes. */
fun Modifier.shadow2xs(shape: Shape, alpha: Float = 1f): Modifier = boxShadow(shape, Shadow2xs, alpha)

/** `shadow-sm`: 0 1px 3px 0, and 0 1px 2px -1px, both black/10. */
fun Modifier.shadowSm(shape: Shape, alpha: Float = 1f): Modifier = boxShadow(shape, ShadowSm, alpha)

/** `shadow-md`: 0 4px 6px -1px, and 0 2px 4px -2px, both black/10. */
fun Modifier.shadowMd(shape: Shape, alpha: Float = 1f): Modifier = boxShadow(shape, ShadowMd, alpha)

/** `shadow-lg`: 0 10px 15px -3px, and 0 4px 6px -4px, both black/10. */
fun Modifier.shadowLg(shape: Shape, alpha: Float = 1f): Modifier = boxShadow(shape, ShadowLg, alpha)

/** `shadow-xl`: 0 20px 25px -5px, and 0 8px 10px -6px, both black/10. */
fun Modifier.shadowXl(shape: Shape, alpha: Float = 1f): Modifier = boxShadow(shape, ShadowXl, alpha)

/**
 * `shadow-xl` with its ink at [alpha] and its [shape] read per frame: a floating card settling flat
 * as it morphs, its corners changing as it goes.
 */
fun Modifier.shadowXl(shape: (Size) -> Shape, alpha: () -> Float): Modifier = boxShadow(shape, 1f) {
    val a = alpha().coerceIn(0f, 1f)
    ShadowXl.map { ShadowLayer(y = it.y, blur = it.blur, spread = it.spread, ink = it.ink * a) }
}

/** `shadow-2xl`: 0 25px 50px -12px black/25. */
fun Modifier.shadow2xl(shape: Shape, alpha: Float = 1f): Modifier = boxShadow(shape, Shadow2xl, alpha)

/** `inset-ring-1 inset-ring-black/<alpha>`: a 1 px line just inside the edge. Put it after the fill. */
@Composable
fun Modifier.insetRing(shape: Shape, alpha: Float): Modifier = border(1.dp, insetRingInk().copy(alpha = alpha), shape)

/** The ring's ink, black on the web's white; white on the dark themes, where black would not show. */
@Composable
fun insetRingInk(): Color = themed(Color.Black, Color.White)

/**
 * A CSS `inset` box-shadow with no offset, as `shadow-[inset_0_0_<blur>_<spread>_<color>]`: [color]
 * soaking in from the edges of a box with corners of [radius]. What lies inside the box shrunk by
 * [spread] is clear of it until the [blur] softens the edge.
 */
fun Modifier.insetShadow(radius: Dp, blur: Dp, spread: Dp, color: Color): Modifier = drawWithCache {
    val spreadPx = spread.toPx()
    val blurPx = blur.toPx()
    val radiusPx = radius.toPx()
    val box = android.graphics.RectF(0f, 0f, size.width, size.height)
    // The box's surround, out past where the blur reaches, less its spread-shrunk inside.
    val reach = blurPx * 2 + spreadPx
    val ring = android.graphics.Path().apply {
        fillType = android.graphics.Path.FillType.EVEN_ODD
        addRect(-reach, -reach, size.width + reach, size.height + reach, android.graphics.Path.Direction.CW)
        val inner = (radiusPx - spreadPx).coerceAtLeast(0f)
        addRoundRect(spreadPx, spreadPx, size.width - spreadPx, size.height - spreadPx, inner, inner, android.graphics.Path.Direction.CW)
    }
    val clip = android.graphics.Path().apply { addRoundRect(box, radiusPx, radiusPx, android.graphics.Path.Direction.CW) }
    val paint = android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG).apply {
        this.color = color.toArgb()
        val skia = skiaBlurRadius(blurPx)
        if (skia > 0f) maskFilter = BlurMaskFilter(skia, BlurMaskFilter.Blur.NORMAL)
    }
    onDrawWithContent {
        drawContent()
        drawIntoCanvas { canvas ->
            val native = canvas.nativeCanvas
            native.save()
            native.clipPath(clip)
            native.drawPath(ring, paint)
            native.restore()
        }
    }
}
