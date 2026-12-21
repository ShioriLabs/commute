package id.shiorilabs.commute.feature.hub.presentation.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import id.shiorilabs.commute.core.ui.color.lineInk
import id.shiorilabs.commute.core.ui.color.toColor
import id.shiorilabs.commute.core.ui.components.CommuteIconButton
import id.shiorilabs.commute.core.ui.components.CompactTitle
import id.shiorilabs.commute.core.ui.components.RoundelSize
import id.shiorilabs.commute.core.ui.components.SkeletonBlock
import id.shiorilabs.commute.core.ui.icons.CommuteIcons
import id.shiorilabs.commute.core.ui.sheet.sheetHeaderClose
import id.shiorilabs.commute.core.ui.sheet.sheetHeaderCompact
import id.shiorilabs.commute.core.ui.sheet.sheetMorph
import id.shiorilabs.commute.core.ui.theme.Gray600
import id.shiorilabs.commute.core.ui.theme.Slate700
import id.shiorilabs.commute.feature.hub.R
import id.shiorilabs.commute.feature.hub.domain.Hub
import id.shiorilabs.commute.feature.hub.domain.groupByOperator
import id.shiorilabs.commute.feature.hub.presentation.kindLabel
import id.shiorilabs.commute.feature.station.domain.LineInfo
import id.shiorilabs.commute.feature.station.presentation.components.StationRoundels

/**
 * A hub's header floating over the phone map (the web's hub-sheet `SheetHeader` in page mode). A
 * place hub shows its tiles and name, then the shown side's operator, sides and lines and its
 * [crowd] badge; a plain hub its name in the lines' ink over its kind. No open-page button: the
 * sheet rising becomes the page in place. Until the hub loads, a skeleton.
 */
@Composable
internal fun HubFloatingHeader(
    hub: Hub?,
    selection: HubSelection?,
    lines: Map<String, LineInfo>,
    tints: List<String>,
    onClose: () -> Unit,
    crowd: (@Composable () -> Unit)? = null,
) {
    // flex flex-col gap-3
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Box(Modifier.fillMaxWidth()) {
            // relative flex justify-between gap-3 items-start
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Box(Modifier.weight(1f)) {
                    when {
                        hub == null -> HubTitleSkeleton()
                        selection != null -> Box(Modifier.sheetMorph("name")) { HubPlaceTitle(selection) }
                        else -> PlainHubName(hub, tints)
                    }
                }
                CommuteIconButton(
                    onClick = onClose,
                    modifier = Modifier
                        .sheetHeaderClose()
                        .size(32.dp),
                ) {
                    Icon(
                        imageVector = CommuteIcons.Close,
                        contentDescription = stringResource(R.string.hub_sheet_close_description),
                        modifier = Modifier.size(24.dp),
                        tint = Slate700,
                    )
                }
            }
            // absolute top-0 left-2 right-14
            CompactTitle(
                tints = tints,
                title = hub?.name,
                modifier = Modifier
                    .padding(start = 8.dp, end = 56.dp)
                    .fillMaxWidth()
                    .sheetHeaderCompact(),
                extra = hub?.let { { HubCompactExtra(it, selection, lines) } },
            )
        }
        if (selection != null) {
            // floating-header-lead flex flex-col gap-3
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(Modifier.sheetMorph("summary")) { HubMemberSummary(selection, lines) }
                crowd?.invoke()
            }
        }
    }
}

/** A plain hub's name, `floating-name-ink font-bold text-xl truncate`, over its kind. */
@Composable
private fun PlainHubName(hub: Hub, tints: List<String>) {
    val plain = MaterialTheme.colorScheme.onBackground
    val ink = remember(tints) { lineInk(tints)?.toColor() } ?: plain
    Column {
        Text(
            text = hub.name,
            modifier = Modifier
                .sheetMorph("name", 20.sp)
                .semantics { heading() },
            style = MaterialTheme.typography.titleLarge.copy(fontSize = 20.sp, lineHeight = 25.sp),
            fontWeight = FontWeight.Bold,
            color = ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            text = stringResource(kindLabel(hub.kind)),
            modifier = Modifier.sheetMorph("kind"),
            style = MaterialTheme.typography.bodyMedium.copy(fontSize = 14.sp, lineHeight = 20.sp),
            fontWeight = FontWeight.SemiBold,
            color = Gray600,
        )
    }
}

/**
 * The web's `HubCompactExtra`: the shown side's SM roundels, or for a plain hub a mode glyph per
 * operator.
 */
@Composable
internal fun HubCompactExtra(hub: Hub, selection: HubSelection?, lines: Map<String, LineInfo>) {
    if (selection != null) {
        val resolved = memberLines(selection.member, lines)
        StationRoundels(resolved, RoundelSize.SM, resolved.joinToString { it.name })
    } else {
        HubModeGlyphs(groupByOperator(hub.members))
    }
}

/** The web's `SheetTitleSkeleton lines={1}`: a text-xl name bar (h-5 w-44) over a text-sm row (h-3 w-28). */
@Composable
private fun HubTitleSkeleton() {
    Column(
        modifier = Modifier
            .sheetMorph("skeleton")
            .clearAndSetSemantics {},
    ) {
        Box(Modifier.height(28.dp), contentAlignment = Alignment.CenterStart) {
            SkeletonBlock(Modifier.width(176.dp).height(20.dp), RoundedCornerShape(6.dp))
        }
        Box(Modifier.height(20.dp), contentAlignment = Alignment.CenterStart) {
            SkeletonBlock(Modifier.width(112.dp).height(12.dp), RoundedCornerShape(4.dp))
        }
    }
}
