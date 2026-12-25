package id.shiorilabs.commute.core.ui.ext

import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.unit.Dp

/**
 * A disc of [fill] in a [width] ring, the ring drawn whole and the disc laid on it. A `background`
 * under a `border` has both edges on the same pixels, where the fill shows through as a pale line.
 */
fun DrawScope.ringedCircle(fill: Color, ring: Color, width: Dp, radius: Float = size.minDimension / 2, center: Offset = this.center) {
    drawCircle(ring, radius, center)
    drawCircle(fill, radius - width.toPx(), center)
}

fun Modifier.ringedCircle(fill: Color, ring: Color, width: Dp): Modifier = drawBehind { ringedCircle(fill, ring, width) }
