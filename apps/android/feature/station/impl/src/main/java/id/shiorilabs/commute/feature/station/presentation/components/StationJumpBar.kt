package id.shiorilabs.commute.feature.station.presentation.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.motion.IosSpringEasing
import id.shiorilabs.commute.core.ui.preview.CommutePreviewScaffold
import id.shiorilabs.commute.core.ui.theme.PageGround
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.core.ui.theme.Stone100

/*
 * The web's `StationJumpBar`: chips for the reference sections under the live board, so a rider at
 * a big interchange does not scroll past every line card to find an exit. The page pins it under its
 * header and lights the section scrolled to; this draws the bar. Keep them in step.
 */

/** A section the bar can jump to: its list item's key, and its chip's label. */
data class JumpSection(val key: String, val label: String)

/** The bar's height: py-2 around a 2rem chip. */
val JumpBarHeight = 48.dp

/** Its gap from what comes before it, mt-6. */
val JumpBarGap = 24.dp

private const val CHIP_FADE_MS = 200

/** px-4 py-2 on the page's ground, a sideways row of chips gap-2 apart. */
@Composable
fun StationJumpBar(
    sections: List<JumpSection>,
    active: String?,
    onJump: (JumpSection) -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptics = LocalHapticFeedback.current
    Row(
        modifier = modifier
            .fillMaxWidth()
            .background(PageGround)
            .semantics { isTraversalGroup = true }
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        sections.forEach { section ->
            JumpChip(
                label = section.label,
                current = section.key == active,
                onClick = {
                    haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
                    onJump(section)
                },
            )
        }
    }
}

/** text-sm font-bold px-3 py-1.5 rounded-full: brand when current, stone-100/80 otherwise. */
@Composable
private fun JumpChip(label: String, current: Boolean, onClick: () -> Unit) {
    val spec = tween<androidx.compose.ui.graphics.Color>(CHIP_FADE_MS, easing = IosSpringEasing)
    val container by animateColorAsState(
        if (current) MaterialTheme.colorScheme.primary else Stone100.copy(alpha = Stone100.alpha * 0.8f),
        spec,
        label = "jumpChipContainer",
    )
    val content by animateColorAsState(
        if (current) MaterialTheme.colorScheme.onPrimary else Slate700,
        spec,
        label = "jumpChipContent",
    )
    Text(
        text = label,
        modifier = Modifier
            .clip(CircleShape)
            .background(container)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { selected = current }
            .padding(horizontal = 12.dp, vertical = 6.dp),
        style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
        fontWeight = FontWeight.Bold,
        color = content,
        maxLines = 1,
    )
}

@Preview(showBackground = true)
@Composable
private fun StationJumpBarPreview() {
    CommutePreviewScaffold {
        StationJumpBar(
            sections = listOf(
                JumpSection("amenities", "Fasilitas"),
                JumpSection("exits", "Pintu Keluar"),
                JumpSection("transfers-heading", "Integrasi"),
            ),
            active = "exits",
            onJump = {},
        )
    }
}
