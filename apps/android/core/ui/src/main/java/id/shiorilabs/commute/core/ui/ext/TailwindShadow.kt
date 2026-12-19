package id.shiorilabs.commute.core.ui.ext

import androidx.compose.foundation.border
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.dp

/*
 * Tailwind v4's box shadows and inset rings, as the web's pills and docked buttons wear them. Keep
 * the numbers in step with Tailwind's theme.
 */

/** 10 % black, the ink of every Tailwind shadow layer. */
private val ShadowInk = Color.Black.copy(alpha = 0.1f)

/** `shadow-sm`: 0 1px 3px 0, and 0 1px 2px -1px, both black/10. */
fun Modifier.shadowSm(shape: Shape): Modifier = this
    .dropShadow(shape, Shadow(radius = 3.dp, color = ShadowInk, offset = DpOffset(0.dp, 1.dp)))
    .dropShadow(shape, Shadow(radius = 2.dp, spread = (-1).dp, color = ShadowInk, offset = DpOffset(0.dp, 1.dp)))

/** `shadow-lg`: 0 10px 15px -3px, and 0 4px 6px -4px, both black/10. */
fun Modifier.shadowLg(shape: Shape): Modifier = this
    .dropShadow(shape, Shadow(radius = 15.dp, spread = (-3).dp, color = ShadowInk, offset = DpOffset(0.dp, 10.dp)))
    .dropShadow(shape, Shadow(radius = 6.dp, spread = (-4).dp, color = ShadowInk, offset = DpOffset(0.dp, 4.dp)))

/** `inset-ring-1 inset-ring-black/<alpha>`: a 1 px line just inside the edge. Put it after the fill. */
fun Modifier.insetRing(shape: Shape, alpha: Float): Modifier = border(1.dp, Color.Black.copy(alpha = alpha), shape)
