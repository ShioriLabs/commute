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
                    colorFilter = CardWashSaturation,
                )
            }
        }
    }
}

/** The card's wash mutes what's under it, the web's `backdrop-saturate-50`. */
internal fun saturation(amount: Float): ColorFilter = ColorFilter.colorMatrix(ColorMatrix().apply { setToSaturation(amount) })

/** Under the card's wash, at the web's `backdrop-saturate-50`. */
internal const val CARD_WASH_SATURATION = 0.5f

private val CardWashSaturation = saturation(CARD_WASH_SATURATION)
