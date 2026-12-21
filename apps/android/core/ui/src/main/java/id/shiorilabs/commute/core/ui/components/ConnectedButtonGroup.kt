package id.shiorilabs.commute.core.ui.components

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.interaction.InteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing

/*
 * The web's connected button group (`[data-connected]` in app.css): buttons 3 px apart (gap-0.75),
 * round at the group's outer ends and squared where they meet, the meeting corners tightening
 * further under a press. A saved pin stands apart: round all over, 5 px further off.
 */

/** --cg-outer: 1.5rem. */
private val Outer = 24.dp

/** --cg-inner: 0.5rem. */
private val Inner = 8.dp

/** --cg-pressed: 0.25rem. */
private val Pressed = 4.dp

/** margin-inline-start: 0.3125rem on a saved pin. */
private val SavedApart = 5.dp

/** gap-0.75. */
val ConnectedGap = 3.dp

private const val SETTLE_MS = 300
private const val PRESS_MS = 120

/** A row of connected buttons. Give each one [connectedShape] and, for a pin, [connectedApart]. */
@Composable
fun ConnectedButtonGroup(
    modifier: Modifier = Modifier,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier = modifier,
        horizontalArrangement = Arrangement.spacedBy(ConnectedGap),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

/**
 * One button's corners in a connected group.
 *
 * @param first the group's first button: round at its start.
 * @param last the last button, or the one before a saved pin: round at its end.
 * @param saved a saved pin, round all over.
 * @param interactionSource the button's, so a press tightens the inner corners.
 */
@Composable
fun connectedShape(
    first: Boolean,
    last: Boolean,
    saved: Boolean = false,
    interactionSource: InteractionSource? = null,
): RoundedCornerShape {
    val (start, end) = connectedCorners(first, last, saved, interactionSource)
    return RoundedCornerShape(topStart = start, topEnd = end, bottomEnd = end, bottomStart = start)
}

/** [connectedShape]'s start and end corners, for a button that draws its own. */
@Composable
fun connectedCorners(
    first: Boolean,
    last: Boolean,
    saved: Boolean = false,
    interactionSource: InteractionSource? = null,
): ConnectedCorners {
    val inner = connectedInner(interactionSource)
    val spec = tween<Dp>(if (inner == Pressed) PRESS_MS else SETTLE_MS, easing = IosSpringEasing)
    val start by animateDpAsState(if (first || saved) Outer else inner, spec, label = "connectedStart")
    val end by animateDpAsState(if (last || saved) Outer else inner, spec, label = "connectedEnd")
    return ConnectedCorners(start, end)
}

/** --cg-in: a button's inner corner, tighter while it is pressed. */
@Composable
fun connectedInner(interactionSource: InteractionSource? = null): Dp {
    val pressed = interactionSource?.collectIsPressedAsState()?.value ?: false
    return if (pressed) Pressed else Inner
}

/** A connected button's start and end corners. */
data class ConnectedCorners(val start: Dp, val end: Dp)

/** The extra room a saved pin keeps from the button before it, animated as the web's margin is. */
@Composable
fun connectedApart(saved: Boolean): Dp {
    val apart by animateDpAsState(
        if (saved) SavedApart else 0.dp,
        tween(SETTLE_MS, easing = IosSpringEasing),
        label = "connectedApart",
    )
    return apart
}
