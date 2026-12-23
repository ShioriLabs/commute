package id.shiorilabs.commute.core.ui.ext

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Color
import id.shiorilabs.commute.core.ui.theme.LocalDarkTheme

/** Phosphor's filled circle is 208 of its 256 box across; the aura reaches a little past it. */
private const val AURA_RADIUS = 104f / 256f + 0.06f

/**
 * A white disc behind a `CommuteIcons.ArrowCircleRight` in a line's colour, on the dark themes: a
 * thin rim, and white through the cut-out arrow, as a roundel's face is. Without it a dark line
 * (A's navy) is lost on the page. Put it last, so it is sized to the icon.
 */
@Composable
fun Modifier.arrowAura(): Modifier {
    if (!LocalDarkTheme.current) return this
    return drawBehind { drawCircle(Color.White, radius = size.minDimension * AURA_RADIUS) }
}
