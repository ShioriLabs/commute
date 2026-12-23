package id.shiorilabs.commute.core.ui.ext

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.platform.LocalDensity
import id.shiorilabs.commute.core.ui.theme.PageGround

/**
 * The web's `text-halo`, `text-shadow: 2px 2px 12px #ffffff`: a white glow that lifts text off a
 * tinted ground; the page's own dark on the dark themes, whose text is pale. CSS's 12 px blur is a Gaussian of sigma 6; Android's shadow layer takes a radius
 * that Skia turns into sigma as 0.57735 r + 0.5, so the radius is worked back from the sigma.
 */
@Composable
fun textHalo(): Shadow {
    val density = LocalDensity.current.density
    val glow = PageGround
    return remember(density, glow) {
        val sigma = 6f * density
        Shadow(
            color = glow,
            offset = Offset(2f * density, 2f * density),
            blurRadius = ((sigma - 0.5f) / 0.57735f).coerceAtLeast(0f),
        )
    }
}
