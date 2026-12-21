package id.shiorilabs.commute.core.ui.morph

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.togetherWith
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.geometry.Rect
import androidx.navigation3.ui.NavDisplay

/**
 * Home's map card, as the map's zoom out of it and its shrink back into it need it: the web's
 * `cloneCardFace`. The card writes where its thumbnail and face stand and how to draw the face; the
 * map reads them to grow out of the thumbnail with the face fading off it, and to land back on it.
 *
 * Kept after home leaves the screen, so the way back has the card before home is laid out again.
 */
@Stable
class MapCardLink {

    /** The thumbnail's rect in the root, px: the card inside its border. */
    var thumb: Rect? by mutableStateOf(null)

    /** The thumbnail's corner radius, px: the card's less its border. */
    var thumbRadius: Float by mutableStateOf(0f)

    /** The whole card's rect in the root, px, where its face is drawn. */
    var card: Rect? by mutableStateOf(null)

    /** The card's corner radius, px. */
    var cardRadius: Float by mutableStateOf(0f)

    /** The card's face without its plate and thumbnail, at the card's size: wash, icon and words. */
    var face: (@Composable () -> Unit)? by mutableStateOf(null)

    /** Plain, not state: read once by the map the tap opens. */
    private var armed = false

    /** The card was tapped: the map about to open zooms out of it. */
    fun arm() {
        armed = true
    }

    /** Whether this opening of the map came out of the card; asking disarms it. */
    fun takeArmed(): Boolean = armed.also { armed = false }
}

/** Provided by the nav host; null outside one. */
val LocalMapCardLink = staticCompositionLocalOf<MapCardLink?> { null }

/**
 * Nav entry metadata for the map: neither screen moves, and each stays as long as the other's
 * animations run. The map draws its own way in and out (the zoom out of home's card and the shrink
 * back) off its enter/exit transition, which predictive back scrubs.
 */
fun mapZoomMetadata(): Map<String, Any> =
    NavDisplay.transitionSpec { EnterTransition.None togetherWith ExitTransition.KeepUntilTransitionsFinished } +
        NavDisplay.popTransitionSpec { EnterTransition.None togetherWith ExitTransition.KeepUntilTransitionsFinished } +
        NavDisplay.predictivePopTransitionSpec { EnterTransition.None togetherWith ExitTransition.KeepUntilTransitionsFinished }
