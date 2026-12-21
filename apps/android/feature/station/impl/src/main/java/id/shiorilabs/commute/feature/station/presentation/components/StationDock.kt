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
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.layout
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.offset
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.type.OtwEnd
import id.shiorilabs.commute.core.ui.components.ConnectedGap
import id.shiorilabs.commute.core.ui.components.connectedApart
import id.shiorilabs.commute.core.ui.components.connectedCorners
import id.shiorilabs.commute.core.ui.components.connectedInner
import id.shiorilabs.commute.core.ui.ext.insetRing
import id.shiorilabs.commute.core.ui.ext.shadowLg
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.core.ui.motion.rememberReducedMotion
import id.shiorilabs.commute.core.ui.sheet.DockPiece
import id.shiorilabs.commute.core.ui.sheet.DockPill
import id.shiorilabs.commute.core.ui.sheet.LocalSheetChrome
import id.shiorilabs.commute.core.ui.sheet.dockIconSize
import id.shiorilabs.commute.core.ui.sheet.dockLabel
import id.shiorilabs.commute.core.ui.sheet.dockRoot
import id.shiorilabs.commute.core.ui.theme.Paper
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.feature.station.R

/*
 * A station's actions docked above the map's sheet: the web's `StationActions` in its `dock` form,
 * with the docked `JadwalLink`. OTW keeps its own width at the left and Jadwal and the pin are a
 * connected pair at the right, all raised off the map (`inset-ring-black/5 shadow-lg`). As the
 * sheet rises they grow into the page row's buttons ([DockPill]). OTW's choices take the row's slot
 * as the in-flow row's do ([StationActions]).
 */

/** The dock's pills raise off the map at inset-ring-black/5. */
private const val RAISED_RING = 0.05f

/** p-4 -m-4: room round the pills for their shadows, which the slide's clip would cut. */
private val ShadowRoom = 16.dp

/** The rows pass one button gap (gap-2) apart. */
private val RowGap = 8.dp

private const val SLIDE_MS = 300
private const val LEAVE_FADE_MS = 150
private const val LEAVE_FADE_DELAY_MS = 90
private const val ARRIVE_FADE_MS = 200

/**
 * @param onOpenTimetable the docked Jadwal; null at a TransJakarta halte, which has no timetable.
 * @param saved the pin's state: the dock always has the pin, a halte's too, as the web's does.
 */
@Composable
internal fun StationDock(
    stationKey: String,
    onOtw: (OtwEnd) -> Unit,
    onOpenTimetable: (() -> Unit)?,
    saved: Boolean,
    onToggleSave: () -> Unit,
) {
    var open by rememberSaveable(stationKey) { mutableStateOf(false) }
    val chrome = LocalSheetChrome.current
    SideEffect { chrome?.otwOpen = open }
    val reduced = rememberReducedMotion()
    fun fade(leaving: Boolean) = if (reduced) {
        snap()
    } else if (leaving) {
        tween<Float>(LEAVE_FADE_MS, delayMillis = LEAVE_FADE_DELAY_MS, easing = IosSpringEasing)
    } else {
        tween(ARRIVE_FADE_MS, easing = IosSpringEasing)
    }
    val slide = if (reduced) snap() else tween<Float>(SLIDE_MS, easing = IosSpringEasing)
    val rowShift by animateFloatAsState(if (open) -1f else 0f, slide, label = "dockRowShift")
    val rowAlpha by animateFloatAsState(if (open) 0f else 1f, fade(leaving = open), label = "dockRowAlpha")
    val choicesShift by animateFloatAsState(if (open) 0f else 1f, slide, label = "dockChoicesShift")
    val choicesAlpha by animateFloatAsState(if (open) 1f else 0f, fade(leaving = !open), label = "dockChoicesAlpha")

    Box(
        Modifier
            .fillMaxWidth()
            .dockRoot()
            .bleed(ShadowRoom)
            .clip(RoundedCornerShape(percent = 50))
            .padding(ShadowRoom),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .slid(rowShift, rowAlpha)
                .then(if (open) Modifier.clearAndSetSemantics {} else Modifier),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OtwPill(enabled = !open, onClick = { open = true })
            Spacer(Modifier.weight(1f))
            Row(horizontalArrangement = Arrangement.spacedBy(ConnectedGap), verticalAlignment = Alignment.CenterVertically) {
                if (onOpenTimetable != null) {
                    JadwalPill(enabled = !open, onClick = onOpenTimetable, last = saved)
                }
                PinPill(enabled = !open, saved = saved, first = onOpenTimetable == null, onClick = onToggleSave)
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .slid(choicesShift, choicesAlpha)
                .then(if (open) Modifier else Modifier.clearAndSetSemantics {}),
            horizontalArrangement = Arrangement.spacedBy(RowGap),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ChoicePill(stringResource(R.string.station_otw_from), enabled = open) { onOtw(OtwEnd.FROM) }
            ChoicePill(stringResource(R.string.station_otw_to), enabled = open) { onOtw(OtwEnd.TO) }
            CancelPill(enabled = open, onClick = { open = false })
        }
    }
}

/** OTW: px-5 py-3 rounded-full bg-brand, its arrow and label. */
@Composable
private fun OtwPill(enabled: Boolean, onClick: () -> Unit) {
    val onBrand = MaterialTheme.colorScheme.onPrimary
    DockPill(
        piece = DockPiece.Otw,
        onClick = { if (enabled) onClick() },
        container = MaterialTheme.colorScheme.primary,
        padding = PaddingValues(horizontal = 20.dp, vertical = 12.dp),
        // As tall as the pin beside it: the row stretches its items.
        minHeight = 48.dp,
    ) {
        // Mirrored to point right, as the web draws it.
        Icon(
            imageVector = CommuteIcons.NavigationArrow,
            contentDescription = null,
            modifier = Modifier.size(20.dp).scale(scaleX = -1f, scaleY = 1f),
            tint = onBrand,
        )
        Spacer(Modifier.size(8.dp))
        PillText(stringResource(R.string.station_otw), onBrand)
    }
}

/** The docked Jadwal: p-3, white, its label folded away until the rise unfolds it. */
@Composable
private fun JadwalPill(enabled: Boolean, onClick: () -> Unit, last: Boolean) {
    val interaction = remember { MutableInteractionSource() }
    val corners = connectedCorners(first = true, last = last, interactionSource = interaction)
    val inner = connectedInner(interaction)
    DockPill(
        piece = DockPiece.Jadwal,
        onClick = { if (enabled) onClick() },
        container = Paper,
        padding = PaddingValues(12.dp),
        fromStart = corners.start,
        fromEnd = corners.end,
        // It trades its round start for the row's inner corner.
        toStart = inner,
        toEnd = corners.end,
        interactionSource = interaction,
        description = stringResource(R.string.station_timetable),
    ) {
        Icon(
            imageVector = CommuteIcons.CalendarDots,
            contentDescription = null,
            modifier = Modifier.dockIconSize(),
            tint = Slate700,
        )
        Text(
            text = stringResource(R.string.station_timetable),
            modifier = Modifier
                .dockLabel()
                .clearAndSetSemantics {},
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.Bold,
            color = Slate700,
            maxLines = 1,
            softWrap = false,
        )
    }
}

/** The pin: p-3, brand on white, or white on brand once saved, a full circle apart. */
@Composable
private fun PinPill(enabled: Boolean, saved: Boolean, first: Boolean, onClick: () -> Unit) {
    val interaction = remember { MutableInteractionSource() }
    val corners = connectedCorners(first = first, last = true, saved = saved, interactionSource = interaction)
    val brand = MaterialTheme.colorScheme.primary
    DockPill(
        piece = DockPiece.Pin,
        onClick = { if (enabled) onClick() },
        container = if (saved) brand else Paper,
        padding = PaddingValues(12.dp),
        modifier = Modifier.padding(start = connectedApart(saved)),
        fromStart = corners.start,
        fromEnd = corners.end,
        toStart = corners.start,
        toEnd = corners.end,
        interactionSource = interaction,
        description = stringResource(if (saved) R.string.station_unsave_description else R.string.station_save_description),
    ) {
        Icon(
            imageVector = if (saved) CommuteIcons.Unpin else CommuteIcons.Pin,
            contentDescription = null,
            modifier = Modifier.size(24.dp),
            tint = if (saved) MaterialTheme.colorScheme.onPrimary else brand,
        )
    }
}

/** "Dari Sini" / "Ke Sini": flex-1 rounded-full bg-brand py-3, raised. */
@Composable
private fun RowScope.ChoicePill(label: String, enabled: Boolean, onClick: () -> Unit) {
    Raised(
        onClick = onClick,
        enabled = enabled,
        container = MaterialTheme.colorScheme.primary,
        modifier = Modifier.weight(1f),
        padding = PaddingValues(vertical = 12.dp),
    ) {
        PillText(label, MaterialTheme.colorScheme.onPrimary)
    }
}

/** X: rounded-full bg-white text-brand p-3, raised. */
@Composable
private fun CancelPill(enabled: Boolean, onClick: () -> Unit) {
    Raised(
        onClick = onClick,
        enabled = enabled,
        container = Paper,
        padding = PaddingValues(12.dp),
        description = stringResource(R.string.station_otw_cancel_description),
    ) {
        Icon(CommuteIcons.Close, contentDescription = null, modifier = Modifier.size(24.dp), tint = MaterialTheme.colorScheme.primary)
    }
}

/** A pill raised off the map: inset-ring-black/5 shadow-lg, rounded-full. */
@Composable
private fun Raised(
    onClick: () -> Unit,
    enabled: Boolean,
    container: Color,
    padding: PaddingValues,
    modifier: Modifier = Modifier,
    description: String? = null,
    content: @Composable RowScope.() -> Unit,
) {
    Row(
        modifier = modifier
            .shadowLg(CircleShape)
            .clip(CircleShape)
            .background(container, CircleShape)
            .insetRing(CircleShape, RAISED_RING)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = LocalIndication.current,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .then(if (description != null) Modifier.semantics { contentDescription = description } else Modifier)
            .padding(padding),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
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
