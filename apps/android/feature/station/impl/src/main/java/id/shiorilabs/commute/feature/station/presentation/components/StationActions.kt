package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import id.shiorilabs.commute.core.ui.sheet.dockTarget
import id.shiorilabs.commute.core.ui.sheet.DockPiece
import id.shiorilabs.commute.core.ui.components.connectedCorners
import id.shiorilabs.commute.core.ui.components.ConnectedCorners
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.offset
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.type.OtwEnd
import id.shiorilabs.commute.core.ui.components.ConnectedButtonGroup
import id.shiorilabs.commute.core.ui.components.connectedApart
import id.shiorilabs.commute.core.ui.components.connectedShape
import id.shiorilabs.commute.core.ui.ext.insetRing
import id.shiorilabs.commute.core.ui.ext.shadowSm
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.core.ui.motion.rememberReducedMotion
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.feature.station.R

/*
 * A station's actions, the web's `StationActions` in its in-flow `pill` form (with the page's
 * `StationPillActions`): a connected group of OTW, Jadwal and the pin. Keep them in step.
 *
 * OTW asks which end this station is first, the same "Dari Sini" / "Ke Sini" the search page's rows
 * ask. The answer takes the row's own slot: OTW slides the row up and out and the choices up into
 * its place; X plays it back. Both sit in one cell, so the slot is as tall as the taller one and
 * nothing around it moves. The row out of view takes neither taps nor a screen reader.
 */

/** `inset-ring-black/10`: the pills' edge. */
private const val RING_ALPHA = 0.1f

/** The rows pass one button gap (gap-2) apart, and the slot pads the shadows this much (p-2 -m-2). */
private val RowGap = 8.dp

private const val SLIDE_MS = 300
private const val LEAVE_FADE_MS = 150
private const val LEAVE_FADE_DELAY_MS = 90
private const val ARRIVE_FADE_MS = 200

/**
 * @param stationKey resets the choices to closed when the station changes (a hub switching sides).
 * @param onOpenTimetable the Jadwal pill, beside a timetable; null over a halte's frequencies.
 * @param saved the pin's state; null leaves the pin out, as a TransJakarta halte's page does.
 */
@Composable
fun StationActions(
    stationKey: String,
    onOtw: (OtwEnd) -> Unit,
    modifier: Modifier = Modifier,
    onOpenTimetable: (() -> Unit)? = null,
    saved: Boolean? = null,
    onToggleSave: () -> Unit = {},
    docked: Boolean = false,
    interactive: Boolean = true,
) {
    var open by rememberSaveable(stationKey) { mutableStateOf(false) }
    val reduced = rememberReducedMotion()

    // The leaving row holds and fades late, mostly once the clip has taken it; the arriving one
    // fades in at once, so the slot is never empty. Both ride the iOS curve.
    fun fade(leaving: Boolean) = if (reduced) {
        snap()
    } else if (leaving) {
        tween<Float>(LEAVE_FADE_MS, delayMillis = LEAVE_FADE_DELAY_MS, easing = IosSpringEasing)
    } else {
        tween(ARRIVE_FADE_MS, easing = IosSpringEasing)
    }
    val slide = if (reduced) snap() else tween<Float>(SLIDE_MS, easing = IosSpringEasing)
    val rowShift by animateFloatAsState(if (open) -1f else 0f, slide, label = "actionsRowShift")
    val rowAlpha by animateFloatAsState(if (open) 0f else 1f, fade(leaving = open), label = "actionsRowAlpha")
    val choicesShift by animateFloatAsState(if (open) 0f else 1f, slide, label = "actionsChoicesShift")
    val choicesAlpha by animateFloatAsState(if (open) 1f else 0f, fade(leaving = !open), label = "actionsChoicesAlpha")

    Box(
        modifier = modifier
            .fillMaxWidth()
            .bleed(RowGap)
            .clip(RoundedCornerShape(percent = 50))
            .padding(RowGap),
    ) {
        ActionsRow(
            shown = !open,
            modifier = Modifier.slid(rowShift, rowAlpha),
        ) {
            OtwPill(enabled = !open && interactive, onClick = { open = true }, last = onOpenTimetable == null && saved != false, docked = docked)
            if (onOpenTimetable != null) {
                JadwalPill(enabled = !open && interactive, onClick = onOpenTimetable, last = saved != false, docked = docked)
            }
            if (saved != null) {
                PinPill(enabled = !open && interactive, saved = saved, onClick = onToggleSave, docked = docked)
            }
        }
        ActionsRow(
            shown = open,
            modifier = Modifier.slid(choicesShift, choicesAlpha),
        ) {
            ChoicePill(stringResource(R.string.station_otw_from), enabled = open && interactive, first = true) { onOtw(OtwEnd.FROM) }
            ChoicePill(stringResource(R.string.station_otw_to), enabled = open && interactive, first = false) { onOtw(OtwEnd.TO) }
            CancelPill(enabled = open && interactive, onClick = { open = false })
        }
    }
}

/** One of the slot's two rows: a connected group, every button as tall as the tallest. */
@Composable
private fun ActionsRow(shown: Boolean, modifier: Modifier, content: @Composable RowScope.() -> Unit) {
    ConnectedButtonGroup(
        modifier = modifier
            .fillMaxWidth()
            .height(IntrinsicSize.Min)
            .then(if (shown) Modifier else Modifier.clearAndSetSemantics {}),
        content = content,
    )
}

/** The corners as a shape. */
private fun ConnectedCorners.shape(): RoundedCornerShape =
    RoundedCornerShape(topStart = start, topEnd = end, bottomEnd = end, bottomStart = start)

/** In the map sheet's docked page row, what the dock's pill of [piece] lands on at full. */
private fun Modifier.landing(docked: Boolean, piece: DockPiece, corners: ConnectedCorners): Modifier =
    if (docked) dockTarget(piece, corners.start, corners.end) else this

/** A row [shift] of its own height plus a gap away (−1 above, 1 below), at [alpha]. */
private fun Modifier.slid(shift: Float, alpha: Float): Modifier = graphicsLayer {
    translationY = shift * (size.height + RowGap.toPx())
    this.alpha = alpha
}

/** Grows past the bounds the layout gives it by [amount] on every side: the web's negative margin. */
private fun Modifier.bleed(amount: Dp): Modifier = layout { measurable, constraints ->
    val px = amount.roundToPx()
    val placeable = measurable.measure(constraints.offset(horizontal = 2 * px, vertical = 2 * px))
    layout(placeable.width - 2 * px, placeable.height - 2 * px) { placeable.place(-px, -px) }
}

/** bg-brand text-white w-full py-3, shadow-sm. */
@Composable
private fun RowScope.OtwPill(enabled: Boolean, onClick: () -> Unit, last: Boolean, docked: Boolean) {
    val interaction = remember { MutableInteractionSource() }
    val corners = connectedCorners(first = true, last = last, interactionSource = interaction)
    val shape = corners.shape()
    Pill(
        onClick = onClick,
        enabled = enabled,
        shape = shape,
        interaction = interaction,
        container = MaterialTheme.colorScheme.primary,
        modifier = Modifier
            .weight(1f)
            .landing(docked, DockPiece.Otw, corners)
            .shadowSm(shape),
        horizontalPadding = 0.dp,
    ) {
        // Mirrored to point right, as the web draws it.
        PillIcon(CommuteIcons.NavigationArrow, MaterialTheme.colorScheme.onPrimary, 20.dp, Modifier.scale(scaleX = -1f, scaleY = 1f))
        PillText(stringResource(R.string.station_otw), MaterialTheme.colorScheme.onPrimary)
    }
}

/** bg-white text-slate-700 px-5, ringed, shadow-sm. */
@Composable
private fun JadwalPill(enabled: Boolean, onClick: () -> Unit, last: Boolean, docked: Boolean) {
    val interaction = remember { MutableInteractionSource() }
    val corners = connectedCorners(first = false, last = last, interactionSource = interaction)
    val shape = corners.shape()
    Pill(
        onClick = onClick,
        enabled = enabled,
        shape = shape,
        interaction = interaction,
        container = Paper,
        ring = true,
        modifier = Modifier
            .landing(docked, DockPiece.Jadwal, corners)
            .shadowSm(shape),
        horizontalPadding = 20.dp,
    ) {
        PillIcon(CommuteIcons.CalendarDots, Slate700, 20.dp)
        PillText(stringResource(R.string.station_timetable), Slate700)
    }
}

/** p-3, brand on white, or white on brand once saved, when it stands apart as a full circle. */
@Composable
private fun PinPill(enabled: Boolean, saved: Boolean, onClick: () -> Unit, docked: Boolean) {
    val interaction = remember { MutableInteractionSource() }
    val corners = connectedCorners(first = false, last = true, saved = saved, interactionSource = interaction)
    val shape = corners.shape()
    val brand = MaterialTheme.colorScheme.primary
    Pill(
        onClick = onClick,
        enabled = enabled,
        shape = shape,
        interaction = interaction,
        container = if (saved) brand else Paper,
        ring = true,
        modifier = Modifier
            .padding(start = connectedApart(saved))
            .landing(docked, DockPiece.Pin, corners)
            .shadowSm(shape),
        horizontalPadding = 12.dp,
        description = stringResource(if (saved) R.string.station_unsave_description else R.string.station_save_description),
    ) {
        PillIcon(
            icon = if (saved) CommuteIcons.Unpin else CommuteIcons.Pin,
            tint = if (saved) MaterialTheme.colorScheme.onPrimary else brand,
            size = 24.dp,
        )
    }
}

/** "Dari Sini" / "Ke Sini": flex-1 bg-brand py-3, ringed, shadow-sm. */
@Composable
private fun RowScope.ChoicePill(label: String, enabled: Boolean, first: Boolean, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val shape = connectedShape(first = first, last = false, interactionSource = interaction)
    Pill(
        onClick = onClick,
        enabled = enabled,
        shape = shape,
        interaction = interaction,
        container = MaterialTheme.colorScheme.primary,
        ring = true,
        modifier = Modifier
            .weight(1f)
            .shadowSm(shape),
        horizontalPadding = 0.dp,
    ) {
        PillText(label, MaterialTheme.colorScheme.onPrimary)
    }
}

/** X: bg-white text-brand p-3, ringed, shadow-sm. */
@Composable
private fun CancelPill(enabled: Boolean, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val shape = connectedShape(first = false, last = true, interactionSource = interaction)
    Pill(
        onClick = onClick,
        enabled = enabled,
        shape = shape,
        interaction = interaction,
        container = Paper,
        ring = true,
        modifier = Modifier.shadowSm(shape),
        horizontalPadding = 12.dp,
        description = stringResource(R.string.station_otw_cancel_description),
    ) {
        PillIcon(CommuteIcons.Close, MaterialTheme.colorScheme.primary, 24.dp)
    }
}

/** A button of the group: its fill, an optional inset ring, centred content with gap-2, py-3. */
@Composable
private fun Pill(
    onClick: () -> Unit,
    enabled: Boolean,
    shape: Shape,
    interaction: MutableInteractionSource,
    container: Color,
    modifier: Modifier,
    horizontalPadding: Dp,
    ring: Boolean = false,
    description: String? = null,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier = modifier
            .fillMaxHeight()
            .clip(shape)
            .background(container, shape)
            .then(if (ring) Modifier.insetRing(shape, RING_ALPHA) else Modifier)
            .clickable(
                interactionSource = interaction,
                indication = LocalIndication.current,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .then(
                if (description != null) {
                    Modifier.semantics { contentDescription = description }
                } else {
                    Modifier
                },
            )
            .padding(horizontal = horizontalPadding, vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

@Composable
private fun PillIcon(icon: ImageVector, tint: Color, size: Dp, modifier: Modifier = Modifier) {
    Icon(imageVector = icon, contentDescription = null, modifier = modifier.size(size), tint = tint)
}

/** text-sm font-bold. */
@Composable
private fun PillText(text: String, color: Color) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
        fontWeight = FontWeight.Bold,
        color = color,
        maxLines = 1,
    )
}

@Preview(showBackground = true)
@Composable
private fun StationActionsPreview() {
    CommutePreviewScaffold {
        StationActions(stationKey = "KCI-MRI", onOtw = {}, onOpenTimetable = {}, saved = false, modifier = Modifier.padding(16.dp))
    }
}

@Preview(showBackground = true)
@Composable
private fun StationActionsSavedPreview() {
    CommutePreviewScaffold {
        StationActions(stationKey = "KCI-MRI", onOtw = {}, onOpenTimetable = {}, saved = true, modifier = Modifier.padding(16.dp))
    }
}
