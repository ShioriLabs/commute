package id.shiorilabs.commute.feature.map.presentation

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme
import javax.inject.Inject

/**
 * [MapCardThumbnail] on [MapStandIn]'s frame. The frame is the whole screen, so cropping it to the
 * box about its centre is the web's `cardZoom` of the first frame: what the zoom starts from.
 */
class MapCardThumbnailImpl @Inject constructor(private val standIn: MapStandIn) : MapCardThumbnail {

    @Composable
    override fun Content(modifier: Modifier) {
        // The map is drawn edge to edge, so its view is the window.
        val window = LocalWindowInfo.current.containerSize
        val density = LocalDensity.current.density
        val dark = LocalDarkTheme.current
        LaunchedEffect(window, density) {
            standIn.prepare(window.width, window.height, density)
        }
        val frame by standIn.frame.collectAsStateWithLifecycle()
        Box(modifier) {
            frame?.let { bitmap ->
                val image = remember(bitmap) { bitmap.asImageBitmap() }
                Image(
                    bitmap = image,
                    contentDescription = null,
                    modifier = Modifier.matchParentSize(),
                    alignment = Alignment.Center,
                    contentScale = ContentScale.Crop,
                    colorFilter = remember(dark) { cardWash(dark) },
                )
            }
        }
    }
}

/*
 * What the map card's wash does to the map under it: the web's `backdrop-saturate-50`, and on the
 * dark themes `invert(1) hue-rotate(180deg)` first, or the white map under a dark film is only grey.
 * Rows of red, green, blue and an offset, as [ColorMatrix] has them.
 */

private const val CARD_WASH_SATURATION = 0.5f

private val Luma = floatArrayOf(0.213f, 0.715f, 0.072f)

/** The wash's matrix at [amount], from 0, the map as it is, to 1, as it sits in the card. */
internal fun cardWashMatrix(dark: Boolean, amount: Float): ColorMatrix {
    val matrix = ColorMatrix()
    for (row in 0..2) {
        for (column in 0..2) {
            val identity = if (row == column) 1f else 0f
            // Half a turn of hue makes a channel twice the luma less itself; inverting negates that.
            val hue = if (dark) identity - 2 * Luma[column] else identity
            val luma = if (dark) -Luma[column] else Luma[column]
            val washed = luma + CARD_WASH_SATURATION * (hue - luma)
            matrix[row, column] = identity + (washed - identity) * amount
        }
        matrix[row, 4] = if (dark) 255f * amount else 0f
    }
    return matrix
}

internal fun cardWash(dark: Boolean, amount: Float = 1f): ColorFilter = ColorFilter.colorMatrix(cardWashMatrix(dark, amount))
